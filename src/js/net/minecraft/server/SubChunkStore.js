import { Buffer } from '../../../../../libraries/buffer.js';
import { deflate, inflate } from '../lib/pako.js';
import * as worldGen from './WorldGen.js';

export const SECTION_BLOCK_COUNT = 4096;              
export const SECTION_DATA_BYTES = SECTION_BLOCK_COUNT * 2; 
export const MAX_SECTION_INDEX = 15;                  

export function sectionIndex(lx, ly, lz) {
    return (ly << 8) | (lz << 4) | lx;
}

export function chunkCoords(x) {
    return x >> 4; 
}

class SubChunkStore {
    constructor(worldType = null) {
        this.worldType = worldType;
        this.sections = new Map();
        this.changes = new Map();
        this.dirty = new Set();
        this.compressed = new Map();
    }

    clear() {
        this.sections.clear();
        this.changes.clear();
        this.dirty.clear();
        this.compressed.clear();
    }

    get size() {
        const keys = new Set(this.sections.keys());
        for (const key of this.compressed.keys()) keys.add(key);
        for (const key of this.changes.keys()) keys.add(key);
        return keys.size;
    }

    has(cx, cz, sy) {
        const key = `${cx},${cz},${sy}`;
        return this.sections.has(key) || this.compressed.has(key) || this.changes.has(key);
    }

    hasChunk(cx, cz) {
        for (let sy = 0; sy <= MAX_SECTION_INDEX; sy++) {
            if (this.has(cx, cz, sy)) return true;
        }
        return false;
    }

    getOrCreate(cx, cz, sy) {
        const key = `${cx},${cz},${sy}`;
        const existing = this.sections.get(key);
        if (existing) return existing;
        return this.materializeSection(cx, cz, sy);
    }

    get(cx, cz, sy) {
        const key = `${cx},${cz},${sy}`;
        const existing = this.sections.get(key);
        if (existing) return existing;
        if (this.changes.has(key) || this.compressed.has(key)) return this.materializeSection(cx, cz, sy);
        return undefined;
    }

    materializeSection(cx, cz, sy) {
        const key = `${cx},${cz},${sy}`;
        let data = this.sections.get(key);
        if (!data) {
            const packed = this.compressed.get(key);
            if (packed !== undefined) {
                const raw = SubChunkStore.decompressSection(packed);
                if (raw) {
                    data = raw;
                    this.sections.set(key, data);
                }
            }
        }
        if (!data) {
            data = this.generateSection(cx, cz, sy);
            this.sections.set(key, data);
            this.dirty.add(key);
            this.compressed.delete(key);
        }

        const edits = this.changes.get(key);
        if (edits) {
            for (const [index, state] of edits) {
                data.writeUInt16LE(state & 0xFFFF, index * 2);
            }
            this.changes.delete(key);
            this.dirty.add(key);
            this.compressed.delete(key);
        }

        return data;
    }

    generateSection(cx, cz, sy) {
        const out = Buffer.alloc(SECTION_DATA_BYTES);
        const baseY = sy * 16;
        const column = worldGen.getGeneratedColumn(cx, cz, this.worldType || undefined);

        for (let ly = 0; ly < 16; ly++) {
            const worldY = baseY + ly;
            if (worldY > 255) {
                for (let lz = 0; lz < 16; lz++) {
                    for (let lx = 0; lx < 16; lx++) out.writeUInt16LE(0, sectionIndex(lx, ly, lz) * 2);
                }
                continue;
            }
            for (let lz = 0; lz < 16; lz++) {
                for (let lx = 0; lx < 16; lx++) {
                    const id = column ? column[sectionIndex(lx, worldY, lz)] : worldGen.getFlatBlockId(worldY);
                    out.writeUInt16LE(id << 4, sectionIndex(lx, ly, lz) * 2);
                }
            }
        }
        return out;
    }

    readBlockState(x, y, z) {
        if (y < 0 || y > 255) return null;
        const key = `${chunkCoords(x)},${chunkCoords(z)},${y >> 4}`;
        const index = sectionIndex(x & 15, y & 15, z & 15);
        const edits = this.changes.get(key);
        if (edits) {
            const state = edits.get(index);
            if (state !== undefined) return state;
        }
        let data = this.sections.get(key);
        if (!data) {
            if (!this.compressed.has(key)) return null;
            data = this.materializeSection(chunkCoords(x), chunkCoords(z), y >> 4);
        }
        return data.readUInt16LE(index * 2);
    }

    writeBlockState(x, y, z, blockState) {
        if (y < 0 || y > 255) return false;
        const cx = chunkCoords(x);
        const cz = chunkCoords(z);
        const sy = y >> 4;
        const key = `${cx},${cz},${sy}`;
        const index = sectionIndex(x & 15, y & 15, z & 15);
        const state = blockState & 0xFFFF;

        const data = this.sections.get(key);
        if (data) {
            data.writeUInt16LE(state, index * 2);
            this.dirty.add(key);
            this.compressed.delete(key);
            return true;
        }

        let edits = this.changes.get(key);
        if (!edits) {
            edits = new Map();
            this.changes.set(key, edits);
        }
        edits.set(index, state);
        this.compressed.delete(key);
        return true;
    }

    *storedSections() {
        for (const [key, data] of this.sections.entries()) {
            const [cx, cz, sy] = key.split(',').map(Number);
            yield { cx, cz, sy, data };
        }
    }

    forEachModifiedBlock(callback) {
        for (const [key, data] of this.sections.entries()) {
            const [cx, cz, sy] = key.split(',').map(Number);
            for (let ly = 0; ly < 16; ly++) {
                const y = sy * 16 + ly;
                for (let lz = 0; lz < 16; lz++) {
                    for (let lx = 0; lx < 16; lx++) {
                        const idx = sectionIndex(lx, ly, lz);
                        const state = data.readUInt16LE(idx * 2);
                        if ((state >> 4) !== 0) {
                            callback(cx * 16 + lx, y, cz * 16 + lz, state);
                        }
                    }
                }
            }
        }
        for (const [key, edits] of this.changes.entries()) {
            const [cx, cz, sy] = key.split(',').map(Number);
            for (const [idx, state] of edits) {
                if ((state >> 4) !== 0) {
                    callback(
                        cx * 16 + (idx & 15),
                        sy * 16 + ((idx >> 8) & 15),
                        cz * 16 + ((idx >> 4) & 15),
                        state
                    );
                }
            }
        }
    }

    getChunkSections(cx, cz) {
        const result = [];
        for (let sy = 0; sy <= MAX_SECTION_INDEX; sy++) {
            const data = this.get(cx, cz, sy);
            if (data) result.push({ sy, data });
        }
        return result;
    }

    serializeSections() {
        for (const key of Array.from(this.changes.keys())) {
            const [cx, cz, sy] = key.split(',').map(Number);
            this.materializeSection(cx, cz, sy);
        }

        const keys = new Set(this.compressed.keys());
        for (const key of this.sections.keys()) keys.add(key);

        const out = [];
        for (const key of keys) {
            let compressed = this.compressed.get(key);
            if (compressed === undefined || this.dirty.has(key)) {
                const data = this.sections.get(key);
                if (!data) continue;
                compressed = deflate(data);
                this.compressed.set(key, compressed);
            }
            const [cx, cz, sy] = key.split(',').map(Number);
            out.push({ cx, cz, sy, data: compressed });
        }
        return out;
    }

    markSaved() {
        this.dirty.clear();
        this.trimCache();
    }

    trimCache(maxRawSections = 1536) {
        if (this.sections.size <= maxRawSections) return;

        for (const key of Array.from(this.sections.keys())) {
            if (this.sections.size <= maxRawSections) break;
            if (this.dirty.has(key)) continue;
            if (this.changes.has(key)) continue;
            if (!this.compressed.has(key)) continue;
            this.sections.delete(key);
        }
    }

    static decompressSection(compressed, expectedBytes = SECTION_DATA_BYTES) {
        let raw;
        try {
            raw = inflate(compressed);
        } catch (e) {
            return null;
        }
        if (!raw || raw.length !== expectedBytes) return null;
        return Buffer.from(raw);
    }

    loadSection(cx, cz, sy, compressed) {
        const data = SubChunkStore.decompressSection(compressed);
        if (!data) return false;
        const key = `${cx},${cz},${sy}`;
        this.changes.delete(key);
        this.sections.set(key, data);
        this.compressed.set(key, compressed);
        this.dirty.delete(key);
        return true;
    }
}

export { SubChunkStore };
export default SubChunkStore;
