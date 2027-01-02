import { Buffer } from '../../../../../libraries/buffer.js';
import { readLongBE, writeLongBE } from './binary.js';
import fs from '../client/fs/ServerFs.js';
import path from '../util/path.js';
import Logger from './logger.js';
import * as worldGen from './WorldGen.js';
import { SubChunkStore, SECTION_DATA_BYTES } from './SubChunkStore.js';
import { loadRagdolls, saveRagdolls } from './ragdolls.js';
import { loadMutts, saveMutts } from './mutts.js';
import { loadContraptions, saveContraptions } from './contraptions.js';
import { loadPaintTints, savePaintTints, clearPaintTint, hasPaintTints } from './paintTints.js';
import { loadRopes, saveRopes } from './ropes.js';
import { loadCarts, saveCarts } from './carts.js';

const log = Logger;

const MODULE_DIR = path.moduleDir();

const ENV = (typeof process !== 'undefined' && process.env) || {};
const APP_ROOT = path.join(MODULE_DIR, '..', '..', '..', '..', '..');

const SAVE_DIR = ENV.SAVE_DIR || ENV.DATA_DIR || '';
const PROJECT_ROOT = SAVE_DIR
    ? (path.isAbsolute(SAVE_DIR) ? path.normalize(SAVE_DIR) : path.join(APP_ROOT, SAVE_DIR))
    : APP_ROOT;
const WORLDS_DIR = path.join(PROJECT_ROOT, 'worlds');
const DEFAULT_WORLD_DIR = PROJECT_ROOT;
const DEFAULT_WORLD_FILE = path.join(PROJECT_ROOT, 'world_data.bin');
const CURRENT_WORLD_FILE = path.join(PROJECT_ROOT, 'current_world.txt');

const WORLD_MAGIC = 'BMW3';
const WORLD_VERSION = 3;

const subChunks = new SubChunkStore();
const blockInventories = new Map();
let currentWorldName = 'main';
let worldTime = 0; 
let saveDisabled = false;

function setSaveDisabled(disabled) {
    saveDisabled = disabled === true;
}

const NETHER_DIMENSION = 1;
const netherChunks = new SubChunkStore('hellish');
let netherTime = 6000;

const BOB_DIMENSION = 2;
const bobChunks = new SubChunkStore('bob');
let bobTime = 6000;

const ISLANDS_DIMENSION = 3;
const islandsChunks = new SubChunkStore('islands');
let islandsTime = worldTime;

let activeDimension = 0;

function setActiveDimension(dimension = 0) {
    activeDimension = dimension === NETHER_DIMENSION || dimension === BOB_DIMENSION || dimension === ISLANDS_DIMENSION
        ? dimension
        : 0;
}

function getActiveDimension() {
    return activeDimension;
}

function getDimensionType(dimension = 0) {
    if (dimension === NETHER_DIMENSION) return 'hellish';
    if (dimension === BOB_DIMENSION) return 'bob';
    if (dimension === ISLANDS_DIMENSION) return 'islands';
    return worldGen.getWorldType();
}

function getDimensionStore(dimension = 0) {
    if (dimension === NETHER_DIMENSION) return netherChunks;
    if (dimension === BOB_DIMENSION) return bobChunks;
    if (dimension === ISLANDS_DIMENSION) return islandsChunks;
    return subChunks;
}

const worldLoadHooks = [];
const worldSaveHooks = [];

function registerWorldLifecycle(hooks) {
    if (hooks && typeof hooks.onLoad === 'function') {
        worldLoadHooks.push(hooks.onLoad);
    }
    if (hooks && typeof hooks.onSave === 'function') {
        worldSaveHooks.push(hooks.onSave);
    }
}

function runWorldLoadHooks(worldName, worldDir) {
    for (const hook of worldLoadHooks) {
        try {
            hook(worldName, worldDir);
        } catch (e) {
            log.error('World', `World load hook failed: ${e.message}`);
        }
    }
}

function runWorldSaveHooks(worldName, worldDir) {
    for (const hook of worldSaveHooks) {
        try {
            hook(worldName, worldDir);
        } catch (e) {
            log.error('World', `World save hook failed: ${e.message}`);
        }
    }
}

if (!fs.existsSync(WORLDS_DIR)) {
    fs.mkdirSync(WORLDS_DIR, { recursive: true });
}

function getWorldDir(worldName) {
    if (worldName === 'main') {
        return DEFAULT_WORLD_DIR;
    }
    const sanitized = worldName.toLowerCase().replace(/[^a-z0-9_]/g, '');
    return path.join(WORLDS_DIR, sanitized);
}

function getWorldFile(worldName) {
    return path.join(getWorldDir(worldName), 'world_data.bin');
}

function migrateOldWorld(worldName) {
    const worldFile = getWorldFile(worldName);
    if (fs.existsSync(worldFile)) return false;

    let oldBin = worldName === 'main'
        ? path.join(PROJECT_ROOT, 'world.bin')
        : path.join(WORLDS_DIR, `${worldName}.bin`);
    if (worldName !== 'main' && !fs.existsSync(oldBin)) {
        const legacyData = path.join(WORLDS_DIR, `${worldName}_data.bin`);
        if (fs.existsSync(legacyData)) {
            oldBin = legacyData;
        }
    }

    if (fs.existsSync(oldBin)) {
        const worldDir = getWorldDir(worldName);
        if (!fs.existsSync(worldDir)) {
            fs.mkdirSync(worldDir, { recursive: true });
        }
        log.info('World', `Migrating ${oldBin} to ${worldFile}`);
        fs.renameSync(oldBin, worldFile);

        const oldChests = oldBin.replace(/\.bin$/, '.chests.json');
        if (fs.existsSync(oldChests)) {
            const chestsData = JSON.parse(fs.readFileSync(oldChests, 'utf8'));
            if (Array.isArray(chestsData)) {
                blockInventories.clear();
                for (const entry of chestsData) {
                    if (entry && entry.key) {
                        blockInventories.set(entry.key, entry.state || entry.inventory || null);
                    }
                }
            }
            fs.unlinkSync(oldChests);
        }
        return true;
    }
    return false;
}

function readLayout(data, hasWorldTime) {
    let offset = hasWorldTime ? 8 : 0;
    if (offset + 4 > data.length) return null;

    const declared = data.readUInt32BE(offset);
    offset += 4;

    const available = Math.floor((data.length - offset) / 11);
    const records = Math.min(declared, available);
    offset += records * 11;

    const layout = { declared, records, exact: false };
    if (offset + 4 > data.length) return layout;

    const numInventories = data.readUInt32BE(offset);
    offset += 4;

    for (let i = 0; i < numInventories; i++) {
        if (offset + 2 > data.length) return layout;
        const keyLength = data.readUInt16BE(offset);
        offset += 2;

        if (offset + keyLength + 4 > data.length) return layout;
        offset += keyLength;

        const stateLength = data.readUInt32BE(offset);
        offset += 4;

        if (offset + stateLength > data.length) return layout;
        offset += stateLength;
    }

    layout.exact = offset === data.length;
    return layout;
}

function readInventories(data, offset) {
    let cursor = offset;
    if (cursor + 4 > data.length) return cursor;

    const numInventories = data.readUInt32BE(cursor);
    cursor += 4;

    for (let i = 0; i < numInventories; i++) {
        if (cursor + 2 > data.length) break;
        const keyLength = data.readUInt16BE(cursor);
        cursor += 2;

        if (cursor + keyLength + 4 > data.length) break;
        const key = data.toString('utf8', cursor, cursor + keyLength);
        cursor += keyLength;

        const stateLength = data.readUInt32BE(cursor);
        cursor += 4;

        if (cursor + stateLength > data.length) break;
        const stateStr = data.toString('utf8', cursor, cursor + stateLength);
        cursor += stateLength;

        try {
            blockInventories.set(key, JSON.parse(stateStr));
        } catch (e) {
            log.warn('World', `Failed to parse inventory state for ${key}: ${e.message}`);
        }
    }
    return cursor;
}

function loadLegacyWorld(data) {
    const asNew = readLayout(data, true);
    const asOld = readLayout(data, false);

    let hasWorldTime;
    if (!asOld) {
        hasWorldTime = true;
    } else if (!asNew) {
        hasWorldTime = false;
    } else if (asNew.exact && !asOld.exact) {
        hasWorldTime = true;
    } else if (asOld.exact && !asNew.exact) {
        hasWorldTime = false;
    } else {
        hasWorldTime = asNew.records >= asOld.records;
    }

    let offset = 0;
    if (hasWorldTime && data.length >= 8) {
        worldTime = Number(readLongBE(data, offset));
        offset += 8;
    } else {
        worldTime = 0;
    }

    if (offset + 4 <= data.length) {
        let totalChanges = data.readUInt32BE(offset);
        offset += 4;

        const expectedDataSize = offset + (totalChanges * 11);
        if (data.length < expectedDataSize) {
            log.warn('World', `World file truncated. Expected ${expectedDataSize} bytes, got ${data.length}`);
            totalChanges = Math.floor((data.length - offset) / 11);
        }

        let applied = 0;
        for (let i = 0; i < totalChanges; i++) {
            if (offset + 11 > data.length) break;
            const x = data.readInt32BE(offset);
            const y = data.readUInt8(offset + 4);
            const z = data.readInt32BE(offset + 5);
            let blockState = data.readUInt16BE(offset + 9);

            if (!hasWorldTime) {
                blockState = (blockState & 0xFF) << 4;
            }

            if (subChunks.writeBlockState(x, y, z, blockState)) applied++;
            offset += 11;
        }
        log.info('World', `Upgraded legacy save: ${applied} block changes folded into ${subChunks.size} subchunks`);
    }

    readInventories(data, offset);
}

function loadV3World(data) {
    let offset = 0;
    const magic = data.toString('ascii', offset, offset + 4);
    offset += 4;
    const version = data.readUInt8(offset);
    offset += 1;
    if (magic !== WORLD_MAGIC) {
        throw new Error('Not a v3 world file');
    }

    worldTime = Number(readLongBE(data, offset));
    offset += 8;

    const numSubChunks = data.readUInt32BE(offset);
    offset += 4;

    let loaded = 0;
    let skipped = 0;
    for (let i = 0; i < numSubChunks; i++) {
        if (offset + 14 > data.length) {
            log.warn('World', `World file truncated after ${loaded}/${numSubChunks} subchunks`);
            break;
        }
        const cx = data.readInt32BE(offset);
        const cz = data.readInt32BE(offset + 4);
        const sy = data.readUInt8(offset + 8);
        const dataLength = data.readUInt32BE(offset + 10);
        offset += 14;

        if (offset + dataLength > data.length) {
            log.warn('World', `Subchunk ${i} payload is truncated, stopping`);
            break;
        }

        const payload = new Uint8Array(data.buffer, data.byteOffset + offset, dataLength);
        if (subChunks.loadSection(cx, cz, sy, payload)) {
            loaded++;
        } else {
            skipped++;
        }
        offset += dataLength;
    }

    if (skipped > 0) {
        log.warn('World', `Skipped ${skipped} unreadable subchunk(s)`);
    }
    log.info('World', `Loaded ${loaded} subchunks`);

    readInventories(data, offset);
}

const NETHER_SAVE_MAGIC = 'BMWN';

const NETHER_SAVE_VERSION = 2;

function saveDimensionFile(store, file, time) {
    const sections = store.serializeSections();
    let totalSize = 4 + 1 + 8 + 4;
    for (const section of sections) {
        totalSize += 14 + section.data.length;
    }

    const buffer = Buffer.alloc(totalSize);
    let offset = 0;
    buffer.write(NETHER_SAVE_MAGIC, offset, 'ascii'); offset += 4;
    buffer.writeUInt8(NETHER_SAVE_VERSION, offset); offset += 1;
    writeLongBE(time, buffer, offset); offset += 8;
    buffer.writeUInt32BE(sections.length, offset); offset += 4;

    for (const section of sections) {
        buffer.writeInt32BE(section.cx, offset);
        buffer.writeInt32BE(section.cz, offset + 4);
        buffer.writeUInt8(section.sy, offset + 8);
        buffer.writeUInt8(0, offset + 9);
        buffer.writeUInt32BE(section.data.length, offset + 10);
        offset += 14;
        buffer.set(section.data, offset);
        offset += section.data.length;
    }

    fs.writeFileSync(file, buffer);
    store.markSaved();
}

function loadDimensionFile(store, file) {
    if (!fs.existsSync(file)) return null;

    const data = fs.readFileSync(file);
    if (data.length < 17 || data.toString('ascii', 0, 4) !== NETHER_SAVE_MAGIC) return null;
    if (data.readUInt8(4) !== NETHER_SAVE_VERSION) return null;

    const time = Number(readLongBE(data, 5)) || 6000;
    let offset = 13;
    const count = data.readUInt32BE(offset);
    offset += 4;

    for (let i = 0; i < count; i++) {
        if (offset + 14 > data.length) break;
        const cx = data.readInt32BE(offset);
        const cz = data.readInt32BE(offset + 4);
        const sy = data.readUInt8(offset + 8);
        const length = data.readUInt32BE(offset + 10);
        offset += 14;
        if (offset + length > data.length) break;
        store.loadSection(cx, cz, sy, data.subarray(offset, offset + length));
        offset += length;
    }

    return time;
}

function initWorld(worldName = 'main') {
    subChunks.clear();
    blockInventories.clear();
    currentWorldName = worldName;

    if (!saveDisabled) {
        fs.writeFileSync(CURRENT_WORLD_FILE, worldName);
    }

    const worldDir = getWorldDir(worldName);
    if (!fs.existsSync(worldDir)) {
        fs.mkdirSync(worldDir, { recursive: true });
    }

    loadRagdolls(worldDir);
    loadMutts(worldDir);
    loadContraptions(worldDir);
    loadPaintTints(worldDir);
    loadRopes(worldDir);
    loadCarts(worldDir);

    const worldFile = getWorldFile(worldName);

    netherChunks.clear();
    netherTime = loadDimensionFile(netherChunks, path.join(worldDir, 'world_nether.bin')) ?? 6000;

    bobChunks.clear();
    bobTime = loadDimensionFile(bobChunks, path.join(worldDir, 'world_bob.bin')) ?? 6000;

    islandsChunks.clear();
    islandsTime = loadDimensionFile(islandsChunks, path.join(worldDir, 'world_islands.bin')) ?? 6000;

    migrateOldWorld(worldName);

    if (!fs.existsSync(worldFile)) {
        log.info('World', `Creating new world (${worldName})...`);
        worldTime = 0;
        runWorldLoadHooks(worldName, worldDir);
        return;
    }

    log.info('World', `Loading world (${worldName})...`);
    const data = fs.readFileSync(worldFile);

    const isV3 = data.length >= 5 && data.toString('ascii', 0, 4) === WORLD_MAGIC;
    try {
        if (isV3) {
            loadV3World(data);
        } else {
            loadLegacyWorld(data);
        }
    } catch (e) {
        log.error('World', `Failed to load world (${worldName}): ${e.message}`);
    }

    log.info('World', `Finished loading world (${worldName})`);
    runWorldLoadHooks(worldName, worldDir);
}

function loadCurrentWorld() {
    if (fs.existsSync(CURRENT_WORLD_FILE)) {
        try {
            const worldName = fs.readFileSync(CURRENT_WORLD_FILE, 'utf8').trim();
            if (worldName) {
                return worldName;
            }
        } catch (e) {
            log.warn('World', `Failed to load current world: ${e.message}`);
        }
    }
    return 'main';
}

function saveWorld() {
    if (saveDisabled) return;
    const worldDir = getWorldDir(currentWorldName);
    if (!fs.existsSync(worldDir)) {
        fs.mkdirSync(worldDir, { recursive: true });
    }
    const worldFile = getWorldFile(currentWorldName);

    saveRagdolls(worldDir);
    saveMutts(worldDir);
    saveContraptions(worldDir);
    savePaintTints(worldDir);
    saveRopes(worldDir);
    saveCarts(worldDir);

    saveDimensionFile(netherChunks, path.join(worldDir, 'world_nether.bin'), netherTime);
    saveDimensionFile(bobChunks, path.join(worldDir, 'world_bob.bin'), bobTime);
    saveDimensionFile(islandsChunks, path.join(worldDir, 'world_islands.bin'), islandsTime);

    const inventoryEntries = [];
    for (const [key, state] of blockInventories.entries()) {
        const stateBuffer = Buffer.from(JSON.stringify(state), 'utf8');
        const keyBuffer = Buffer.from(key, 'utf8');
        inventoryEntries.push({ keyBuffer, stateBuffer });
    }

    const sections = subChunks.serializeSections();

    let totalSize = 4 + 1 + 8 + 4;
    for (const section of sections) {
        totalSize += 14 + section.data.length;
    }
    totalSize += 4; 
    for (const entry of inventoryEntries) {
        totalSize += 2 + entry.keyBuffer.length + 4 + entry.stateBuffer.length;
    }

    const buffer = Buffer.alloc(totalSize);
    let offset = 0;

    buffer.write(WORLD_MAGIC, offset, 'ascii');
    offset += 4;
    buffer.writeUInt8(WORLD_VERSION, offset);
    offset += 1;

    writeLongBE(worldTime, buffer, offset);
    offset += 8;

    buffer.writeUInt32BE(sections.length, offset);
    offset += 4;

    for (const section of sections) {
        buffer.writeInt32BE(section.cx, offset);
        buffer.writeInt32BE(section.cz, offset + 4);
        buffer.writeUInt8(section.sy, offset + 8);
        buffer.writeUInt8(0, offset + 9); 
        buffer.writeUInt32BE(section.data.length, offset + 10);
        offset += 14;
        buffer.set(section.data, offset);
        offset += section.data.length;
    }

    buffer.writeUInt32BE(inventoryEntries.length, offset);
    offset += 4;

    for (const entry of inventoryEntries) {
        buffer.writeUInt16BE(entry.keyBuffer.length, offset);
        offset += 2;
        entry.keyBuffer.copy(buffer, offset);
        offset += entry.keyBuffer.length;
        buffer.writeUInt32BE(entry.stateBuffer.length, offset);
        offset += 4;
        entry.stateBuffer.copy(buffer, offset);
        offset += entry.stateBuffer.length;
    }

    const tempFile = worldFile + '.tmp';
    try {
        fs.writeFileSync(tempFile, buffer);
        fs.renameSync(tempFile, worldFile);
        subChunks.markSaved();
    } catch (e) {
        try {
            if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
        } catch (cleanupError) {
        }
        throw e;
    }

    runWorldSaveHooks(currentWorldName, worldDir);
}

function addWorldChange(x, y, z, blockId, metadata = 0, dimension = activeDimension) {
    const clampedY = Math.max(0, Math.min(255, y));
    const clampedX = Math.max(-2147483648, Math.min(2147483647, x));
    const clampedZ = Math.max(-2147483648, Math.min(2147483647, z));
    const blockState = (blockId << 4) | (metadata & 0xF);
    if (hasPaintTints()
        && (blockId === 0 || blockId !== getBlockAt(clampedX, clampedY, clampedZ, dimension))) {
        clearPaintTint(clampedX, clampedY, clampedZ, dimension);
    }
    return getDimensionStore(dimension).writeBlockState(clampedX, clampedY, clampedZ, blockState);
}

function getWorldChanges() {
    return subChunks;
}

function getSubChunkStore() {
    return subChunks;
}

function getBlockAt(x, y, z, dimension = activeDimension) {
    const blockState = getDimensionStore(dimension).readBlockState(x, y, z);
    return blockState !== null
        ? (blockState >> 4)
        : worldGen.getBaseBlockAt(x, y, z, getDimensionType(dimension));
}

function getBlockMetadata(x, y, z, dimension = activeDimension) {
    const blockState = getDimensionStore(dimension).readBlockState(x, y, z);
    return blockState !== null ? (blockState & 0xF) : 0;
}

function getBlockInventories() {
    return blockInventories;
}

function setBlockInventory(key, state, clientSeq = null) {
    const seq = Number.isFinite(clientSeq) ? Math.floor(clientSeq) : null;
    const existing = blockInventories.get(key);
    if (existing && typeof existing === 'object' && existing.items !== undefined) {
        existing.size = state.size || existing.size;
        if (Array.isArray(state.items)) {
            existing.items = state.items;
        }
        if (seq !== null) {
            existing._clientSeq = seq;
        }
        blockInventories.set(key, existing);
    } else {
        if (seq !== null && state && typeof state === 'object') {
            state._clientSeq = seq;
        }
        blockInventories.set(key, state);
    }
}

function getBlockInventory(key) {
    return blockInventories.get(key);
}

function getAllBlockInventoriesState() {
    return Array.from(blockInventories.entries()).map(([key, state]) => ({ key, state }));
}

function getCurrentWorldName() {
    return currentWorldName;
}

function listWorlds() {
    const worlds = ['main']; 

    if (fs.existsSync(WORLDS_DIR)) {
        const entries = fs.readdirSync(WORLDS_DIR, { withFileTypes: true });
        for (const entry of entries) {
            if (!entry.isDirectory() || !/^[a-z0-9_]+$/.test(entry.name)) continue;
            const dir = path.join(WORLDS_DIR, entry.name);
            if (fs.existsSync(path.join(dir, 'world_data.bin')) || fs.existsSync(path.join(dir, 'serverconfig.conf'))) {
                worlds.push(entry.name);
            }
        }

        const files = fs.readdirSync(WORLDS_DIR);
        files.forEach(file => {
            if (file.endsWith('_data.bin')) {
                const worldName = file.replace('_data.bin', '');
                if (worldName && !worlds.includes(worldName)) {
                    worlds.push(worldName);
                }
            }
        });
    }

    return worlds;
}

function getWorldTime(dimension = 0) {
    if (dimension === NETHER_DIMENSION) return netherTime;
    if (dimension === BOB_DIMENSION) return bobTime;
    if (dimension === ISLANDS_DIMENSION) return islandsTime;
    return worldTime;
}

function setWorldTime(time, dimension = 0) {
    if (dimension === NETHER_DIMENSION) {
        netherTime = time;
    } else if (dimension === BOB_DIMENSION) {
        bobTime = time;
    } else if (dimension === ISLANDS_DIMENSION) {
        islandsTime = time;
    } else {
        worldTime = time;
    }
}

function deleteBlockInventory(key) {
    blockInventories.delete(key);
}

const HELLISH_TIME = 6000;

function tickWorldTime() {
    if (worldGen.getWorldType() === 'hellish') {
        worldTime = HELLISH_TIME;
    } else {
        worldTime = (worldTime + 1) % 24000;
    }

    netherTime = HELLISH_TIME;
    bobTime = worldTime;
    islandsTime = worldTime;
}

function generateFlatChunkColumn(chunkX, chunkZ, dimension = activeDimension) {
    return worldGen.generateChunkColumn(chunkX, chunkZ, getDimensionStore(dimension), getDimensionType(dimension));
}

function getWorldType() {
    return worldGen.getWorldType();
}

function getSpawnPosition(dimension = 0) {
    return worldGen.getSpawnPosition(getDimensionType(dimension));
}

export {
    NETHER_DIMENSION,
    BOB_DIMENSION,
    ISLANDS_DIMENSION,
    getDimensionType,
    getDimensionStore,
    setActiveDimension,
    getActiveDimension,
    initWorld,
    setSaveDisabled,
    saveWorld,
    addWorldChange,
    getWorldChanges,
    getSubChunkStore,
    getWorldDir,
    getBlockInventories,
    setBlockInventory,
    getBlockInventory,
    getAllBlockInventoriesState,
    getBlockAt,
    getBlockMetadata,
    generateFlatChunkColumn,
    getWorldType,
    getSpawnPosition,
    getCurrentWorldName,
    listWorlds,
    getWorldTime,
    setWorldTime,
    tickWorldTime,
    loadCurrentWorld,
    deleteBlockInventory,
    registerWorldLifecycle
};