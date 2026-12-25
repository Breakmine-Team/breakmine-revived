// A small preprocessor for shaderpack sources. It resolves #include (Iris
// packs split programs over many files), evaluates #if/#ifdef/#elif so that
// includes inside dead branches are not loaded, and keeps #define lines for the
// GLSL compiler. It does not try to be a full C preprocessor.

const INCLUDE_PATTERN = /^\s*#\s*include\s+[<"]([^>"]+)[>"]/;
const DEFINE_PATTERN = /^\s*#\s*define\s+([A-Za-z_]\w*)(?:\s+(.*))?$/;
const IFDEF_PATTERN = /^\s*#\s*ifdef\s+([A-Za-z_]\w*)\s*$/;
const IFNDEF_PATTERN = /^\s*#\s*ifndef\s+([A-Za-z_]\w*)\s*$/;
const IF_PATTERN = /^\s*#\s*if\s+(.+)$/;
const ELIF_PATTERN = /^\s*#\s*elif\s+(.+)$/;
const ELSE_PATTERN = /^\s*#\s*else\s*$/;
const ENDIF_PATTERN = /^\s*#\s*endif\s*$/;

export function normalizeShaderPath(path) {
    let value = String(path || '').replace(/\\/g, '/').trim();
    if (value.startsWith('/')) {
        return value.slice(1);
    }
    return value;
}

export function joinShaderPath(base, target) {
    if (target.startsWith('/')) {
        return normalizeShaderPath(target);
    }

    const parts = (base ? base.split('/').slice(0, -1) : []).concat(target.split('/'));
    const stack = [];
    for (const part of parts) {
        if (part === '' || part === '.') {
            continue;
        }
        if (part === '..') {
            stack.pop();
            continue;
        }
        stack.push(part);
    }
    return stack.join('/');
}

function stripLineComment(text) {
    const index = text.indexOf('//');
    return (index === -1 ? text : text.slice(0, index)).trim();
}

function tokenize(expression) {
    const tokens = [];
    const pattern = /\s*(\d+\.\d*(?:[eE][+-]?\d+)?|\d+(?:[eE][+-]?\d+)?|0[xX][0-9a-fA-F]+|[A-Za-z_]\w*|&&|\|\||==|!=|<=|>=|<<|>>|[()!~<>+\-*/%&|^])/g;
    let match;
    while ((match = pattern.exec(expression)) !== null) {
        tokens.push(match[1]);
        if (pattern.lastIndex === match.index) {
            pattern.lastIndex++;
        }
    }
    return tokens;
}

// Reads a number, an identifier (through the macro table) or a parenthesised
// expression. Any operator it does not know is treated as 0, which keeps a
// strange #if from stopping the whole pack.
function evaluateExpression(expression, resolveIdentifier) {
    const tokens = tokenize(expression);
    let index = 0;

    const peek = () => tokens[index];
    const next = () => tokens[index++];

    function primary() {
        const token = next();
        if (token === undefined) {
            return 0;
        }
        if (token === '(') {
            const value = orExpression();
            if (peek() === ')') {
                next();
            }
            return value;
        }
        if (token === '!') {
            return primary() ? 0 : 1;
        }
        if (token === '~') {
            return ~toNumber(primary());
        }
        if (token === '-') {
            return -toNumber(primary());
        }
        if (token === '+') {
            return toNumber(primary());
        }

        if (/^\d/.test(token) || /^0[xX]/.test(token)) {
            return Number(token) || 0;
        }
        if (token === 'true') {
            return 1;
        }
        if (token === 'false') {
            return 0;
        }
        if (/^[A-Za-z_]\w*$/.test(token)) {
            return toNumber(resolveIdentifier(token));
        }
        return 0;
    }

    function multiplicative() {
        let value = toNumber(primary());
        while (peek() === '*' || peek() === '/' || peek() === '%') {
            const operator = next();
            const right = toNumber(primary());
            if (operator === '*') {
                value *= right;
            } else if (operator === '/') {
                value = right === 0 ? 0 : value / right;
            } else {
                value = right === 0 ? 0 : value % right;
            }
        }
        return value;
    }

    function additive() {
        let value = toNumber(multiplicative());
        while (peek() === '+' || peek() === '-') {
            const operator = next();
            const right = toNumber(multiplicative());
            value = operator === '+' ? value + right : value - right;
        }
        return value;
    }

    function relational() {
        let value = toNumber(additive());
        while (peek() === '<' || peek() === '>' || peek() === '<=' || peek() === '>=') {
            const operator = next();
            const right = toNumber(additive());
            if (operator === '<') {
                value = value < right ? 1 : 0;
            } else if (operator === '>') {
                value = value > right ? 1 : 0;
            } else if (operator === '<=') {
                value = value <= right ? 1 : 0;
            } else {
                value = value >= right ? 1 : 0;
            }
        }
        return value;
    }

    function equality() {
        let value = toNumber(relational());
        while (peek() === '==' || peek() === '!=') {
            const operator = next();
            const right = toNumber(relational());
            value = (operator === '==') === (value === right) ? 1 : 0;
        }
        return value;
    }

    function bitAnd() {
        let value = toNumber(equality());
        while (peek() === '&' || peek() === '^' || peek() === '|') {
            const operator = next();
            const right = toNumber(equality());
            if (operator === '&') {
                value = toNumber(value) & toNumber(right);
            } else if (operator === '^') {
                value = toNumber(value) ^ toNumber(right);
            } else {
                value = toNumber(value) | toNumber(right);
            }
        }
        return value;
    }

    function andExpression() {
        let value = toNumber(bitAnd());
        while (peek() === '&&') {
            next();
            const right = toNumber(bitAnd());
            value = value !== 0 && right !== 0 ? 1 : 0;
        }
        return value;
    }

    function orExpression() {
        let value = toNumber(andExpression());
        while (peek() === '||') {
            next();
            const right = toNumber(andExpression());
            value = value !== 0 || right !== 0 ? 1 : 0;
        }
        return value;
    }

    return orExpression();
}

function toNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

export default class GlslPreprocessor {

    constructor(readFile, macros = {}, rootPrefix = '') {
        this.readFile = readFile;
        this.rootPrefix = rootPrefix;
        this.macros = new Map();
        for (const [name, value] of Object.entries(macros)) {
            this.macros.set(name, value === undefined || value === null ? '1' : String(value));
        }
        this.errors = [];
        this.includeStack = [];
    }

    isDefined(name) {
        return this.macros.has(name);
    }

    // Follows a macro to a number, up to a small depth so a chain like
    // "#define A B" / "#define B 3" still reads as 3.
    macroValue(name, depth = 0) {
        if (!this.macros.has(name) || depth > 8) {
            return 0;
        }

        const raw = stripLineComment(this.macros.get(name) || '');
        if (raw === '') {
            return 1;
        }

        if (/^[A-Za-z_]\w*$/.test(raw)) {
            return this.macroValue(raw, depth + 1);
        }

        const number = Number(raw.replace(/[fFuU]$/, ''));
        if (Number.isFinite(number)) {
            return number;
        }

        return evaluateExpression(raw, (identifier) => this.macroValue(identifier, depth + 1));
    }

    // Replaces numeric macros in code lines. GLSL 1.20 lets an int stand in for
    // a float, GLSL ES 3.00 does not, so the translator needs the numbers in
    // front of it to add the casts.
    expandNumericMacros(line) {
        if (this.macros.size === 0 || line.indexOf('#') === 0) {
            return line;
        }

        let result = line;
        for (const [name, value] of this.macros) {
            if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(value)) {
                continue;
            }
            const pattern = new RegExp(`\\b${name}\\b`, 'g');
            if (pattern.test(result)) {
                // A whole number becomes a float literal: GLSL ES 3.00 will not
                // convert an int on its own, and most of these options are used
                // in float maths.
                const replacement = /^-?\d+$/.test(value) ? `${value}.0` : value;
                result = result.replace(pattern, replacement);
            }
        }
        return result;
    }

    evaluateCondition(expression) {
        const cleaned = stripLineComment(expression)
            .replace(/defined\s*\(\s*([A-Za-z_]\w*)\s*\)/g, (_all, name) => (this.isDefined(name) ? '1' : '0'))
            .replace(/defined\s+([A-Za-z_]\w*)/g, (_all, name) => (this.isDefined(name) ? '1' : '0'));

        return evaluateExpression(cleaned, (identifier) => this.macroValue(identifier)) !== 0;
    }

    process(source, filePath = '') {
        const lines = String(source == null ? '' : source).replace(/\r\n?/g, '\n').split('\n');
        const output = [];
        const stack = [];
        let active = true;

        const emit = (line) => {
            if (active) {
                output.push(line);
            }
        };

        for (const line of lines) {
            let match = line.match(INCLUDE_PATTERN);
            if (match) {
                if (!active) {
                    continue;
                }

                // A leading slash means "from the pack root", the way Iris
                // packs write includes. Anything else is relative to the file.
                const includePath = match[1].startsWith('/')
                    ? joinShaderPath('', this.rootPrefix + match[1].slice(1))
                    : joinShaderPath(filePath, match[1]);
                if (this.includeStack.includes(includePath)) {
                    this.errors.push(`Recursive include: ${includePath}`);
                    continue;
                }
                if (this.includeStack.length > 32) {
                    this.errors.push('Include depth limit reached');
                    continue;
                }

                const included = this.readFile(includePath);
                if (included === null || included === undefined) {
                    this.errors.push(`Cannot find include: ${includePath}`);
                    output.push(`// missing include: ${includePath}`);
                    continue;
                }

                this.includeStack.push(includePath);
                output.push(this.process(included, includePath));
                this.includeStack.pop();
                continue;
            }

            if ((match = line.match(IFDEF_PATTERN))) {
                const condition = this.isDefined(match[1]);
                stack.push({ parentActive: active, taken: condition, active: active && condition });
                active = active && condition;
                continue;
            }

            if ((match = line.match(IFNDEF_PATTERN))) {
                const condition = !this.isDefined(match[1]);
                stack.push({ parentActive: active, taken: condition, active: active && condition });
                active = active && condition;
                continue;
            }

            if ((match = line.match(IF_PATTERN))) {
                const condition = this.evaluateCondition(match[1]);
                stack.push({ parentActive: active, taken: condition, active: active && condition });
                active = active && condition;
                continue;
            }

            if ((match = line.match(ELIF_PATTERN))) {
                const frame = stack[stack.length - 1];
                if (frame) {
                    const condition = !frame.taken && frame.parentActive && this.evaluateCondition(match[1]);
                    frame.taken = frame.taken || condition;
                    frame.active = condition;
                    active = condition;
                }
                continue;
            }

            if (ELSE_PATTERN.test(line)) {
                const frame = stack[stack.length - 1];
                if (frame) {
                    const condition = !frame.taken && frame.parentActive;
                    frame.taken = true;
                    frame.active = condition;
                    active = condition;
                }
                continue;
            }

            if (ENDIF_PATTERN.test(line)) {
                const frame = stack.pop();
                active = frame ? frame.parentActive : true;
                continue;
            }

            if (!active) {
                continue;
            }

            if ((match = line.match(DEFINE_PATTERN))) {
                const value = stripLineComment(match[2] || '');
                this.macros.set(match[1], value === '' ? '1' : value);
                output.push(line);
                continue;
            }

            const undef = /^\s*#\s*undef\s+([A-Za-z_]\w*)/.exec(line);
            if (undef) {
                this.macros.delete(undef[1]);
                output.push(line);
                continue;
            }

            output.push(this.expandNumericMacros(line));
        }

        if (stack.length > 0) {
            this.errors.push('Unclosed #if block');
        }

        return output.join('\n');
    }
}
