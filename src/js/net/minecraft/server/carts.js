import fs from '../client/fs/ServerFs.js';
import path from '../util/path.js';

// Minecarts are simulated on whichever client is driving them, so the server
// only keeps where each one was left. They are stored beside the world data,
// like ropes, and so survive a restart or every player logging off.
const SAVE_FILE = 'carts.json';

// A world full of carts would otherwise keep growing; a few hundred is far more
// than any build needs.
const MAX_CARTS = 256;

const MAX_WORLD_COORD = 30000000;

const carts = new Map();

function normalizeCart(entry) {
    if (!entry || typeof entry !== 'object') return null;

    const id = typeof entry.id === 'string' ? entry.id.slice(0, 64) : '';
    if (id.length === 0) return null;

    const x = Number(entry.x);
    const y = Number(entry.y);
    const z = Number(entry.z);
    const inBounds = [x, y, z].every((value) => Number.isFinite(value) && Math.abs(value) <= MAX_WORLD_COORD);
    if (!inBounds) return null;

    const yaw = Number(entry.yaw);
    const dimension = Math.trunc(Number(entry.dimension));

    return {
        id,
        dimension: Number.isFinite(dimension) ? dimension : 0,
        x,
        y,
        z,
        yaw: Number.isFinite(yaw) ? ((yaw % 360) + 360) % 360 : 0
    };
}

function storeCart(entry) {
    const cart = normalizeCart(entry);
    if (cart === null) return null;
    if (!carts.has(cart.id) && carts.size >= MAX_CARTS) return null;

    carts.set(cart.id, cart);
    return cart;
}

function getCart(id) {
    return carts.get(String(id)) ?? null;
}

function removeCart(id) {
    return carts.delete(String(id));
}

function listCarts() {
    return Array.from(carts.values());
}

function loadCarts(worldDir) {
    carts.clear();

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
            const cart = normalizeCart(entry);
            if (cart === null) continue;
            if (carts.size >= MAX_CARTS) break;
            carts.set(cart.id, cart);
        }
    } catch (error) {
        console.error('[Cart] Failed to load saved carts:', error && error.message);
    }
}

function saveCarts(worldDir) {
    try {
        if (!fs.existsSync(worldDir)) {
            fs.mkdirSync(worldDir, { recursive: true });
        }

        fs.writeFileSync(path.join(worldDir, SAVE_FILE), JSON.stringify(listCarts()), 'utf8');
    } catch (error) {
        console.error('[Cart] Failed to save carts:', error && error.message);
    }
}

export {
    storeCart,
    getCart,
    removeCart,
    listCarts,
    loadCarts,
    saveCarts
};
