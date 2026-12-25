import FileSystem from "../../fs/Filesystem.js";
import ShaderPack, { isShaderTextFile } from "./ShaderPack.js";
import ShaderPipeline from "./ShaderPipeline.js";
import Tessellator from "../Tessellator.js";

const STORAGE_PREFIX = 'shaderpacks/';
const META_FILE = 'pack.json';

function sanitizeId(value) {
    const cleaned = String(value || 'pack')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');
    return cleaned || 'pack';
}

function normalizePath(path) {
    return String(path || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

export default class ShaderPackManager {

    constructor(worldRenderer) {
        this.worldRenderer = worldRenderer;
        this.filesystem = new FileSystem('ShaderPackDB', 'shaderpacks');
        this.activeId = null;
        this.activePack = null;
        this.pipeline = null;
        this.status = '';
        this.packCache = new Map();
    }

    get minecraft() {
        return this.worldRenderer.minecraft;
    }

    getActiveId() {
        return this.activeId;
    }

    getActiveName() {
        return this.activePack ? this.activePack.name : null;
    }

    getActivePack() {
        return this.activePack;
    }

    getActivePipeline() {
        return this.pipeline;
    }

    getStatus() {
        return this.status;
    }

    // Installed packs, read from the stored files.
    async listPacks() {
        let files = [];
        try {
            files = await this.filesystem.listDir(STORAGE_PREFIX);
        } catch (error) {
            console.warn('[ShaderPacks] Could not list packs:', error);
            return [];
        }

        const ids = new Set();
        for (const file of files) {
            const relative = file.slice(STORAGE_PREFIX.length);
            const index = relative.indexOf('/');
            if (index > 0) {
                ids.add(relative.slice(0, index));
            }
        }

        const packs = [];
        for (const id of ids) {
            let meta = null;
            try {
                const raw = await this.filesystem.loadFile(`${STORAGE_PREFIX}${id}/${META_FILE}`);
                meta = raw ? JSON.parse(raw) : null;
            } catch (error) {
                meta = null;
            }

            packs.push({
                id,
                name: meta?.name || id,
                author: meta?.author || '',
                description: meta?.description || ''
            });
        }

        packs.sort((a, b) => a.name.localeCompare(b.name));
        return packs;
    }

    async readPack(id) {
        if (this.packCache.has(id)) {
            return this.packCache.get(id);
        }

        const prefix = `${STORAGE_PREFIX}${id}/`;
        const files = await this.filesystem.listDir(prefix);
        const map = new Map();

        for (const file of files) {
            const relative = file.slice(prefix.length);
            if (!relative || relative === META_FILE || !isShaderTextFile(relative)) {
                continue;
            }
            const text = await this.filesystem.loadFile(file);
            if (text !== null) {
                map.set(relative, text);
            }
        }

        let meta = {};
        try {
            const raw = await this.filesystem.loadFile(`${prefix}${META_FILE}`);
            meta = raw ? JSON.parse(raw) : {};
        } catch (error) {
            meta = {};
        }

        const pack = new ShaderPack(map, { name: meta.name || id, author: meta.author, description: meta.description });
        this.packCache.set(id, pack);
        return pack;
    }

    async installFromZip(file) {
        const pack = await ShaderPack.fromZip(file);
        return this._storePack(pack.files, {
            name: pack.name,
            author: pack.author,
            description: pack.description
        });
    }

    async installFromFolder(fileList, name) {
        const pack = await ShaderPack.fromFolder(fileList, name);
        return this._storePack(pack.files, {
            name: pack.name,
            author: pack.author,
            description: pack.description
        });
    }

    async _storePack(files, meta) {
        if (!files || files.size === 0) {
            throw new Error('The pack has no shader files.');
        }

        const id = `${sanitizeId(meta.name)}_${Date.now().toString(36)}`;

        for (const [path, text] of files) {
            const normalized = normalizePath(path);
            if (!normalized || !isShaderTextFile(normalized)) {
                continue;
            }
            await this.filesystem.saveFile(String(text), `${STORAGE_PREFIX}${id}/${normalized}`);
        }

        await this.filesystem.saveFile(JSON.stringify({
            id,
            name: meta.name || id,
            author: meta.author || '',
            description: meta.description || ''
        }), `${STORAGE_PREFIX}${id}/${META_FILE}`);

        this.packCache.delete(id);
        return id;
    }

    async deletePack(id) {
        const prefix = `${STORAGE_PREFIX}${id}/`;
        const files = await this.filesystem.listDir(prefix);

        for (const file of files) {
            await this.filesystem.deleteFile(file);
        }

        this.packCache.delete(id);

        if (this.activeId === id) {
            await this.activate(null);
        }
    }

    // Applies a pack, or turns shaders off when id is null. The setting is
    // saved either way, so the choice survives a reload.
    async activate(id) {
        const settings = this.minecraft?.settings;

        this._disposePipeline();
        this.activeId = id || null;
        this.activePack = null;
        this.status = '';

        if (settings) {
            settings.shaderPack = this.activeId;
            settings.save();
        }

        if (!this.activeId) {
            this._rebuildChunks();
            return true;
        }

        let pack;
        try {
            pack = await this.readPack(this.activeId);
        } catch (error) {
            this.status = `Could not read the pack: ${error.message || error}`;
            this._rebuildChunks();
            return false;
        }

        const pipeline = new ShaderPipeline(this.worldRenderer);
        let result;
        try {
            result = pipeline.build(pack, this.minecraft);
        } catch (error) {
            console.error('[ShaderPacks] Could not build the pack:', error);
            result = { ok: false, error: `Could not load the pack: ${error.message || error}` };
        }

        if (!result.ok) {
            this.status = result.error;
            pipeline.dispose();
            this._rebuildChunks();
            return false;
        }

        this.activePack = pack;
        this.pipeline = pipeline;
        this.status = `Loaded ${pack.name}`;

        // Chunk meshes are built with the pack's materials from now on, so the
        // existing ones have to be rebuilt.
        Tessellator.materialProvider = (tessellator) => pipeline.getChunkMaterial(tessellator);
        this._rebuildChunks();
        return true;
    }

    // Re-applies the pack saved in the settings. Called once the renderer is
    // ready, so a pack is active again after a reload.
    async restore() {
        const id = this.minecraft?.settings?.shaderPack;
        if (!id) {
            return;
        }
        await this.activate(id);
    }

    _rebuildChunks() {
        if (this.worldRenderer && typeof this.worldRenderer.rebuildAll === 'function') {
            this.worldRenderer.rebuildAll();
        }
    }

    _disposePipeline() {
        Tessellator.materialProvider = null;

        if (this.pipeline) {
            this.pipeline.dispose();
            this.pipeline = null;
        }
    }
}
