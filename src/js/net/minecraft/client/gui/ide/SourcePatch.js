// The IDE lets you edit a game file directly. A .jph cannot ship file contents:
// each entry is a script that runs against that file's live module namespace
// (see ModulePatcher), so the only edits a patch can express are ones that
// re-assign something reachable from `exports`.
//
// This module turns source edits into exactly that. It diffs a file's classes
// member by member and writes the assignments that reproduce your change on the
// running game, plus a cleanup function that puts the originals back.
//
// Methods are reinstalled through a subclass of the live class, so `super` keeps
// working, and imported bindings are rebound through `api.import`, which
// ModulePatcher preloads from the same module graph the game already uses.
//
// Pure JavaScript: no DOM, no Vite and no module loading, so it is unit-testable
// from Node and reusable outside the browser.

const PAIRS = { '(': ')', '[': ']', '{': '}' };
const IDENTIFIER_START = /[A-Za-z_$]/;
const IDENTIFIER_PART = /[A-Za-z0-9_$]/;

function isIdentifierPart(character) {
    return !!character && IDENTIFIER_PART.test(character);
}

// Replaces the contents of strings, template literals and comments with spaces,
// keeping every index and newline intact, so braces in them stop counting
// towards nesting. Braces inside ${...} are masked too, which keeps the count
// balanced for the common case.
function maskSource(source) {
    const masked = source.split('');
    let state = null;
    let quote = '';

    for (let i = 0; i < source.length; i++) {
        const character = source[i];
        const next = source[i + 1];

        if (state === 'line') {
            if (character === '\n') state = null;
            else masked[i] = ' ';
            continue;
        }

        if (state === 'block') {
            if (character === '*' && next === '/') {
                masked[i] = ' ';
                masked[i + 1] = ' ';
                i++;
                state = null;
            } else if (character !== '\n') {
                masked[i] = ' ';
            }
            continue;
        }

        if (state === 'string') {
            if (character === '\\') {
                masked[i] = ' ';
                if (i + 1 < source.length) masked[i + 1] = ' ';
                i++;
            } else if (character === quote) {
                masked[i] = ' ';
                state = null;
            } else if (character !== '\n') {
                masked[i] = ' ';
            }
            continue;
        }

        if (character === '/' && next === '/') {
            masked[i] = ' ';
            masked[i + 1] = ' ';
            i++;
            state = 'line';
            continue;
        }
        if (character === '/' && next === '*') {
            masked[i] = ' ';
            masked[i + 1] = ' ';
            i++;
            state = 'block';
            continue;
        }
        if (character === "'" || character === '"' || character === '`') {
            masked[i] = ' ';
            state = 'string';
            quote = character;
        }
    }

    return masked.join('');
}

function skipSpace(masked, index) {
    let i = index;
    while (i < masked.length && /\s/.test(masked[i])) i++;
    return i;
}

function readWord(masked, index) {
    let i = index;
    while (i < masked.length && !IDENTIFIER_PART.test(masked[i])) i++;
    if (i >= masked.length) return { word: '', start: i, end: i };

    let end = i;
    while (end < masked.length && IDENTIFIER_PART.test(masked[end])) end++;
    return { word: masked.slice(i, end), start: i, end };
}

function matchPair(masked, index) {
    const open = masked[index];
    const close = PAIRS[open];
    if (!close) return -1;

    let depth = 0;
    for (let i = index; i < masked.length; i++) {
        if (masked[i] === open) depth++;
        else if (masked[i] === close) {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function findChar(masked, character, from) {
    for (let i = from; i < masked.length; i++) {
        if (masked[i] === character) return i;
    }
    return -1;
}

// End of a statement, honouring nested brackets so a `;` inside an object or a
// for-loop header does not end it early.
function statementEnd(masked, from) {
    let depth = 0;
    for (let i = from; i < masked.length; i++) {
        const character = masked[i];
        if (character === '(' || character === '[' || character === '{') {
            depth++;
        } else if (character === ')' || character === ']' || character === '}') {
            depth--;
            if (depth < 0) return i;
        } else if (character === ';' && depth === 0) {
            return i + 1;
        }
    }
    return masked.length;
}

function declarationEnd(masked, from) {
    const open = findChar(masked, '{', from);
    if (open === -1) return masked.length;
    const close = matchPair(masked, open);
    return close === -1 ? masked.length : close + 1;
}

// --- top-level units ---------------------------------------------------------

export function parseUnits(source) {
    const masked = maskSource(source);
    const units = [];
    let i = 0;

    while (i < masked.length) {
        while (i < masked.length && (/\s/.test(masked[i]) || masked[i] === ';')) i++;
        if (i >= masked.length) break;

        const unit = readUnit(source, masked, i);
        if (!unit || unit.end <= i) {
            i++;
            continue;
        }
        units.push(unit);
        i = unit.end;
    }

    return units;
}

function readUnit(source, masked, start) {
    const first = readWord(masked, start);
    let pos = first.end;

    if (first.word === 'import') {
        const stop = statementEnd(masked, pos);
        return unit('import', null, null, source, start, stop);
    }

    if (first.word === 'export') {
        pos = skipSpace(masked, pos);
        const second = readWord(masked, pos);
        const keyword = second.word;

        if (keyword === 'default') {
            return readDeclaration(source, masked, start, skipSpace(masked, second.end), 'default');
        }
        if (keyword === 'const' || keyword === 'let' || keyword === 'var'
            || keyword === 'function' || keyword === 'class' || keyword === 'async') {
            return readDeclaration(source, masked, start, second.start, null);
        }

        const stop = statementEnd(masked, pos);
        return unit('other', null, null, source, start, stop);
    }

    return readDeclaration(source, masked, start, start, null);
}

function readDeclaration(source, masked, start, position, defaultExport) {
    let pos = skipSpace(masked, position);
    let word = readWord(masked, pos).word;

    if (word === 'async') {
        pos = skipSpace(masked, readWord(masked, pos).end);
        word = readWord(masked, pos).word;
    }

    if (word === 'function') {
        pos = skipSpace(masked, readWord(masked, pos).end);
        if (masked[pos] === '*') pos = skipSpace(masked, pos + 1);

        const nameTok = readWord(masked, pos);
        const stop = declarationEnd(masked, nameTok.end);
        return unit('function', nameTok.word || null, exportName(defaultExport, nameTok.word), source, start, stop);
    }

    if (word === 'class') {
        pos = skipSpace(masked, readWord(masked, pos).end);
        const nameTok = readWord(masked, pos);
        const name = nameTok.word && nameTok.word !== 'extends' ? nameTok.word : null;
        const stop = declarationEnd(masked, name ? nameTok.end : pos);
        return unit('class', name, exportName(defaultExport, name), source, start, stop);
    }

    if (word === 'const' || word === 'let' || word === 'var') {
        const nameTok = readWord(masked, skipSpace(masked, readWord(masked, pos).end));
        const stop = statementEnd(masked, nameTok.end);
        return unit('decl', nameTok.word || null, exportName(defaultExport, nameTok.word), source, start, stop);
    }

    const stop = statementEnd(masked, pos);
    return unit('other', null, null, source, start, stop);
}

function exportName(defaultExport, name) {
    if (defaultExport) return 'default';
    return name || null;
}

function unit(kind, name, exportedAs, source, start, end) {
    return { kind, name, exportedAs, start, end, text: source.slice(start, end) };
}

// --- class members -----------------------------------------------------------

export function parseClassMembers(classText) {
    const masked = maskSource(classText);
    const bodyOpen = findChar(masked, '{', 0);
    if (bodyOpen === -1) return { members: [], bodyOpen: -1, bodyClose: -1 };

    const bodyClose = matchPair(masked, bodyOpen);
    const end = bodyClose === -1 ? masked.length : bodyClose;

    const members = [];
    let i = bodyOpen + 1;
    while (i < end) {
        while (i < end && (/\s/.test(masked[i]) || masked[i] === ';' || masked[i] === ',')) i++;
        if (i >= end) break;

        const member = readMember(classText, masked, i, end);
        if (!member) {
            i++;
            continue;
        }
        members.push(member);
        i = Math.max(member.end, i + 1);
    }

    return { members, bodyOpen, bodyClose };
}

function readMember(text, masked, start, limit) {
    let pos = skipSpace(masked, start);
    let isStatic = false;
    let isAsync = false;
    let isGenerator = false;
    let accessor = null;

    if (masked.startsWith('static', pos) && !isIdentifierPart(masked[pos + 6])) {
        isStatic = true;
        pos = skipSpace(masked, pos + 6);
    }

    if (masked.startsWith('async', pos) && !isIdentifierPart(masked[pos + 5])
        && masked[skipSpace(masked, pos + 5)] !== '(') {
        isAsync = true;
        pos = skipSpace(masked, pos + 5);
    }

    if (masked[pos] === '*') {
        isGenerator = true;
        pos = skipSpace(masked, pos + 1);
    }

    if ((masked.startsWith('get', pos) || masked.startsWith('set', pos))
        && !isIdentifierPart(masked[pos + 3])) {
        const candidate = masked.slice(pos, pos + 3);
        const after = skipSpace(masked, pos + 3);
        if (masked[after] !== '(') {
            accessor = candidate;
            pos = after;
        }
    }

    let name = null;
    if (masked[pos] === '#') {
        const privateTok = readWord(masked, pos + 1);
        if (privateTok.start === pos + 1 && privateTok.word) name = '#' + privateTok.word;
        pos = privateTok.end;
    } else {
        const nameTok = readWord(masked, pos);
        if (nameTok.word) {
            name = nameTok.word;
            pos = nameTok.end;
        }
    }

    if (!name) {
        const stop = Math.min(statementEnd(masked, pos), limit);
        const end = Math.max(stop, start + 1);
        return { kind: 'other', name: null, isStatic, start, end, text: text.slice(start, end) };
    }

    const after = skipSpace(masked, pos);

    if (masked[after] === '(') {
        const paramsClose = matchPair(masked, after);
        const bodyOpen = paramsClose === -1 ? -1 : findChar(masked, '{', paramsClose + 1);
        const bodyClose = bodyOpen === -1 ? -1 : matchPair(masked, bodyOpen);
        const end = bodyClose === -1 ? limit : Math.min(bodyClose + 1, limit);

        return {
            kind: name === 'constructor' ? 'constructor' : (accessor || 'method'),
            name,
            isStatic,
            isAsync,
            isGenerator,
            params: bodyOpen === -1 ? '' : text.slice(after + 1, paramsClose),
            body: bodyClose === -1 ? null : text.slice(bodyOpen + 1, bodyClose),
            start,
            end,
            text: text.slice(start, end)
        };
    }

    // A field: `name = value;`, optionally static.
    const stop = Math.min(statementEnd(masked, after), limit);
    const equals = findChar(masked.slice(0, stop), '=', after);

    return {
        kind: 'field',
        name,
        isStatic,
        start,
        end: stop,
        init: equals === -1 ? null : text.slice(equals + 1, stop).replace(/;\s*$/, '').trim(),
        text: text.slice(start, stop)
    };
}

function memberKey(member) {
    return `${member.isStatic ? 'static ' : ''}${member.kind === 'get' || member.kind === 'set' ? member.kind + ' ' : ''}${member.name}`;
}

// --- patch generation --------------------------------------------------------

function unitKey(item) {
    return `${item.kind}:${item.name || item.exportedAs || 'anonymous'}`;
}

function targetExpression(item) {
    if (item.exportedAs === 'default') return 'exports.default';
    if (item.exportedAs) return `exports.${item.exportedAs}`;
    return null;
}

function describeUnit(item) {
    if (item.kind === 'class') return item.name ? `class ${item.name}` : 'the anonymous class';
    return `${item.kind} ${item.name || '(anonymous)'}`;
}

function unsupportedReason(member) {
    if (member.kind === 'constructor') {
        return 'constructors cannot be swapped without breaking objects that already exist';
    }
    if (member.kind === 'get' || member.kind === 'set') {
        return 'accessors need Object.defineProperty; write that part by hand';
    }
    if (member.name && member.name.startsWith('#')) {
        return 'private members are not reachable from outside the class';
    }
    if (member.kind === 'field') {
        return member.isStatic
            ? 'this static field has no initialiser to copy'
            : 'instance fields are set per object at construction; move the logic into a method';
    }
    return 'this member is not a plain method or static field';
}

function buildMemberPatch(member, existed) {
    if (member.kind === 'constructor' || member.kind === 'get' || member.kind === 'set') return null;
    if (member.name && member.name.startsWith('#')) return null;
    if (member.kind === 'other') return null;

    if (member.kind === 'field') {
        if (!member.isStatic || member.init === null || member.init === '') return null;
        return { kind: 'field', name: member.name, init: member.init, existed };
    }

    if (member.body === null) return null;

    return {
        kind: 'method',
        name: member.name,
        isStatic: member.isStatic,
        isAsync: member.isAsync,
        isGenerator: member.isGenerator,
        params: member.params,
        body: member.body,
        existed
    };
}

// Imports are resolved when Vite builds the game, so they are not fields of the
// exports object. A generated patch rebinds them through `api.import`, which
// loads the same live module the game already holds.
function parseImports(source) {
    const imports = [];

    for (const item of parseUnits(source)) {
        if (item.kind !== 'import') continue;

        const text = item.text.replace(/^import\s+/, '').replace(/;\s*$/, '').trim();
        const from = /^([\s\S]*?)\s*from\s*(['"])([^'"]+)\2$/.exec(text);
        if (!from) continue;

        const clause = from[1].trim();
        const specifier = from[3];
        if (!clause) continue;

        const namespace = /^\*\s+as\s+([A-Za-z_$][\w$]*)$/.exec(clause);
        if (namespace) {
            imports.push({ local: namespace[1], imported: '*', specifier });
            continue;
        }

        let rest = clause;
        const named = /\{([\s\S]*?)\}/.exec(rest);
        if (named) {
            for (const entry of named[1].split(',')) {
                const parts = entry.trim().split(/\s+as\s+/);
                const imported = (parts[0] || '').trim();
                const local = (parts[1] || parts[0] || '').trim();
                if (/^[A-Za-z_$][\w$]*$/.test(imported) && /^[A-Za-z_$][\w$]*$/.test(local)) {
                    imports.push({ local, imported, specifier });
                }
            }
            rest = rest.replace(named[0], '').replace(/,\s*$/, '').trim();
        }

        if (/^[A-Za-z_$][\w$]*$/.test(rest)) {
            imports.push({ local: rest, imported: 'default', specifier });
        }
    }

    return imports;
}

function usedImports(body, imports) {
    if (!body) return [];
    const found = new Map();
    const masked = maskSource(body);

    for (const entry of imports) {
        if (found.has(entry.local)) continue;
        const pattern = new RegExp(`(^|[^\\w$.])${entry.local.replace(/\$/g, '\\$')}(?![\\w$])`);
        if (pattern.test(masked)) found.set(entry.local, entry);
    }

    return [...found.values()];
}

// A patch can load a module only through ModulePatcher's registry, which holds
// src/js. Anything else (npm packages, libraries/, resources/) stays unreachable
// and is reported as a warning instead.
function resolveModulePath(file, specifier) {
    if (typeof specifier !== 'string' || specifier === '') return null;

    if (specifier.startsWith('/')) {
        let absolute = specifier.replace(/^\/+/, '');
        if (absolute.startsWith('src/js/')) absolute = absolute.slice('src/js/'.length);
        return isModulePath(absolute) ? absolute : null;
    }

    if (!specifier.startsWith('.')) return null;

    let normalized = file.replace(/\\/g, '/').trim();
    while (normalized.startsWith('./')) normalized = normalized.slice(2);
    if (normalized.startsWith('src/js/')) normalized = normalized.slice('src/js/'.length);

    const parts = normalized.split('/');
    parts.pop();

    for (const part of specifier.split('/')) {
        if (part === '' || part === '.') continue;
        if (part === '..') {
            if (parts.length === 0) return null;
            parts.pop();
        } else {
            parts.push(part);
        }
    }

    const resolved = parts.join('/');
    return isModulePath(resolved) ? resolved : null;
}

function isModulePath(path) {
    return /\.js$/.test(path) && !path.startsWith('..') && !path.includes('/../');
}

function importBinding(entry) {
    const specifier = entry.specifier.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    if (entry.imported === '*') return `const ${entry.local} = api.import('${specifier}');`;
    if (entry.imported === 'default') return `const ${entry.local} = api.import('${specifier}').default;`;
    if (entry.imported === entry.local) return `const { ${entry.local} } = api.import('${specifier}');`;
    return `const { ${entry.imported}: ${entry.local} } = api.import('${specifier}');`;
}

// `originalSource` is the file as it ships, `editedSource` what the IDE holds
// now. Returns the patch script plus what could not be converted.
export function generatePatch(file, originalSource, editedSource) {
    const result = { file, changed: false, source: '', converted: [], skipped: [], warnings: [] };

    if (typeof originalSource !== 'string' || typeof editedSource !== 'string') return result;
    if (originalSource === editedSource) return result;

    result.changed = true;

    const before = new Map();
    for (const item of parseUnits(originalSource)) before.set(unitKey(item), item);

    const after = new Map();
    for (const item of parseUnits(editedSource)) after.set(unitKey(item), item);

    const imports = parseImports(originalSource);
    const bindings = new Map();
    const classes = [];

    for (const [key, item] of after) {
        const original = before.get(key);

        if (!original) {
            result.skipped.push({
                unit: describeUnit(item),
                reason: 'it is new in this file; a patch can only change what the file already defines'
            });
            continue;
        }
        before.delete(key);
        if (original.text === item.text) continue;

        if (item.kind === 'import') {
            result.skipped.push({
                unit: describeUnit(item),
                reason: 'imports are resolved when the game is built and are not on the namespace'
            });
            continue;
        }

        if (item.kind !== 'class') {
            result.skipped.push({
                unit: describeUnit(item),
                reason: item.kind === 'function'
                    ? 'module-level functions are not reachable from the namespace; move the change into a class'
                    : 'module-level values are read-only through the namespace; change what uses them instead'
            });
            continue;
        }

        const target = targetExpression(item);
        const editedMembers = parseClassMembers(item.text).members;
        const originalMembers = parseClassMembers(original.text).members;
        const remaining = new Map(originalMembers.map((member) => [memberKey(member), member]));
        const classPatch = { target, methods: [], fields: [] };

        for (const member of editedMembers) {
            const memberId = memberKey(member);
            const previous = remaining.get(memberId);
            remaining.delete(memberId);

            if (previous && previous.text === member.text) continue;

            const name = `${item.name || 'class'}.${member.name}`;
            if (!target) {
                result.skipped.push({ unit: name, reason: 'the file does not export this class, so a patch cannot reach it' });
                continue;
            }
            if (member.kind === 'other') {
                result.skipped.push({ unit: name, reason: unsupportedReason(member) });
                continue;
            }
            if (member.kind === 'field' && member.init && /\bsuper\b/.test(maskSource(member.init))) {
                result.skipped.push({ unit: name, reason: 'a static field initialiser that calls super cannot be moved into a patch' });
                continue;
            }

            const built = buildMemberPatch(member, !!previous);
            if (!built) {
                result.skipped.push({ unit: name, reason: unsupportedReason(member) });
                continue;
            }

            const uses = usedImports(built.kind === 'field' ? built.init : built.body, imports);
            const unresolved = [];
            for (const entry of uses) {
                if (resolveModulePath(file, entry.specifier)) bindings.set(entry.local, entry);
                else unresolved.push(entry);
            }
            if (unresolved.length > 0) {
                result.warnings.push({
                    unit: name,
                    identifiers: unresolved.map((entry) => entry.local),
                    specifiers: [...new Set(unresolved.map((entry) => entry.specifier))]
                });
            }

            classPatch[built.kind === 'field' ? 'fields' : 'methods'].push(built);
            result.converted.push({ unit: name });
        }

        if (classPatch.methods.length > 0 || classPatch.fields.length > 0) classes.push(classPatch);

        for (const member of remaining.values()) {
            result.skipped.push({
                unit: `${item.name || 'class'}.${member.name}`,
                reason: 'it was deleted; a patch cannot remove game behaviour safely'
            });
        }
    }

    for (const item of before.values()) {
        if (item.kind === 'import') continue;
        result.skipped.push({
            unit: describeUnit(item),
            reason: 'it was removed from the file; a patch cannot delete game code safely'
        });
    }

    if (classes.length === 0) return result;

    const lines = [
        `// Generated from your edits to ${file}.`,
        '// Keep editing that file in the Source view and this script is rewritten;',
        '// edit this text yourself and the IDE stops regenerating it.',
        '//',
        "// Runs with `exports` bound to that file's live module namespace, so these",
        '// assignments change the class the game is already using - not a copy.',
        '// Methods live in a subclass of it, so `super` still reaches the original,',
        '// and imports are loaded from the same modules the game already uses.'
    ];

    for (const warning of result.warnings) {
        lines.push('//');
        lines.push(`// Warning: ${warning.unit} uses ${warning.identifiers.join(', ')} (from ${warning.specifiers.join(', ')}),`);
        lines.push('// which a patch cannot load. This will throw until that reference is');
        lines.push('// replaced with something the patch can reach.');
    }

    if (bindings.size > 0) {
        lines.push('');
        for (const entry of bindings.values()) lines.push(importBinding(entry));
    }

    const restores = [];
    let saved = 0;

    classes.forEach((patch, index) => {
        const targetName = `Target${index}`;
        lines.push('');
        lines.push(`const ${targetName} = ${patch.target};`);

        if (patch.methods.length > 0) {
            // A shim between the live class and the patched one keeps a copy of
            // every replaced member. `super.x()` inside the new method then finds
            // the stock implementation instead of calling itself forever.
            lines.push(`const _Base${index} = class extends ${targetName} {};`);
            for (const method of patch.methods) {
                const holder = method.isStatic ? `_Base${index}` : `_Base${index}.prototype`;
                const source = method.isStatic ? targetName : `${targetName}.prototype`;
                lines.push(`Object.defineProperty(${holder}, '${method.name}', { value: ${source}.${method.name}, writable: true, configurable: true });`);
            }

            lines.push(`const _Patched${index} = class extends _Base${index} {`);
            for (const method of patch.methods) {
                const prefix = `${method.isStatic ? 'static ' : ''}${method.isAsync ? 'async ' : ''}${method.isGenerator ? '*' : ''}`;
                lines.push(`    ${prefix}${method.name}(${method.params}) {${method.body}}`);
            }
            lines.push('};');

            for (const method of patch.methods) {
                const holder = method.isStatic ? targetName : `${targetName}.prototype`;
                const value = method.isStatic
                    ? `_Patched${index}.${method.name}`
                    : `_Patched${index}.prototype.${method.name}`;
                const savedName = `_before_${saved++}`;
                lines.push(`const ${savedName} = ${holder}.${method.name};`);
                lines.push(`Object.defineProperty(${holder}, '${method.name}', { value: ${value}, writable: true, configurable: true });`);
                restores.push(method.existed
                    ? `Object.defineProperty(${holder}, '${method.name}', { value: ${savedName}, writable: true, configurable: true });`
                    : `delete ${holder}.${method.name};`);
            }
        }

        for (const field of patch.fields) {
            const savedName = `_before_${saved++}`;
            lines.push(`const ${savedName} = ${targetName}.${field.name};`);
            lines.push(`${targetName}.${field.name} = ${field.init};`);
            restores.push(field.existed
                ? `${targetName}.${field.name} = ${savedName};`
                : `delete ${targetName}.${field.name};`);
        }
    });

    lines.push('');
    lines.push('// Disabling the patch calls this and the stock members come back.');
    lines.push('return () => {');
    for (const restore of restores) lines.push(`    ${restore}`);
    lines.push('};');
    lines.push('');

    result.source = lines.join('\n');
    return result;
}

export const SourcePatch = {
    generatePatch,
    parseUnits,
    parseClassMembers
};

export default SourcePatch;
