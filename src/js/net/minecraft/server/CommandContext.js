import { Buffer } from '../../../../../libraries/buffer.js';
import {
    sendPlayerPositionLook,
    createEntityTeleportPacket,
    sendPlayerListEntry,
    createSpawnPlayerPacket,
    createEntityEquipmentPacket,
    createDestroyEntityPacket,
    sendBlockChange,
    sendTimeUpdate
} from './packets.js';
import Logger from './logger.js';
import { getPlayers, isSpectator, savePlayerData, findPlayerByUsername } from './players.js';
import { getWorldTime, setWorldTime, addWorldChange, getBlockAt as getServerBlockAt } from './world.js';
import { makePacket, writeString } from './protocol.js';
import { getWorldSeedText } from './WorldGen.js';
import config from './config.js';

const ENTITY_VIEW_RANGE = 64;

function isEntityInRange(viewer, entity) {
    if (!viewer || !entity || viewer.ws?.readyState !== 1) return false;
    if (entity.dimension !== undefined && (viewer.dimension ?? 0) !== (entity.dimension ?? 0)) return false;
    const dx = (viewer.x ?? 0) - (entity.x ?? 0);
    const dy = (viewer.y ?? 0) - (entity.y ?? 0);
    const dz = (viewer.z ?? 0) - (entity.z ?? 0);
    return dx * dx + dy * dy + dz * dz <= ENTITY_VIEW_RANGE * ENTITY_VIEW_RANGE;
}

function canSee(viewer, target) {
    if (isSpectator(target)) {
        return isSpectator(viewer);
    }
    return true;
}

export function sendChatMessageToPlayer(player, message) {
    if (!player || !player.ws || player.ws.readyState !== 1) {
        if (player && player.isConsole) {
            Logger.info('Console', String(message ?? '').replace(/§./g, ''));
        }
        return;
    }
    const chatJson = JSON.stringify({ text: message });
    const chatData = Buffer.alloc(Buffer.byteLength(chatJson) + 6);
    let offset = 0;
    offset += writeString(chatData, chatJson, offset);
    chatData.writeUInt8(0, offset);
    player.ws.send(makePacket(0x02, chatData.subarray(0, offset)));
}

function broadcastTimeUpdate() {
    const time = getWorldTime();
    for (const p of getPlayers().values()) {
        if (p.ws.readyState === 1) {
            sendTimeUpdate(p, time);
        }
    }
}

function broadcastBlockChange(x, y, z, typeId) {
    const blockState = typeId << 4;
    for (const p of getPlayers().values()) {
        if (p.ws.readyState === 1) {
            sendBlockChange(p.ws, x, y, z, blockState);
        }
    }
}

function snapshotState(player) {
    const healths = new Map();
    const positions = new Map();
    for (const [eid, p] of getPlayers()) {
        healths.set(eid, p.health);
        positions.set(eid, { x: p.x, y: p.y, z: p.z });
    }
    return {
        gamemode: player.gamemode,
        healths,
        positions
    };
}

function createPlayerAdapter(player) {
    const flags = {
        creative: player.gamemode === 1,
        spectator: player.gamemode === 3,
        flying: !!player.isFlying
    };

    let inventoryChanged = false;

    const inventoryAdapter = {
        addItem(typeId, count = 1) {
            const amount = Math.max(0, parseInt(count) || 0);
            if (amount <= 0) {
                return false;
            }
            const inv = player.inventory || { selectedSlotIndex: 0, itemInCursor: { typeId: 0, count: 0 }, items: [] };
            while (inv.items.length < 36) {
                inv.items.push({ typeId: 0, count: 0 });
            }

            const stackSize = 64;
            let remaining = amount;
            let changed = false;

            for (let i = 0; i < inv.items.length && remaining > 0; i++) {
                const slot = inv.items[i];
                if (slot && slot.typeId === typeId && slot.count > 0 && slot.count < stackSize) {
                    const add = Math.min(stackSize - slot.count, remaining);
                    slot.count += add;
                    remaining -= add;
                    changed = true;
                }
            }

            for (let i = 0; i < inv.items.length && remaining > 0; i++) {
                const slot = inv.items[i];
                if (!slot || slot.typeId === 0 || slot.count === 0) {
                    const add = Math.min(stackSize, remaining);
                    inv.items[i] = { typeId, count: add };
                    remaining -= add;
                    changed = true;
                }
            }

            player.inventory = inv;
            if (changed) {
                inventoryChanged = true;
            }
            return changed;
        }
    };

    function applyGamemode() {
        if (flags.spectator) {
            player.gamemode = 3;
        } else if (flags.creative) {
            player.gamemode = 1;
        } else {
            player.gamemode = 0;
        }
    }

    const adapter = {
        get username() {
            return player.username;
        },
        get x() {
            return player.x;
        },
        get y() {
            return player.y;
        },
        get z() {
            return player.z;
        },
        get health() {
            return player.health ?? 20;
        },
        set health(value) {
            player.health = value;
        },
        get creative() {
            return flags.creative;
        },
        set creative(value) {
            flags.creative = value;
            applyGamemode();
        },
        get spectator() {
            return flags.spectator;
        },
        set spectator(value) {
            flags.spectator = value;
            applyGamemode();
        },
        get flying() {
            return flags.flying;
        },
        set flying(value) {
            flags.flying = value;
            player.isFlying = value;
        },
        get gamemode() {
            return player.gamemode;
        },
        get inventory() {
            return inventoryAdapter;
        },
        get _inventoryChanged() {
            return inventoryChanged;
        },
        setPosition(x, y, z) {
            player.x = x;
            player.y = y;
            player.z = z;
        },
        getBlockPosX() {
            return Math.trunc(player.x);
        },
        getBlockPosY() {
            return Math.trunc(player.y);
        },
        getBlockPosZ() {
            return Math.trunc(player.z);
        }
    };

    return adapter;
}

function createWorldAdapter() {
    return {
        get time() {
            return getWorldTime();
        },
        set time(value) {
            setWorldTime(value);
            broadcastTimeUpdate();
        },
        get seed() {
            return getWorldSeedText();
        },
        setBlockAt(x, y, z, typeId) {
            const bx = Math.floor(x);
            const by = Math.floor(y);
            const bz = Math.floor(z);
            addWorldChange(bx, by, bz, typeId);
            broadcastBlockChange(bx, by, bz, typeId);
        },
        getBlockAt(x, y, z) {
            return getServerBlockAt(Math.floor(x), Math.floor(y), Math.floor(z));
        }
    };
}

export function createCommandContext(player, commandHandler) {
    const playerAdapter = createPlayerAdapter(player);

    const context = {
        player: playerAdapter,
        world: createWorldAdapter(),
        commandHandler,
        addMessageToChat: (message) => sendChatMessageToPlayer(player, message),
        isSingleplayer: () => false,
        findPlayerByName: (username) => {
            const target = findPlayerByUsername(username);
            if (target) {
                return createPlayerAdapter(target);
            }
            return null;
        },
        getPlayers: () => {
            const adapters = [];
            for (const p of getPlayers().values()) {
                if (!p.ws || p.ws.readyState !== 1) {
                    continue;
                }
                adapters.push(p === player ? playerAdapter : createPlayerAdapter(p));
            }
            return adapters;
        },
        broadcastEntitySpawn: (entity) => {
            const msg = JSON.stringify({
                type: 'spawnEntity',
                entityType: entity.type,
                x: entity.x,
                y: entity.y,
                z: entity.z,
                yaw: entity.yaw || 0,
                pitch: entity.pitch || 0
            });
            for (const [eid, p] of getPlayers()) {
                if (isEntityInRange(p, entity)) {
                    p.ws.send(msg);
                }
            }
        },
        musicManager: {
            switchWhenReady: () => {}
        },
        _player: player,
        _before: snapshotState(player)
    };

    return context;
}

function applyGamemodeChange(player, oldGamemode, gamemode) {
    if (player.isConsole) {
        return;
    }
    if (player.ws.readyState === 1) {
        player.ws.send(JSON.stringify({ type: 'gamemode', gamemode, flying: player.isFlying }));
    }

    const players = getPlayers();
    for (const [eid, p] of players) {
        if (p.ws.readyState !== 1) continue;

        const oldVisible = oldGamemode !== 3 || isSpectator(p);
        const newVisible = gamemode !== 3 || isSpectator(p);

        if (p.eid === player.eid) {
            p.ws.send(sendPlayerListEntry([player], 1));
        } else if (newVisible && !oldVisible) {
            p.ws.send(sendPlayerListEntry([player], 0));
            p.ws.send(createSpawnPlayerPacket(player));
            p.ws.send(createEntityEquipmentPacket(player));
        } else if (!newVisible && oldVisible) {
            p.ws.send(createDestroyEntityPacket(player.eid));
            p.ws.send(sendPlayerListEntry([player], 4));
        } else if (newVisible) {
            p.ws.send(sendPlayerListEntry([player], 1));
        }
    }
}

export function syncCommandState(player, context) {
    const before = context._before;
    if (!before) {
        return;
    }

    let changed = false;

    for (const [eid, p] of getPlayers()) {
        const oldPosition = before.positions.get(eid);
        if (!oldPosition || (p.x === oldPosition.x && p.y === oldPosition.y && p.z === oldPosition.z)) {
            continue;
        }

        if (p.ws.readyState === 1) {
            sendPlayerPositionLook(p);
        }

        const packet = createEntityTeleportPacket(p);
        for (const [otherEid, other] of getPlayers()) {
            if (otherEid !== eid && canSee(other, p) && isEntityInRange(other, p)) {
                other.ws.send(packet);
            }
        }
        changed = true;
    }

    if (player.gamemode !== before.gamemode) {
        applyGamemodeChange(player, before.gamemode, player.gamemode);
        changed = true;
    }

    for (const [eid, p] of getPlayers()) {
        if (p.ws.readyState === 1 && p.health !== before.healths.get(eid)) {
            p.ws.send(JSON.stringify({ type: 'health', health: p.health }));
            changed = true;
        }
    }

    if (context.player._inventoryChanged && player.ws && player.ws.readyState === 1) {
        player.ws.send(JSON.stringify({ type: 'inventory', inventory: player.inventory }));
        changed = true;
    }

    if (changed && player.username && !player.isConsole) {
        savePlayerData(player);
    }
}
