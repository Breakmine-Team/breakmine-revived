import MuttMuttEntity from './MuttMuttEntity.js';
import MoverMuttMuttEntity from './MoverMuttMuttEntity.js';

const STORAGE_PREFIX = 'breakmine_mutts_';
const SAVE_VERSION = 1;
const MAX_SAVED_MUTTS = 200;

function finite(value, fallback = 0) {
    return Number.isFinite(value) ? value : fallback;
}

function getStorageKey(minecraft) {
    if (!minecraft || minecraft.isConnectedToIntegratedServer) {
        return null;
    }

    const controller = minecraft.playerController;
    const networkManager = controller && typeof controller.getNetworkHandler === 'function'
        ? controller.getNetworkHandler()?.getNetworkManager?.()
        : null;
    if (!networkManager) {
        return null;
    }

    const address = typeof networkManager.address === 'string' ? networkManager.address : '';
    if (address.length === 0) {
        return null;
    }

    const port = Number.isFinite(Number(networkManager.port)) ? Number(networkManager.port) : 0;
    const protocol = networkManager.protocol || '';
    const username = minecraft.session?.getProfile?.()?.getUsername?.() || '';
    return STORAGE_PREFIX + [username, protocol, address, port].join('|');
}

export function saveMultiplayerMutts(minecraft) {
    const key = getStorageKey(minecraft);
    if (!key) {
        return;
    }

    const world = minecraft.world;
    if (!world || !Array.isArray(world.entities)) {
        return;
    }

    const mutts = [];
    for (const entity of world.entities) {
        if (!entity || entity.isDead || entity.remote === true) {
            continue;
        }

        let type = null;
        if (entity instanceof MoverMuttMuttEntity) {
            type = 'MoverMuttMutt';
        } else if (entity instanceof MuttMuttEntity) {
            type = 'MuttMutt';
        } else {
            continue;
        }

        const record = {
            type,
            x: finite(entity.x),
            y: finite(entity.y),
            z: finite(entity.z),
            yaw: finite(entity.rotationYaw),
            health: Math.max(1, finite(entity.health, 10))
        };

        if (type === 'MoverMuttMutt') {
            record.carriedBlockId = Math.max(0, Math.trunc(finite(entity.carriedBlockId)));
            record.carriedBlockData = Math.max(0, Math.trunc(finite(entity.carriedBlockData)));
            record.carryTicks = Math.max(0, Math.trunc(finite(entity.carryTicks)));
            record.pickupX = finite(entity.pickupX);
            record.pickupY = finite(entity.pickupY);
            record.pickupZ = finite(entity.pickupZ);
        }

        mutts.push(record);
        if (mutts.length >= MAX_SAVED_MUTTS) {
            break;
        }
    }

    try {
        localStorage.setItem(key, JSON.stringify({ version: SAVE_VERSION, mutts }));
    } catch (error) {
        console.error('Failed to save mutts:', error);
    }
}

export function loadMultiplayerMutts(minecraft, world) {
    const key = getStorageKey(minecraft);
    if (!key || !world) {
        return 0;
    }

    let raw = null;
    try {
        raw = localStorage.getItem(key);
    } catch (error) {
        return 0;
    }
    if (!raw) {
        return 0;
    }

    let parsed = null;
    try {
        parsed = JSON.parse(raw);
    } catch (error) {
        return 0;
    }
    if (!parsed || parsed.version !== SAVE_VERSION || !Array.isArray(parsed.mutts)) {
        return 0;
    }

    let loaded = 0;
    for (const record of parsed.mutts) {
        if (!record || typeof record !== 'object') {
            continue;
        }
        if (record.type !== 'MuttMutt' && record.type !== 'MoverMuttMutt') {
            continue;
        }

        const x = finite(record.x);
        const y = finite(record.y);
        const z = finite(record.z);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
            continue;
        }

        const entity = record.type === 'MoverMuttMutt'
            ? new MoverMuttMuttEntity(minecraft, world, -2, x, y, z)
            : new MuttMuttEntity(minecraft, world, -2, x, y, z);

        entity.rotationYaw = finite(record.yaw);
        entity.prevRotationYaw = entity.rotationYaw;
        entity.health = Math.max(1, finite(record.health, 10));

        if (entity instanceof MoverMuttMuttEntity) {
            const blockId = Math.max(0, Math.trunc(finite(record.carriedBlockId)));
            if (blockId !== 0) {
                entity.carriedBlockId = blockId;
                entity.carriedBlockData = Math.max(0, Math.trunc(finite(record.carriedBlockData)));
                entity.carryTicks = Math.max(0, Math.trunc(finite(record.carryTicks)));
                entity.pickupX = finite(record.pickupX, x);
                entity.pickupY = finite(record.pickupY, y);
                entity.pickupZ = finite(record.pickupZ, z);
            }
        }

        world.addEntity(entity);
        loaded++;
        if (loaded >= MAX_SAVED_MUTTS) {
            break;
        }
    }

    return loaded;
}
