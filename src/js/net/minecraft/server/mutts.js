import fs from '../client/fs/ServerFs.js';
import path from '../util/path.js';

const MAX_MUTTS = 200;
const MAX_HEALTH = 1000;
const MAX_COORD = 30000000;
const SAVE_FILE = 'mutts.json';

const mutts = new Map();

function finiteCoord(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || Math.abs(number) > MAX_COORD) {
        return null;
    }
    return number;
}

function sanitizeMutt(id, payload, owner = null) {
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) {
        return null;
    }
    if (!payload || typeof payload !== 'object') {
        return null;
    }

    const x = finiteCoord(payload.x);
    const y = finiteCoord(payload.y);
    const z = finiteCoord(payload.z);
    if (x === null || y === null || z === null) {
        return null;
    }

    const muttType = payload.muttType === 'MoverMuttMutt' ? 'MoverMuttMutt' : 'MuttMutt';
    const yaw = Number(payload.yaw);
    const health = Number(payload.health);

    const state = {
        type: 'mutt:state',
        id: id,
        owner: Number.isFinite(owner) ? owner : null,
        muttType: muttType,
        x: x,
        y: y,
        z: z,
        yaw: Number.isFinite(yaw) ? ((yaw % 360) + 360) % 360 : 0,
        health: Number.isFinite(health)
            ? Math.max(1, Math.min(muttType === 'MoverMuttMutt' ? 10 : MAX_HEALTH, health))
            : 10
    };

    if (muttType === 'MoverMuttMutt') {
        const blockId = Math.trunc(Number(payload.carriedBlockId));
        const blockData = Math.trunc(Number(payload.carriedBlockData));
        const carryTicks = Math.trunc(Number(payload.carryTicks));

        state.carriedBlockId = Number.isFinite(blockId)
            ? Math.max(0, Math.min(4095, blockId))
            : 0;
        state.carriedBlockData = Number.isFinite(blockData)
            ? Math.max(0, Math.min(15, blockData))
            : 0;
        state.carryTicks = Number.isFinite(carryTicks)
            ? Math.max(0, Math.min(1000000, carryTicks))
            : 0;

        const pickupX = Number(payload.pickupX);
        const pickupY = Number(payload.pickupY);
        const pickupZ = Number(payload.pickupZ);
        state.pickupX = Number.isFinite(pickupX) && Math.abs(pickupX) <= MAX_COORD ? pickupX : x;
        state.pickupY = Number.isFinite(pickupY) && Math.abs(pickupY) <= MAX_COORD ? pickupY : y;
        state.pickupZ = Number.isFinite(pickupZ) && Math.abs(pickupZ) <= MAX_COORD ? pickupZ : z;
    }

    return state;
}

function storeMutt(id, payload, owner = null) {
    const state = sanitizeMutt(id, payload, owner);
    if (state === null) {
        return null;
    }
    mutts.set(id, state);
    return state;
}

function storeSavedState(value) {
    if (!value || typeof value !== 'object') {
        return null;
    }
    return storeMutt(value.id, {...value, owner: null}, null);
}

function getMutt(id) {
    return mutts.get(id) || null;
}

function listMutts() {
    return [...mutts.values()];
}

function removeMutt(id) {
    return mutts.delete(id);
}

function setMuttOwner(id, owner) {
    const state = mutts.get(id);
    if (!state) {
        return null;
    }
    state.owner = Number.isFinite(owner) ? owner : null;
    return state;
}

function clearMutts() {
    mutts.clear();
}

function getMuttFile(worldDir) {
    return path.join(worldDir, SAVE_FILE);
}

function loadMutts(worldDir) {
    clearMutts();

    try {
        const file = getMuttFile(worldDir);
        if (!fs.existsSync(file)) {
            return;
        }

        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!Array.isArray(saved)) {
            return;
        }

        for (const entry of saved.slice(0, MAX_MUTTS)) {
            storeSavedState(entry);
        }
    } catch (error) {
        console.error('[Mutts] Failed to load saved mutts:', error && error.message);
    }
}

function saveMutts(worldDir) {
    try {
        if (!fs.existsSync(worldDir)) {
            fs.mkdirSync(worldDir, { recursive: true });
        }

        const saved = listMutts().slice(0, MAX_MUTTS).map((state) => ({...state, owner: null}));
        fs.writeFileSync(getMuttFile(worldDir), JSON.stringify(saved), 'utf8');
    } catch (error) {
        console.error('[Mutts] Failed to save mutts:', error && error.message);
    }
}

export {
    storeMutt,
    storeSavedState,
    getMutt,
    listMutts,
    removeMutt,
    setMuttOwner,
    clearMutts,
    loadMutts,
    saveMutts
};
