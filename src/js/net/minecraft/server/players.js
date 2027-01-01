import Logger from './logger.js';
import fs from '../client/fs/ServerFs.js';
import path from '../util/path.js';
import config from './config.js';
import * as world from './world.js';
import * as packets from './packets.js';
import * as protocol from './protocol.js';

const players = new Map();
let nextEntityId = 1;

let log = Logger;

function getPlayersDir() {
    return path.join(world.getWorldDir(world.getCurrentWorldName()), 'players');
}

function ensurePlayersDir() {
    const dir = getPlayersDir();
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
}

function sanitizeItemData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return null;
    }

    const result = {};
    if (data.damage !== undefined) {
        const damage = Math.floor(Number(data.damage));
        if (Number.isFinite(damage) && damage >= 0 && damage <= 1000000) {
            result.damage = damage;
        }
    }
    if (Array.isArray(data.cameras)) {
        const cameras = [];
        for (const entry of data.cameras.slice(0, 20)) {
            if (!entry || typeof entry !== 'object') continue;

            const x = Math.floor(Number(entry.x));
            const y = Math.floor(Number(entry.y));
            const z = Math.floor(Number(entry.z));
            if (![x, y, z].every((value) => Number.isFinite(value))) continue;
            if (cameras.some((cam) => cam.x === x && cam.y === y && cam.z === z)) continue;

            cameras.push({ x, y, z });
        }
        result.cameras = cameras;
    }

    if (data.enchantment && typeof data.enchantment === 'object' && !Array.isArray(data.enchantment)) {
        const id = typeof data.enchantment.id === 'string' ? data.enchantment.id.slice(0, 32) : null;
        const level = Math.floor(Number(data.enchantment.level));
        if (id && Number.isFinite(level) && level >= 1 && level <= 10) {
            result.enchantment = { id, level };
        }
    }

    if (data.enchantments && typeof data.enchantments === 'object' && !Array.isArray(data.enchantments)) {
        const enchantments = {};
        for (const key of Object.keys(data.enchantments).slice(0, 16)) {
            const id = String(key).slice(0, 32);
            const level = Math.floor(Number(data.enchantments[key]));
            if (Number.isFinite(level) && level >= 1 && level <= 10) {
                enchantments[id] = level;
            }
        }
        if (Object.keys(enchantments).length > 0) {
            result.enchantments = enchantments;
        }
    }

    return Object.keys(result).length > 0 ? result : null;
}

function normalizeItem(item) {
    if (!item || typeof item !== 'object') {
        return { typeId: 0, count: 0 };
    }

    const normalized = {
        typeId: item.typeId ?? 0,
        count: item.count ?? 0
    };
    if (Number.isInteger(item.color)) {
        normalized.color = item.color & 0xffffff;
    }
    const data = sanitizeItemData(item.data);
    if (data !== null) {
        normalized.data = data;
    }
    return normalized;
}

function normalizeInventoryState(inventory) {
    if (Array.isArray(inventory)) {
        return {
            selectedSlotIndex: 0,
            itemInCursor: { typeId: 0, count: 0 },
            items: inventory.map(normalizeItem)
        };
    }

    if (!inventory || typeof inventory !== 'object') {
        return {
            selectedSlotIndex: 0,
            itemInCursor: { typeId: 0, count: 0 },
            items: []
        };
    }

    const items = Array.isArray(inventory.items) ? inventory.items.map(normalizeItem) : [];
    while (items.length < 41) {
        items.push({ typeId: 0, count: 0 });
    }

    return {
        selectedSlotIndex: Number(inventory.selectedSlotIndex || 0),
        itemInCursor: normalizeItem(inventory.itemInCursor),
        items
    };
}

const GAMEMODE_MAP = { survival: 0, creative: 1, spectator: 3 };

function resolveDefaultGamemode() {
    const value = config.default_gamemode;
    if (value === 0 || value === 1 || value === 3 || value === '0' || value === '1' || value === '3') {
        return Number(value);
    }
    return GAMEMODE_MAP[String(value).toLowerCase()] ?? 1;
}

function isOp(player) {
    if (player && player.isConsole === true) {
        return true;
    }
    const username = String((player && player.username) || '').toLowerCase();
    if (!username) {
        return false;
    }
    const superOps = Array.isArray(config.super_op_player_list) ? config.super_op_player_list : [];
    const isSuper = config.isEnvSuperOp(username)
        || superOps.some(name => String(name).toLowerCase() === username);

    const deop = Array.isArray(config.deop_player_list) ? config.deop_player_list : [];
    if (!isSuper && deop.some(name => String(name).toLowerCase() === username)) {
        return false;
    }
    if (isSuper || config.default_op === true) {
        return true;
    }
    const list = Array.isArray(config.op_player_list) ? config.op_player_list : [];
    return list.some(name => String(name).toLowerCase() === username);
}

function isSuperOp(player) {
    if (player && player.isConsole === true) {
        return true;
    }
    const username = String((player && player.username) || '').toLowerCase();
    if (!username) {
        return false;
    }
    if (config.isEnvSuperOp(username)) {
        return true;
    }

    const list = Array.isArray(config.super_op_player_list) ? config.super_op_player_list : [];
    return list.some(name => String(name).toLowerCase() === username);
}

function addPlayer(player) {
    player.eid = nextEntityId++;
    player.joinTime = Date.now();
    player.gamemode = player.gamemode ?? resolveDefaultGamemode();
    player.health = typeof player.health === 'number' ? player.health : 20;
    player.ping = typeof player.ping === 'number' ? player.ping : 0;
    player.pingSentAt = 0;
    player.pingId = 0;
    player.inventory = normalizeInventoryState(player.inventory);
    players.set(player.eid, player);
}

function findPlayerByUsername(username) {
    if (!username) {
        return null;
    }

    const normalized = username.toLowerCase();
    for (const player of players.values()) {
        if (player && player.username && player.username.toLowerCase() === normalized) {
            return player;
        }
    }

    return null;
}

function removePlayer(player) {
    if (packets.sendPlayerListEntry && protocol.broadcast) {
        const removePacket = packets.sendPlayerListEntry([player], 4);
        protocol.broadcast(removePacket, players);

        protocol.broadcast(packets.createDestroyEntityPacket(player.eid), players);
    }

    savePlayerData(player);

    players.delete(player.eid);

    const playTime = Math.floor((Date.now() - player.joinTime) / 1000);
    log.info('Chat', `${player.username} left the game. (Play time: ${playTime}s)`);

    if (packets.sendChatMessage) {
        packets.sendChatMessage(`§e${player.username} left the game.`);
    }
}

function getPlayers() {
    return players;
}

function isSpectator(player) {
    return player.gamemode === 3;
}

function getPlayerCount() {
    return players.size;
}

function updatePosition(player) {
}

function getPlayerFile(username) {
    const sanitized = username.toLowerCase().replace(/[^a-z0-9_]/g, '');
    return path.join(getPlayersDir(), `${sanitized}.json`);
}

function savePlayerData(player) {
    ensurePlayersDir();
    const playerFile = getPlayerFile(player.username);
    const data = {
        username: player.username,
        x: player.x,
        y: player.y,
        z: player.z,
        yaw: player.yaw,
        pitch: player.pitch,
        isFlying: player.isFlying || false,
        gamemode: player.gamemode,
        dimension: player.dimension ?? 0,
        health: player.health,
        cape: player.cape || null,
        slim: player.slim === true,
        cctvCamera: player.cctvCamera || null,
        inventory: normalizeInventoryState(player.inventory)
    };
    fs.writeFileSync(playerFile, JSON.stringify(data, null, 2));
}

function loadPlayerData(username) {
    const playerFile = getPlayerFile(username);
    if (fs.existsSync(playerFile)) {
        try {
            const data = JSON.parse(fs.readFileSync(playerFile, 'utf8'));
            return data;
        } catch (e) {
            log.warn('Players', `Failed to load player data for ${username}: ${e.message}`);
            return null;
        }
    }
    return null;
}

export {
    addPlayer,
    findPlayerByUsername,
    removePlayer,
    getPlayers,
    getPlayerCount,
    isSpectator,
    isOp,
    isSuperOp,
    updatePosition,
    savePlayerData,
    loadPlayerData,
    normalizeInventoryState
};
