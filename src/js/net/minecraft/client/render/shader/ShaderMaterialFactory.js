import * as THREE from "../../../../../../../libraries/three.module.js";

// Builds a three material from one of a pack's programs. The pack's attributes
// are mapped onto the ones the chunk meshes carry: aTint (block tint and
// ambient occlusion), aLight (block and sky light), aBlockId (mc_Entity) and
// the tile wrap data used by the atlas.

// One declaration can name several uniforms: "uniform float fogEnd, fogStart;".
const UNIFORM_PATTERN = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?([A-Za-z_]\w*)\s+([^;]+);/g;

const SAMPLER_TYPES = new Set(['sampler2D', 'sampler3D', 'samplerCube', 'sampler2DShadow', 'sampler2DArray']);

// three fills these in for every draw. A uniform with the same name here would
// replace the real camera matrices with identity values.
const BUILTIN_UNIFORMS = new Set([
    'modelViewMatrix',
    'projectionMatrix',
    'modelMatrix',
    'viewMatrix',
    'normalMatrix',
    'cameraPosition',
    'isOrthographic'
]);

const TILE_WRAP_VERTEX = [
    'precision highp float;',
    'precision highp int;',
    'in vec4 aTileRect;',
    'in float aWrap;',
    'out vec4 vTileRect;',
    'out float vWrap;',
    ''
].join('\n');

const TILE_WRAP_FRAGMENT = [
    'precision highp float;',
    'precision highp int;',
    'in vec4 vTileRect;',
    'in float vWrap;',
    'vec2 mcWrapUV(vec2 uv) {',
    '   if (mod(vWrap, 2.0) > 0.5 && vTileRect.z > 0.0) {',
    '      uv.x = vTileRect.x + fract((uv.x - vTileRect.x) / vTileRect.z) * vTileRect.z;',
    '      uv.x = min(uv.x, vTileRect.x + vTileRect.z * (31.0 / 32.0));',
    '   }',
    '   if (vWrap > 1.5 && vTileRect.w > 0.0) {',
    '      uv.y = vTileRect.y + fract((uv.y - vTileRect.y) / vTileRect.w) * vTileRect.w;',
    '      uv.y = min(uv.y, vTileRect.y + vTileRect.w * (31.0 / 32.0));',
    '   }',
    '   return uv;',
    '}',
    ''
].join('\n');

function defaultUniformValue(type, count, blackTexture) {
    const make = () => {
        switch (type) {
            case 'float':
            case 'int':
            case 'uint':
                return 0;
            case 'bool':
                return false;
            case 'vec2':
                return new THREE.Vector2();
            case 'vec3':
                return new THREE.Vector3();
            case 'vec4':
                return new THREE.Vector4();
            case 'ivec2':
            case 'uvec2':
                return [0, 0];
            case 'ivec3':
            case 'uvec3':
                return [0, 0, 0];
            case 'ivec4':
            case 'uvec4':
                return [0, 0, 0, 0];
            case 'mat2':
                return [1, 0, 0, 1];
            case 'mat3':
                return new THREE.Matrix3();
            case 'mat4':
                return new THREE.Matrix4();
            default:
                return SAMPLER_TYPES.has(type) ? blackTexture : 0;
        }
    };

    if (count > 0) {
        const values = [];
        for (let i = 0; i < count; i++) {
            values.push(make());
        }
        return values;
    }

    return make();
}

function createUniforms(vertexSource, fragmentSource, blackTexture) {
    const uniforms = {};
    const sources = `${vertexSource}\n${fragmentSource}`.replace(/\/\/[^\n]*/g, '');
    let match;

    UNIFORM_PATTERN.lastIndex = 0;
    while ((match = UNIFORM_PATTERN.exec(sources)) !== null) {
        const type = match[1];

        for (const declarator of match[2].split(',')) {
            const parsed = /^\s*([A-Za-z_]\w*)\s*(?:\[\s*(\d+)\s*\])?\s*$/.exec(declarator);
            if (!parsed) {
                continue;
            }

            const name = parsed[1];
            const count = parsed[2] ? Number(parsed[2]) : 0;
            if (name in uniforms || BUILTIN_UNIFORMS.has(name)) {
                continue;
            }
            uniforms[name] = { value: defaultUniformValue(type, count, blackTexture) };
        }
    }

    return uniforms;
}

function injectTileWrapVertex(source) {
    let result = TILE_WRAP_VERTEX + source;
    const mainIndex = result.indexOf('void main');
    if (mainIndex !== -1) {
        const brace = result.indexOf('{', mainIndex);
        if (brace !== -1) {
            result = `${result.slice(0, brace + 1)}\n   vTileRect = aTileRect;\n   vWrap = aWrap;${result.slice(brace + 1)}`;
        }
    }
    return result;
}

function injectTileWrapFragment(source) {
    let result = TILE_WRAP_FRAGMENT + source;
    result = result.replace(
        /texture\s*\(\s*gtexture\s*,\s*([^,()]+?)\s*\)/g,
        'texture(gtexture, mcWrapUV($1))'
    );
    return result;
}

function injectAlphaTest(source) {
    return source.replace(
        /(vec4\s+albedo\s*=\s*texture\s*\(\s*gtexture[^;]*;)/,
        '$1\n   if (albedo.a < 0.5) discard;'
    );
}

// A deferred pack divides its gbuffer color by a constant and divides it back
// in the composite chain, which this renderer does not run. The value is put
// back here, and the display gamma those passes apply is applied as well, so
// the world is not stored almost black.
function injectDecompression(source, factor) {
    if (!(factor > 1)) {
        return source;
    }

    const scale = Number.isInteger(factor) ? `${factor}.0` : String(factor);

    return source.replace(
        /compressSceneColor\s*\(\s*([A-Za-z_][\w.\[\]]*)\s*\)\s*;/g,
        (_all, target) => `${target} = pow(clamp(${target} * ${scale}, 0.0, 1.0), vec3(1.0 / 2.2));`
    );
}

export function createProgramMaterial(pack, programName, dimension, options = {}) {
    const program = pack.getProgram(programName, dimension, {
        multipleTargets: options.multipleTargets === true,
        colorAttribute: 'aTint',
        lightAttribute: 'aLight',
        entityAttribute: 'aBlockId',
        // A screen filling program builds its own clip position, so it must
        // keep the vertex position as it is.
        eyeRelative: options.eyeRelative !== false
    });

    if (!program.ok) {
        return { ok: false, error: program.error };
    }

    let vertexShader = program.vertex;
    let fragmentShader = program.fragment;

    if (options.tileWrap !== false) {
        vertexShader = injectTileWrapVertex(vertexShader);
        fragmentShader = injectTileWrapFragment(fragmentShader);
    }

    if (options.alphaTest) {
        fragmentShader = injectAlphaTest(fragmentShader);
    }

    if (options.decompress) {
        fragmentShader = injectDecompression(fragmentShader, options.decompress);
    }

    const blackTexture = options.blackTexture || null;
    const uniforms = createUniforms(vertexShader, fragmentShader, blackTexture);

    const material = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms,
        vertexShader,
        fragmentShader,
        side: options.side !== undefined ? options.side : THREE.FrontSide,
        transparent: options.transparent === true,
        depthTest: options.depthTest !== false,
        depthWrite: options.depthWrite !== false
    });

    return { ok: true, material, uniforms };
}
