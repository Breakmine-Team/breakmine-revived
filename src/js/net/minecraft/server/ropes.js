import fs from '../client/fs/ServerFs.js';
import path from '../util/path.js';
import Rope from '../util/Rope.js';

// Ropes are stored beside the world, like paint and ragdolls. A rope is only
// two block faces, so the file stays small and every client rebuilds the same
// hanging line from it.
const SAVE_FILE = 'ropes.json';

const ropes = new Map();

function addRope(entry) {
    const rope = Rope.normalize(entry);
    if (rope === null) return null;
    if (!ropes.has(rope.id) && ropes.size >= Rope.MAX_ROPES) return null;
    if (ropes.has(rope.id)) return null;

    ropes.set(rope.id, rope);
    return rope;
}

function getRope(id) {
    return ropes.get(String(id)) ?? null;
}

function removeRope(id) {
    return ropes.delete(String(id));
}

// Breaking either anchor leaves the rope tied to nothing, so the server drops
// every rope attached to the removed block.
function removeRopesAt(dimension, x, y, z) {
    const removed = [];
    const dim = Number(dimension) || 0;
    const px = Math.trunc(Number(x));
    const py = Math.trunc(Number(y));
    const pz = Math.trunc(Number(z));

    for (const rope of ropes.values()) {
        if (rope.dimension !== dim) continue;
        const first = rope.x1 === px && rope.y1 === py && rope.z1 === pz;
        const second = rope.x2 === px && rope.y2 === py && rope.z2 === pz;
        if (!first && !second) continue;

        ropes.delete(rope.id);
        removed.push(rope);
    }

    return removed;
}

function listRopes() {
    return Array.from(ropes.values());
}

function loadRopes(worldDir) {
    ropes.clear();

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
            const rope = Rope.normalize(entry);
            if (rope === null) continue;
            if (ropes.size >= Rope.MAX_ROPES) break;
            ropes.set(rope.id, rope);
        }
    } catch (error) {
        console.error('[Rope] Failed to load saved ropes:', error && error.message);
    }
}

function saveRopes(worldDir) {
    try {
        if (!fs.existsSync(worldDir)) {
            fs.mkdirSync(worldDir, { recursive: true });
        }

        fs.writeFileSync(path.join(worldDir, SAVE_FILE), JSON.stringify(listRopes()), 'utf8');
    } catch (error) {
        console.error('[Rope] Failed to save ropes:', error && error.message);
    }
}

export {
    addRope,
    getRope,
    removeRope,
    removeRopesAt,
    listRopes,
    loadRopes,
    saveRopes
};
