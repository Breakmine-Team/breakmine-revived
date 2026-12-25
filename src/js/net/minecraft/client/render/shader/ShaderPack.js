import GlslPreprocessor, { normalizeShaderPath } from './GlslPreprocessor.js';
import { translateShader, getFallbackVertexSource } from './GlslCompat.js';
import { loadJSZip } from '../../JSZipLoader.js';

// Only text files are stored. A shaderpack's programs, includes and property
// files are all text; textures inside the ZIP are not used by this pipeline.
export const SHADER_TEXT_EXTENSIONS = [
    '.vsh', '.fsh', '.glsl', '.gsh', '.csh', '.h', '.inc',
    '.properties', '.lang', '.txt', '.json', '.cfg', '.yaml', '.yml'
];

const PROGRAM_EXTENSIONS = ['.vsh', '.fsh', '.glsl'];

export function isShaderTextFile(path) {
    const lower = String(path || '').toLowerCase();
    return SHADER_TEXT_EXTENSIONS.some(extension => lower.endsWith(extension));
}

function dirname(path) {
    const index = path.lastIndexOf('/');
    return index === -1 ? '' : path.slice(0, index);
}

function joinPath(base, relative) {
    if (!base) {
        return relative;
    }
    return relative ? `${base}/${relative}` : base;
}

function worldDirectory(dimension) {
    const value = Number(dimension);
    if (value === -1) return 'world-1';
    if (value === 1) return 'world1';
    return 'world0';
}

export default class ShaderPack {

    constructor(files, metadata = {}) {
        this.files = new Map();
        const entries = files instanceof Map ? files.entries() : Object.entries(files || {});
        for (const [path, content] of entries) {
            if (content === undefined || content === null) {
                continue;
            }
            let normalized = normalizeShaderPath(path);
            if (normalized.startsWith('./')) {
                normalized = normalized.slice(2);
            }
            if (!normalized || normalized.endsWith('/')) {
                continue;
            }
            this.files.set(normalized, content);
        }

        this.metadata = metadata;
        this.root = this._findRoot();
        this.blockIds = this._parseBlockIds();
        this.errors = [];
    }

    // block.properties maps a numeric id to block names. The terrain shader
    // reads that id from mc_Entity.x to pick special handling (lava, ores,
    // reflective blocks).
    _parseBlockIds() {
        const map = new Map();
        const raw = this.files.get(joinPath(this.root, 'block.properties'));
        if (!raw) {
            return map;
        }

        for (const line of String(raw).split(/\r?\n/)) {
            const match = /^\s*block\.(\d+)\s*=\s*(.+)$/.exec(line);
            if (!match) {
                continue;
            }

            const id = Number(match[1]);
            for (const name of match[2].trim().split(/\s+/)) {
                if (name && !map.has(name)) {
                    map.set(name, id);
                }
            }
        }

        return map;
    }

    getBlockId(name) {
        return this.blockIds.get(String(name || '')) || 0;
    }

    static async fromZip(file) {
        const JSZip = await loadJSZip();
        const zip = await JSZip.loadAsync(file);
        const files = new Map();

        for (const [path, entry] of Object.entries(zip.files)) {
            if (entry.dir) {
                continue;
            }
            const normalized = normalizeShaderPath(path);
            if (!isShaderTextFile(normalized)) {
                continue;
            }
            files.set(normalized, await entry.async('string'));
        }

        const name = String(file.name || 'Shaderpack').replace(/\.zip$/i, '');
        const pack = new ShaderPack(files, { name });
        pack.validateStructure();
        return pack;
    }

    static async fromFolder(fileList, name = 'Shaderpack') {
        const files = new Map();

        for (const file of fileList) {
            const path = normalizeShaderPath(file.webkitRelativePath || file.name || '');
            if (!path || !isShaderTextFile(path)) {
                continue;
            }
            files.set(path, await file.text());
        }

        const pack = new ShaderPack(files, { name });
        pack.validateStructure();
        return pack;
    }

    // The pack root is the folder that holds shaders.properties or shader.h.
    // Packs are shipped with or without an extra "shaders/" wrapper.
    _findRoot() {
        const candidates = [];

        for (const path of this.files.keys()) {
            if (/(^|\/)shaders\.properties$/i.test(path) || /(^|\/)shader\.h$/i.test(path)) {
                candidates.push(dirname(path));
            }
        }

        if (candidates.length > 0) {
            candidates.sort((a, b) => a.length - b.length);
            return candidates[0];
        }

        for (const path of this.files.keys()) {
            if (/(^|\/)program\/[^/]+\.(vsh|fsh)$/i.test(path)) {
                return dirname(dirname(path));
            }
        }

        return '';
    }

    validateStructure() {
        this.errors = [];

        if (this.files.size === 0) {
            this.errors.push('The pack has no shader files.');
        }

        const hasProgram = this.listPrograms().length > 0;
        if (!hasProgram) {
            this.errors.push('No .vsh/.fsh pairs were found in the pack.');
        }

        return this.errors;
    }

    get name() {
        return this.metadata.name || 'Shaderpack';
    }

    get author() {
        return this.metadata.author || '';
    }

    get description() {
        return this.metadata.description || '';
    }

    path(relative) {
        return joinPath(this.root, relative);
    }

    read(relative) {
        return this.files.get(this.path(relative));
    }

    readRaw(path) {
        return this.files.get(path);
    }

    // All program names that have a fragment source, with or without a vertex
    // source, at the pack root or in a world folder.
    listPrograms() {
        const programs = new Set();
        const prefix = this.root ? `${this.root}/` : '';

        for (const path of this.files.keys()) {
            if (!path.startsWith(prefix)) {
                continue;
            }

            let relative = path.slice(prefix.length);
            relative = relative.replace(/^(world0|world-1|world1)\//i, '');

            const match = /^([^/]+)\.fsh$/i.exec(relative);
            if (match) {
                programs.add(match[1]);
            }
        }

        return Array.from(programs).sort();
    }

    findProgramPaths(name, dimension = 0) {
        const directories = [worldDirectory(dimension), ''];

        for (const directory of directories) {
            const base = joinPath(this.root, directory);
            const vertexPath = joinPath(base, `${name}.vsh`);
            const fragmentPath = joinPath(base, `${name}.fsh`);

            if (this.files.has(fragmentPath)) {
                return {
                    vertexPath: this.files.has(vertexPath) ? vertexPath : null,
                    fragmentPath
                };
            }
        }

        return null;
    }

    getRawProgram(name, dimension = 0) {
        const paths = this.findProgramPaths(name, dimension);
        if (!paths) {
            return null;
        }

        return {
            vertex: paths.vertexPath ? this.files.get(paths.vertexPath) : null,
            fragment: this.files.get(paths.fragmentPath),
            vertexPath: paths.vertexPath,
            fragmentPath: paths.fragmentPath
        };
    }

    _createPreprocessor() {
        return new GlslPreprocessor(
            (path) => this.files.get(path),
            {
                MC_VERSION: '12104',
                MC_RENDER_QUALITY: '1.0',
                IS_IRIS: '1',
                IS_OPTIFINE: '0'
            },
            this.root ? `${this.root}/` : ''
        );
    }

    // Resolves includes and conditionals for one program. Returns the source as
    // the pack wrote it (GLSL 1.20 style), not yet translated.
    resolveProgram(name, dimension = 0) {
        const raw = this.getRawProgram(name, dimension);
        if (!raw) {
            return null;
        }

        const preprocessor = this._createPreprocessor();
        const result = {
            vertex: raw.vertex !== null ? preprocessor.process(raw.vertex, raw.vertexPath) : null,
            fragment: preprocessor.process(raw.fragment, raw.fragmentPath),
            vertexPath: raw.vertexPath,
            fragmentPath: raw.fragmentPath,
            errors: preprocessor.errors.slice()
        };
        this.errors = result.errors.slice();
        return result;
    }

    // Resolved and translated to GLSL ES 3.00, ready for a WebGL2 material.
    getProgram(name, dimension = 0, options = {}) {
        const resolved = this.resolveProgram(name, dimension);
        if (!resolved) {
            return {
                ok: false,
                error: `This pack has no "${name}" program for this dimension.`
            };
        }

        if (resolved.errors.length > 0) {
            return {
                ok: false,
                error: resolved.errors[0]
            };
        }

        const vertexSource = resolved.vertex !== null ? resolved.vertex : getFallbackVertexSource();
        const vertex = translateShader(vertexSource, 'vertex', options);
        if (!vertex.ok) {
            return { ok: false, error: `Vertex shader: ${vertex.error}` };
        }

        const fragment = translateShader(resolved.fragment, 'fragment', options);
        if (!fragment.ok) {
            return { ok: false, error: `Fragment shader: ${fragment.error}` };
        }

        return {
            ok: true,
            vertex: vertex.source,
            fragment: fragment.source,
            programs: this.listPrograms()
        };
    }
}
