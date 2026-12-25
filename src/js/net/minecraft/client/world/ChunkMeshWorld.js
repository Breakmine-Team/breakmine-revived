import EnumSkyBlock from "../../util/EnumSkyBlock.js";

// Chunk meshing asks the world for the same nearby cells many times: face
// culling, ambient occlusion and light all read the cells around every block.
// This wrapper keeps the cells around one section in flat arrays, so those
// reads become array lookups instead of chunk map lookups, off-grid field
// checks and dynamic light maths on every call. Any cell outside the cached
// area, and any other method, still goes to the real world.
const PAD = 2;
const SIZE = 16 + PAD * 2;
const VOLUME = SIZE * SIZE * SIZE;

let ids = null;
let datas = null;
let blockLights = null;
let skyLights = null;
let missing = null;

function ensureBuffers() {
    if (ids === null) {
        ids = new Uint16Array(VOLUME);
        datas = new Uint8Array(VOLUME);
        blockLights = new Uint8Array(VOLUME);
        skyLights = new Uint8Array(VOLUME);
        missing = new Uint8Array(VOLUME);
    }
}

function cellIndex(x, y, z, originX, originY, originZ) {
    const lx = Math.floor(x) - originX;
    const ly = Math.floor(y) - originY;
    const lz = Math.floor(z) - originZ;
    if (lx < -PAD || lx >= 16 + PAD || ly < -PAD || ly >= 16 + PAD || lz < -PAD || lz >= 16 + PAD) {
        return -1;
    }
    return ((ly + PAD) * SIZE + (lz + PAD)) * SIZE + (lx + PAD);
}

export default function createChunkMeshWorld(section, realWorld) {
    if (!realWorld || typeof realWorld.getBlockAt !== "function") {
        return realWorld;
    }

    // An active off-grid field can answer any cell, so its values must be part
    // of the cache. Fall back to the real world while one holds cells.
    if (realWorld.offGridField !== null && realWorld.offGridField !== undefined
        || (realWorld.extraOffGridFields && realWorld.extraOffGridFields.length > 0)) {
        if (typeof realWorld.getOffGridFields === "function") {
            for (const field of realWorld.getOffGridFields()) {
                if (field && field.cells && field.cells.size > 0
                    && !(typeof field.isPosed === "function" && field.isPosed())) {
                    return realWorld;
                }
            }
        }
    }

    ensureBuffers();

    const originX = section.x * 16;
    const originY = section.y * 16;
    const originZ = section.z * 16;
    const maxY = section.chunk && section.chunk.sections
        ? section.chunk.sections.length * 16
        : 256;

    const chunks = new Map();
    const getChunkEntry = (cx, cz) => {
        const key = cx + (cz << 16);
        let entry = chunks.get(key);
        if (entry === undefined) {
            const exists = typeof realWorld.chunkExists === "function"
                ? realWorld.chunkExists(cx, cz)
                : true;
            entry = {
                exists: exists,
                chunk: exists && typeof realWorld.getChunkAt === "function"
                    ? realWorld.getChunkAt(cx, cz)
                    : null
            };
            chunks.set(key, entry);
        }
        return entry;
    };

    for (let ly = -PAD; ly < 16 + PAD; ly++) {
        const wy = originY + ly;
        const outOfWorld = wy < 0 || wy >= maxY;
        const layerBase = (ly + PAD) * SIZE * SIZE;
        for (let lz = -PAD; lz < 16 + PAD; lz++) {
            const wz = originZ + lz;
            const cz = wz >> 4;
            const rowBase = layerBase + (lz + PAD) * SIZE;
            for (let lx = -PAD; lx < 16 + PAD; lx++) {
                const i = rowBase + (lx + PAD);
                if (outOfWorld) {
                    ids[i] = 0;
                    datas[i] = 0;
                    blockLights[i] = 0;
                    skyLights[i] = 15;
                    missing[i] = 1;
                    continue;
                }

                const wx = originX + lx;
                const cx = wx >> 4;
                const entry = getChunkEntry(cx, cz);
                const chunk = entry.chunk;
                const chunkSection = entry.exists && chunk && typeof chunk.getSection === "function"
                    ? chunk.getSection(wy >> 4)
                    : null;

                if (!chunkSection) {
                    ids[i] = 0;
                    datas[i] = 0;
                    blockLights[i] = 0;
                    skyLights[i] = 15;
                    missing[i] = 1;
                    continue;
                }

                const bx = wx & 15;
                const by = wy & 15;
                const bz = wz & 15;

                missing[i] = 0;
                ids[i] = chunkSection.getBlockAt(bx, by, bz);
                datas[i] = typeof chunkSection.getBlockDataAt === "function"
                    ? chunkSection.getBlockDataAt(bx, by, bz)
                    : 0;
                blockLights[i] = typeof chunkSection.getLightAt === "function"
                    ? chunkSection.getLightAt(EnumSkyBlock.BLOCK, bx, by, bz)
                    : 0;
                skyLights[i] = typeof chunkSection.getLightAt === "function"
                    ? chunkSection.getLightAt(EnumSkyBlock.SKY, bx, by, bz)
                    : 15;
            }
        }
    }

    const meshWorld = Object.create(realWorld);

    meshWorld.getBlockAt = function (x, y, z) {
        const i = cellIndex(x, y, z, originX, originY, originZ);
        if (i < 0) return realWorld.getBlockAt(x, y, z);
        return missing[i] ? 0 : ids[i];
    };

    meshWorld.getBlockDataAt = function (x, y, z) {
        const i = cellIndex(x, y, z, originX, originY, originZ);
        if (i < 0) return realWorld.getBlockDataAt(x, y, z);
        return missing[i] ? 0 : datas[i];
    };

    meshWorld.getSavedLightValue = function (sourceType, x, y, z) {
        const i = cellIndex(x, y, z, originX, originY, originZ);
        if (i < 0) return realWorld.getSavedLightValue(sourceType, x, y, z);
        if (missing[i]) return 15;
        return sourceType === EnumSkyBlock.SKY ? skyLights[i] : blockLights[i];
    };

    meshWorld.blockExists = function (x, y, z) {
        const iy = Math.floor(y);
        if (iy < 0 || iy >= maxY) return false;

        const ix = Math.floor(x);
        const iz = Math.floor(z);
        const lx = ix - originX;
        const lz = iz - originZ;
        if (lx < -PAD || lx >= 16 + PAD || lz < -PAD || lz >= 16 + PAD) {
            return realWorld.blockExists(x, y, z);
        }

        const cx = ix >> 4;
        const cz = iz >> 4;
        const entry = chunks.get(cx + (cz << 16));
        if (entry !== undefined) return entry.exists;
        return typeof realWorld.chunkExists === "function" ? realWorld.chunkExists(cx, cz) : true;
    };

    meshWorld.getTotalLightAt = function (x, y, z) {
        const i = cellIndex(x, y, z, originX, originY, originZ);
        if (i < 0) return realWorld.getTotalLightAt(x, y, z);
        if (missing[i]) return 15;

        let sky = skyLights[i] - (realWorld.skylightSubtracted || 0);
        let baseLight = blockLights[i] > sky ? blockLights[i] : sky;

        const minecraft = realWorld.minecraft;
        if (minecraft && minecraft.settings && minecraft.settings.dynamicLights && minecraft.player) {
            const player = minecraft.player;
            const dx = x - Math.floor(player.x);
            const dy = y - Math.floor(player.y);
            const dz = z - Math.floor(player.z);
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (distance < 8) {
                const stack = player.inventory.getItemInSelectedSlot();
                const itemLight = typeof realWorld.getItemLightValue === "function"
                    ? realWorld.getItemLightValue(stack.getType())
                    : 0;
                if (itemLight > 0) {
                    const falloff = Math.max(0, 1 - (distance / 8));
                    const dynamicLight = Math.floor(itemLight * falloff);
                    if (dynamicLight > baseLight) baseLight = dynamicLight;
                }
            }
        }

        return baseLight;
    };

    return meshWorld;
}
