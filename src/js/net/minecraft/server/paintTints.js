import fs from '../client/fs/ServerFs.js';
import path from '../util/path.js';
import PaintPalette from '../client/world/block/PaintPalette.js';

// Painted blocks are only a color the client multiplies into the block when it
// draws it, so the server does not have to store block variants: it remembers
// which palette color each cell was painted with. The colors are written next
// to the world, like ragdolls, and handed to players when they join, so paint
// survives a restart and every player sees the same thing.
const SAVE_FILE = 'paint.json';
const MAX_WORLD_COORD = 30000000;
const MAX_WORLD_Y = 255;
const MAX_DIMENSION = 255;
// Far more cells than any build needs, but it keeps a broken client from
// filling memory and the save file with painted air.
const MAX_PAINTED_CELLS = 250000;

const tints = new Map();

// Paint is per dimension: the same cell in the Nether is a different block
// from the one in the Overworld, so the two cannot share a color.
function key(dimension, x, y, z) {
    return `${dimension},${x},${y},${z}`;
}

function toDimension(value) {
    if (value === undefined || value === null) return 0;
    const number = Math.trunc(Number(value));
    return Number.isFinite(number) && number >= 0 && number <= MAX_DIMENSION ? number : null;
}

function toXZ(value) {
    const number = Math.trunc(Number(value));
    return Number.isFinite(number) && Math.abs(number) <= MAX_WORLD_COORD ? number : null;
}

function toY(value) {
    const number = Math.trunc(Number(value));
    return Number.isFinite(number) && number >= 0 && number <= MAX_WORLD_Y ? number : null;
}

// -1 means the payload is not a color at all, which is ignored; white means
// the cell is no longer painted.
function normalizeColor(value) {
    const index = Math.trunc(Number(value));
    if (!Number.isFinite(index) || index < 0 || index >= PaintPalette.size) {
        return -1;
    }
    return PaintPalette.isUndyed(index) ? 0 : index;
}

function setPaintTint(x, y, z, color, dimension = 0) {
    const px = toXZ(x);
    const py = toY(y);
    const pz = toXZ(z);
    const dim = toDimension(dimension);
    const index = normalizeColor(color);
    if (px === null || py === null || pz === null || dim === null || index < 0) {
        return null;
    }

    if (index === 0) {
        if (!tints.delete(key(dim, px, py, pz))) {
            return null;
        }
        return { dimension: dim, x: px, y: py, z: pz, color: 0 };
    }

    const cellKey = key(dim, px, py, pz);
    if (!tints.has(cellKey) && tints.size >= MAX_PAINTED_CELLS) {
        return null;
    }

    tints.set(cellKey, index);
    return { dimension: dim, x: px, y: py, z: pz, color: index };
}

function getPaintTint(x, y, z, dimension = 0) {
    const px = toXZ(x);
    const py = toY(y);
    const pz = toXZ(z);
    const dim = toDimension(dimension);
    if (px === null || py === null || pz === null || dim === null) {
        return 0;
    }
    return tints.get(key(dim, px, py, pz)) || 0;
}

function clearPaintTint(x, y, z, dimension = 0) {
    return tints.delete(key(dimension, x, y, z));
}

function hasPaintTints() {
    return tints.size > 0;
}

function listPaintTints() {
    const list = [];
    for (const [entryKey, color] of tints) {
        const [dimension, x, y, z] = entryKey.split(',');
        list.push({
            dimension: Number(dimension),
            x: Number(x),
            y: Number(y),
            z: Number(z),
            color: color
        });
    }
    return list;
}

function loadPaintTints(worldDir) {
    tints.clear();

    try {
        const file = path.join(worldDir, SAVE_FILE);
        if (!fs.existsSync(file)) {
            return;
        }

        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!Array.isArray(saved)) {
            return;
        }

        for (const entry of saved) {
            if (!entry || typeof entry !== 'object') continue;
            const color = normalizeColor(entry.color);
            const dimension = toDimension(entry.dimension);
            const x = toXZ(entry.x);
            const y = toY(entry.y);
            const z = toXZ(entry.z);
            if (color <= 0 || dimension === null || x === null || y === null || z === null) continue;
            tints.set(key(dimension, x, y, z), color);
        }
    } catch (error) {
        console.error('[Paint] Failed to load saved paint:', error && error.message);
    }
}

function savePaintTints(worldDir) {
    try {
        if (!fs.existsSync(worldDir)) {
            fs.mkdirSync(worldDir, { recursive: true });
        }

        fs.writeFileSync(path.join(worldDir, SAVE_FILE), JSON.stringify(listPaintTints()), 'utf8');
    } catch (error) {
        console.error('[Paint] Failed to save paint:', error && error.message);
    }
}

export {
    setPaintTint,
    getPaintTint,
    clearPaintTint,
    hasPaintTints,
    listPaintTints,
    loadPaintTints,
    savePaintTints
};
