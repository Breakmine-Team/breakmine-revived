// Turns the fixed function GLSL 1.20 that OptiFine and Iris packs are written
// in into the GLSL ES 3.00 that WebGL2 compiles. Only the pieces a shaderpack
// uses are handled: the whole renderer, not the shader language, is what limits
// which packs run.

const VERTEX_MATRIX_UNIFORMS = [
    'uniform mat4 modelViewMatrix;',
    'uniform mat4 projectionMatrix;'
].join('\n');

const PRECISION = [
    'precision highp float;',
    'precision highp int;'
].join('\n');

const FALLBACK_VERTEX_SOURCE = [
    '#version 120',
    'varying vec2 texUV;',
    'void main() {',
    '   gl_Position = ftransform();',
    '   texUV = gl_MultiTexCoord0.st;',
    '}'
].join('\n');

export function getFallbackVertexSource() {
    return FALLBACK_VERTEX_SOURCE;
}

// Built-in functions that GLSL ES 3.00 adds and GLSL 1.20 does not have. A
// pack is free to define its own function with one of these names, which ES
// rejects, so those definitions and their calls are renamed.
const ES3_BUILTINS = [
    'round', 'trunc', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
    'isnan', 'isinf', 'fma', 'frexp', 'ldexp', 'transpose', 'inverse',
    'determinant', 'outerProduct', 'texture', 'textureLod', 'textureProj',
    'textureGrad', 'textureSize', 'textureOffset', 'texelFetch',
    'packSnorm2x16', 'unpackSnorm2x16', 'packUnorm2x16', 'unpackUnorm2x16',
    'packHalf2x16', 'unpackHalf2x16', 'floatBitsToInt', 'floatBitsToUint',
    'intBitsToFloat', 'uintBitsToFloat'
];

function renameBuiltinCollisions(text) {
    let result = text;

    for (const name of ES3_BUILTINS) {
        const definition = new RegExp(`\\b(?:float|int|bool|vec[234]|ivec[234]|mat[234])\\s+${name}\\s*\\(`);
        if (!definition.test(result)) {
            continue;
        }
        result = result.replace(new RegExp(`\\b${name}\\b`, 'g'), `mc_${name}`);
    }

    return result;
}

const FLOAT_LITERAL = '(?:\\d+\\.\\d*(?:[eE][+-]?\\d+)?|\\.\\d+(?:[eE][+-]?\\d+)?)';
const INT_LITERAL = '\\d+';
const BINARY_OPERATOR = '(?:\\*|\\/|\\+|\\-|<=|>=|==|!=|<|>)';

// GLSL 1.20 converts int to float on its own; GLSL ES 3.00 refuses. Wrap the
// integer side of a mixed expression in float() so the same source compiles.
function fixMixedNumericTypes(text) {
    let result = text;

    const floatThenInt = new RegExp(`(${FLOAT_LITERAL})\\s*(${BINARY_OPERATOR})\\s*(-?\\s*)(${INT_LITERAL})(?![\\w.])`, 'g');
    result = result.replace(floatThenInt, (_all, left, operator, sign, right) => `${left} ${operator} ${sign}float(${right})`);

    const intThenFloat = new RegExp(`(?<![\\w.])(${INT_LITERAL})\\s*(${BINARY_OPERATOR})\\s*(-?\\s*)(${FLOAT_LITERAL})`, 'g');
    result = result.replace(intThenFloat, (_all, left, operator, sign, right) => `float(${left}) ${operator} ${sign}${right}`);

    // float f = 1;  ->  float f = float(1);
    result = result.replace(
        new RegExp(`\\b(float|double)\\s+([A-Za-z_]\\w*)\\s*=\\s*(-?\\s*)(${INT_LITERAL})(?![\\w.])`, 'g'),
        (_all, type, name, sign, value) => `${type} ${name} = ${sign}float(${value})`
    );

    return result;
}

// Integer uniforms are used in float maths by most packs (worldTime times a
// float, entityId compared with a float). They become float uniforms, and the
// integer literals they are compared with become float literals too.
function convertIntUniforms(text) {
    const names = [];

    let result = text.replace(
        /uniform\s+(int|ivec2|ivec3|ivec4)\s+([A-Za-z_]\w*)\s*;/g,
        (_all, type, name) => {
            names.push(name);
            const replacement = type === 'int' ? 'float' : type.replace('i', '');
            return `uniform ${replacement} ${name};`;
        }
    );

    for (const name of names) {
        const reference = `(?:${name}(?:\\s*\\.\\s*[xyzwrgba])?)`;
        result = result.replace(
            new RegExp(`(${reference})\\s*(==|!=|<=|>=|<|>)\\s*(-?\\d+)(?![\\w.])`, 'g'),
            '$1 $2 $3.0'
        );
        result = result.replace(
            new RegExp(`(-?\\d+)(?![\\w.])\\s*(==|!=|<=|>=|<|>)\\s*(${reference})`, 'g'),
            '$1.0 $2 $3'
        );
    }

    return result;
}

function findClosingParen(text, openIndex) {
    let depth = 0;

    for (let index = openIndex; index < text.length; index++) {
        if (text[index] === '(') depth++;
        if (text[index] === ')') {
            depth--;
            if (depth === 0) return index;
        }
    }

    return -1;
}

// Built-in functions that only take floats. GLSL 1.20 turns the integer in
// "pow(2, 8)" into a float; GLSL ES 3.00 rejects it.
const FLOAT_ONLY_BUILTINS = [
    'pow', 'exp', 'log', 'exp2', 'log2', 'sqrt', 'inversesqrt',
    'sin', 'cos', 'tan', 'asin', 'acos', 'atan',
    'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
    'floor', 'trunc', 'round', 'roundEven', 'ceil', 'fract', 'mod',
    'mix', 'step', 'smoothstep',
    'length', 'distance', 'dot', 'cross', 'normalize',
    'faceforward', 'reflect', 'refract',
    'texture', 'textureLod', 'textureProj', 'textureGrad',
    'dFdx', 'dFdy', 'fwidth'
];

function convertBuiltinArguments(text, intNames) {
    let result = text;

    // Two passes so a call nested inside another call is reached too.
    for (let pass = 0; pass < 2; pass++) {
        for (const name of FLOAT_ONLY_BUILTINS) {
            const pattern = new RegExp(`\\b${name}\\s*\\(`, 'g');
            let output = '';
            let last = 0;
            let match;

            while ((match = pattern.exec(result)) !== null) {
                const openIndex = match.index + match[0].length - 1;
                const closeIndex = findClosingParen(result, openIndex);
                if (closeIndex === -1) {
                    break;
                }

                const args = splitDeclarators(result.slice(openIndex + 1, closeIndex));
                const converted = args
                    .map(arg => {
                        if (/^\s*-?\d+\s*$/.test(arg)) {
                            return `${arg.trim()}.0`;
                        }
                        const identifier = /^\s*([A-Za-z_]\w*)\s*$/.exec(arg);
                        if (identifier && intNames.has(identifier[1])) {
                            return `float(${identifier[1]})`;
                        }
                        return arg;
                    })
                    .join(',');

                output += result.slice(last, openIndex + 1) + converted;
                last = closeIndex;
                pattern.lastIndex = closeIndex;
            }

            if (last > 0) {
                result = output + result.slice(last);
            }
        }
    }

    return result;
}

// textureSize() returns ivec2, which a pack may assign to a vec2.
function fixTextureSizeResult(text) {
    return text.replace(
        /\bvec([234])\s+([A-Za-z_]\w*)\s*=\s*textureSize\s*\(/g,
        (_all, size, name) => `vec${size} ${name} = vec${size}(textureSize(`
    ).replace(
        /(vec[234]\s+[A-Za-z_]\w*\s*=\s*vec[234]\(textureSize\([^;]*?)\)(?!\))/g,
        '$1))'
    );
}

// A pack may use uint for a plain number ("const uint bits ="). When no bit
// operation uses that name the type is float, which GLSL ES 3.00 mixes with
// vectors.
function convertUintToFloat(text) {
    if (!/\buint\b|\buvec[234]\b/.test(text)) {
        return text;
    }

    const names = new Set();
    for (const match of text.matchAll(/\buint\s+([A-Za-z_]\w*)/g)) {
        names.add(match[1]);
    }
    for (const match of text.matchAll(/\buvec[234]\s+([A-Za-z_]\w*)/g)) {
        names.add(match[1]);
    }

    const converted = new Set();
    for (const name of names) {
        const bitwise = new RegExp(
            `(?:\\b${name}\\b[^;\\n]*(?<![&])&(?![&])|(?<![&])&(?![&])[^;\\n]*\\b${name}\\b|\\b${name}\\b[^;\\n]*(?:<<|>>)|(?:<<|>>)[^;\\n]*\\b${name}\\b)`
        );
        if (!bitwise.test(text)) {
            converted.add(name);
        }
    }

    if (converted.size === 0) {
        return text;
    }

    for (const name of converted) {
        text = text.replace(new RegExp(`\\buint\\s+${name}\\b`, 'g'), `float ${name}`);
    }

    // With no uint name left, its casts become float casts too.
    if (!/\buint\s+[A-Za-z_]|\buvec[234]\s+[A-Za-z_]/.test(text)) {
        text = text.replace(/\buvec([234])\b/g, 'vec$1').replace(/\buint\b/g, 'float');
    }

    return text;
}

function collectIntNames(text) {
    const names = new Set();
    const declaration = /\b(?:int|ivec[234])\s+([A-Za-z_]\w*)/g;
    let match;

    while ((match = declaration.exec(text)) !== null) {
        names.add(match[1]);
    }

    return names;
}

// An int literal next to a float variable ("1 - f", "i < 16") needs a float
// literal. Names that really are int are left alone, and layout() keeps its
// integer values.
const OPERATORS = '[+\\-*/<>=!:?]';

function fixIntLiteralOperands(text, intNames) {
    const savedLayouts = [];
    text = text.replace(/layout\s*\([^)]*\)/g, (layout) => {
        savedLayouts.push(layout);
        return `mc_layout_${savedLayouts.length - 1}`;
    });

    text = text.replace(
        new RegExp(`(?<![\\w.])(-?\\d+)(?![\\w.])\\s*${OPERATORS}\\s*([A-Za-z_]\\w*)`, 'g'),
        (all, literal, name) => (intNames.has(name) ? all : `${literal}.0${all.slice(literal.length)}`)
    );

    text = text.replace(
        new RegExp(`\\b([A-Za-z_]\\w*)\\s*${OPERATORS}\\s*(?<![\\w.])(-?\\d+)(?![\\w.])`, 'g'),
        (all, name, literal) => (intNames.has(name) ? all : `${all.slice(0, all.length - literal.length)}${literal}.0`)
    );

    // "return 1;" in a float function converts on its own in 1.20 only.
    text = text.replace(/\breturn\s+(-?\d+)\s*;/g, 'return $1.0;');

    return text.replace(/mc_layout_(\d+)/g, (_all, index) => savedLayouts[Number(index)]);
}

// A loop bound that became a float (from a numeric option) needs a float
// counter, otherwise the comparison is int against float.
function fixFloatLoops(text) {
    return text.replace(
        /for\s*\(\s*int\s+([A-Za-z_]\w*)\s*=\s*(-?\d+)\s*;\s*\1\s*(<=|<|>=|>)\s*([^;]+);\s*\1\s*(\+\+|--)\s*\)/g,
        (all, name, start, operator, bound, step) => {
            if (!/\d+\.\d/.test(bound)) {
                return all;
            }
            return `for (float ${name} = ${start}.0; ${name} ${operator} ${bound}; ${name}${step})`;
        }
    );
}

// GLSL 1.20 drivers (NVIDIA compatibility profile) allow a global variable to
// start from a value that is not constant, like "float windTick = frameTimeCounter;".
// GLSL ES 3.00 does not. The variable is declared empty and the value is set at
// the top of main() instead.
const GLOBAL_TYPES = '(?:const\\s+)?(?:float|int|uint|bool|vec[234]|ivec[234]|uvec[234]|bvec[234]|mat[234](?:x[234])?)';

const TYPE_CONSTRUCTORS = new Set([
    'float', 'int', 'uint', 'bool',
    'vec2', 'vec3', 'vec4', 'ivec2', 'ivec3', 'ivec4', 'uvec2', 'uvec3', 'uvec4',
    'bvec2', 'bvec3', 'bvec4', 'mat2', 'mat3', 'mat4', 'mat2x2', 'mat2x3',
    'mat2x4', 'mat3x2', 'mat3x3', 'mat3x4', 'mat4x2', 'mat4x3', 'mat4x4'
]);

// Splits "a = 1.0, b = vec2(1.0), c" on the commas that are not inside ().
function splitDeclarators(list) {
    const parts = [];
    let depth = 0;
    let current = '';

    for (const character of list) {
        if (character === '(') depth++;
        if (character === ')') depth--;
        if (character === ',' && depth === 0) {
            parts.push(current);
            current = '';
            continue;
        }
        current += character;
    }

    parts.push(current);
    return parts;
}

function isConstantExpression(expression, knownConstants) {
    const withoutCalls = expression.replace(/\.[xyzwrgbastpq]{1,4}\b/g, '');

    for (const match of withoutCalls.matchAll(/[A-Za-z_]\w*/g)) {
        const name = match[0];
        if (TYPE_CONSTRUCTORS.has(name) || knownConstants.has(name)) {
            continue;
        }
        return false;
    }

    return true;
}

function hoistGlobalInitializers(text) {
    const lines = text.split('\n');
    const pending = [];
    const knownConstants = new Set();
    let depth = 0;

    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const code = line.replace(/\/\/.*$/, '').trim();

        if (depth === 0 && code && code[0] !== '#') {
            const declaration = new RegExp(`^(\\s*)(${GLOBAL_TYPES})\\s+(.+?);\\s*$`).exec(line);
            if (declaration) {
                const type = declaration[2];
                const isConst = /^const\b/.test(type);
                const declarators = splitDeclarators(declaration[3]);
                const rebuilt = [];

                for (const declarator of declarators) {
                    const parsed = /^\s*([A-Za-z_]\w*)\s*(?:\[([^\]]*)\])?\s*(?:=\s*([\s\S]+))?\s*$/.exec(declarator);
                    if (!parsed) {
                        rebuilt.push(declarator.trim());
                        continue;
                    }

                    const name = parsed[1];
                    const initializer = parsed[3];

                    if (isConst) {
                        knownConstants.add(name);
                    }

                    if (!initializer || isConst || isConstantExpression(initializer, knownConstants)) {
                        rebuilt.push(declarator.trim());
                        continue;
                    }

                    rebuilt.push(name);
                    pending.push(`${name} = ${initializer.trim()};`);
                }

                lines[index] = `${declaration[1]}${type} ${rebuilt.join(', ')};`;
            }
        }

        depth += (code.match(/\{/g) || []).length - (code.match(/\}/g) || []).length;
    }

    if (pending.length === 0) {
        return text;
    }

    const mainIndex = lines.findIndex(line => /\bvoid\s+main\s*\(/.test(line));
    if (mainIndex === -1) {
        return text;
    }

    let braceIndex = mainIndex;
    while (braceIndex < lines.length && lines[braceIndex].indexOf('{') === -1) {
        braceIndex++;
    }
    if (braceIndex >= lines.length) {
        return text;
    }

    lines.splice(braceIndex + 1, 0, ...pending.map(statement => `   ${statement}`));
    return lines.join('\n');
}

export function translateShader(source, stage, options = {}) {
    const entityName = options.entityAttribute || null;
    const isVertex = stage === 'vertex';
    const colorAttribute = options.colorAttribute || 'color';
    const lightAttribute = options.lightAttribute || 'lightUV';
    const entityAttribute = options.entityAttribute || null;
    const multipleTargets = options.multipleTargets === true;

    const flags = {
        position: false,
        normal: false,
        color: false,
        uv: false,
        lightUV: false,
        entity: false,
        fragData: {}
    };

    // Several render targets at once need a gbuffer pass. Report it instead of
    // producing a shader that silently fails to link.
    if (!multipleTargets) {
        const extraTarget = /gl_FragData\s*\[\s*([1-9][0-9]*)\s*\]/.exec(String(source || ''));
        if (extraTarget) {
            return {
                ok: false,
                error: `gl_FragData[${extraTarget[1]}] needs multiple render targets, which is not supported here.`
            };
        }
    }

    // Iris and OptiFine hand a pack vertex positions that are relative to the
    // eye, with a view matrix that only rotates. This renderer stores chunk
    // positions around the chunk origin and moves the mesh with modelMatrix,
    // so the attribute is turned into a world position first, then the eye is
    // subtracted and the pack's own position maths stays the same.
    const eyeRelative = isVertex && options.eyeRelative !== false;
    const worldPosition = eyeRelative ? '(modelMatrix * vec4(position, 1.0)).xyz' : 'position';

    let text = String(source || '').replace(/^\s*#\s*version[^\n]*/gm, '');

    if (entityName) {
        // The declaration is still "attribute" at this point, so both spellings
        // are removed before the name is replaced.
        text = text.replace(/\b(?:attribute|in)\s+vec4\s+mc_Entity\s*;\s*/g, '');
        text = text.replace(/\bmc_Entity\s*\.\s*x\b/g, () => {
            flags.entity = true;
            return entityName;
        });
        text = text.replace(/\bmc_Entity\b/g, () => {
            flags.entity = true;
            return `vec4(${entityName})`;
        });

        // Packs compare mc_Entity.x with whole numbers ("mc_Entity.x == 10021").
        // The attribute is a float here, so GLSL ES 3.00 wants the numbers as
        // floats too.
        const reference = entityName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        text = text.replace(
            new RegExp(`(${reference})\\s*(==|!=|<=|>=|<|>)\\s*(-?\\d+)(?![\\w.])`, 'g'),
            '$1 $2 $3.0'
        );
        text = text.replace(
            new RegExp(`(-?\\d+)(?![\\w.])\\s*(==|!=|<=|>=|<|>)\\s*(${reference})`, 'g'),
            '$1.0 $2 $3'
        );
    } else if (/\bmc_Entity\b/.test(text)) {
        // No block id attribute: every block reads as entity 0.
        text = text.replace(/\b(?:attribute|in)\s+vec4\s+mc_Entity\s*;\s*/g, '');
        text = text.replace(/\bmc_Entity\b/g, 'vec4(0.0)');
    }

    // mc_midTexCoord marks the middle of a sprite on the atlas. The meshes do
    // not carry it; a sprite that fills its tile is assumed instead.
    text = text.replace(/\b(?:attribute|in)\s+vec4\s+mc_midTexCoord\s*;\s*/g, '');
    if (/\bmc_midTexCoord\b/.test(text)) {
        flags.uv = true;
        text = text.replace(/\bmc_midTexCoord\b/g, 'vec4(uv, 0.0, 1.0)');
    }

    text = text
        .replace(/\bvarying\b/g, isVertex ? 'out' : 'in')
        .replace(/\battribute\b/g, 'in')
        .replace(/\btexture2D\s*\(/g, 'texture(')
        .replace(/\btexture2DLod\s*\(/g, 'textureLod(')
        .replace(/\btexture2DProj\s*\(/g, 'textureProj(')
        .replace(/\bgl_FragData\s*\[\s*(\d+)\s*\]/g, (_all, index) => {
            flags.fragData[index] = true;
            return `mc_FragData${index}`;
        })
        .replace(/\bgl_FragColor\b/g, () => {
            flags.fragData[0] = true;
            return 'mc_FragData0';
        })
        .replace(/\bgl_Vertex\b/g, () => {
            flags.position = true;
            return eyeRelative ? `(vec4(${worldPosition} - cameraPosition, 1.0))` : '(vec4(position, 1.0))';
        })
        .replace(/\bgl_Normal\b/g, () => {
            flags.normal = true;
            return 'aNormal';
        })
        .replace(/\bgl_Color\b/g, () => {
            flags.color = true;
            return colorAttribute;
        })
        .replace(/\bgl_MultiTexCoord0\b/g, () => {
            flags.uv = true;
            return 'vec4(uv, 0.0, 1.0)';
        })
        .replace(/\bgl_MultiTexCoord1\b/g, () => {
            flags.lightUV = true;
            return `vec4(${lightAttribute}, 0.0, 1.0)`;
        })
        .replace(/\bgl_TextureMatrix\s*\[\s*\d+\s*\]/g, 'mat4(1.0)')
        .replace(/\bgl_NormalMatrix\b/g, eyeRelative ? 'mat3(mc_modelView)' : 'mat3(1.0)')
        .replace(/\bgl_ModelViewProjectionMatrix\b/g, eyeRelative ? '(projectionMatrix * mc_modelView)' : '(projectionMatrix * modelViewMatrix)')
        .replace(/\bgl_ModelViewMatrix\b/g, eyeRelative ? 'mc_modelView' : 'modelViewMatrix')
        .replace(/\bgl_ProjectionMatrix\b/g, 'projectionMatrix')
        .replace(/\bftransform\s*\(\s*\)/g, () => {
            flags.position = true;
            return eyeRelative
                ? `(projectionMatrix * mc_modelView * vec4(${worldPosition} - cameraPosition, 1.0))`
                : '(projectionMatrix * modelViewMatrix * vec4(position, 1.0))';
        });

    text = renameBuiltinCollisions(text);
    text = convertIntUniforms(text);
    text = fixMixedNumericTypes(text);
    const intNames = collectIntNames(text);
    text = fixIntLiteralOperands(text, intNames);
    text = convertBuiltinArguments(text, intNames);
    text = fixTextureSizeResult(text);
    text = convertUintToFloat(text);
    text = fixFloatLoops(text);
    text = hoistGlobalInitializers(text);

    const declarations = [];

    if (isVertex) {
        if (flags.position) declarations.push('in vec3 position;');
        if (flags.normal) declarations.push('in vec3 aNormal;');
        if (flags.color) declarations.push(`in vec4 ${colorAttribute};`);
        if (flags.uv) declarations.push('in vec2 uv;');
        if (flags.lightUV) declarations.push(`in vec2 ${lightAttribute};`);
        if (flags.entity) declarations.push(`in float ${entityAttribute};`);
        if (/\bposition\b|\baNormal\b|\bmodelViewMatrix\b|\bprojectionMatrix\b/.test(text)) {
            declarations.push(VERTEX_MATRIX_UNIFORMS);
        }
        // Vertex shaders that start from the world subtract the eye from it,
        // which needs the chunk offset that modelMatrix carries.
        if (eyeRelative && flags.position && !/uniform\s+mat4\s+modelMatrix\s*;/.test(text)) {
            declarations.push('uniform mat4 modelMatrix;');
        }
    } else {
        for (const index of Object.keys(flags.fragData)) {
            declarations.push(`layout(location = ${index}) out highp vec4 mc_FragData${index};`);
        }
    }

    if (/\bmc_modelView\b/.test(text) && !/uniform\s+mat4\s+mc_modelView\s*;/.test(text)) {
        declarations.push('uniform mat4 mc_modelView;');
    }
    if (isVertex && /\bcameraPosition\b/.test(text) && !/uniform\s+vec3\s+cameraPosition\s*;/.test(text)) {
        declarations.push('uniform vec3 cameraPosition;');
    }

    const prelude = [PRECISION].concat(declarations).filter(Boolean).join('\n');

    return {
        ok: true,
        source: `${prelude}\n${text}`,
        flags
    };
}
