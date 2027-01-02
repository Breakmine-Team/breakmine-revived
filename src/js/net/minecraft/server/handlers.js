import { Buffer } from '../../../../../libraries/buffer.js';
import { readLongBE } from './binary.js';
import { readVarInt, readString, broadcast, ensureReadable, MalformedPacketError } from './protocol.js';
import { addPlayer, removePlayer, getPlayers, updatePosition, loadPlayerData, findPlayerByUsername, normalizeInventoryState, savePlayerData, isSpectator, isSuperOp } from './players.js';
import { addWorldChange, saveWorld, getBlockAt, getAllBlockInventoriesState, getSpawnPosition, deleteBlockInventory, getBlockInventories, getBlockInventory, getWorldTime, getBlockMetadata, setBlockInventory, setActiveDimension, getDimensionType, getDimensionStore, getSubChunkStore, NETHER_DIMENSION, BOB_DIMENSION, ISLANDS_DIMENSION } from './world.js';
import { removeRopesAt } from './ropes.js';
import { addItemEntity, removeItemEntity, getItemEntity, getAllItemEntities } from './entities.js';
import { handleCommand } from './commands.js';
import {
    sendLoginSuccess,
    sendJoinGame,
    sendWorldInfo,
    sendServerRules,
    sendServerMods,
    sendSpawnPosition,
    sendChunks,
    announceClientTerrain,
    sendPlayerPositionLook,
    sendSingleChunk,
    unloadChunk,
    sendTimeUpdate,
    sendWeatherUpdate,
    sendChatMessage,
    createSpawnPlayerPacket,
    createEntityTeleportPacket,
    createDestroyEntityPacket,
    createSpawnObjectPacket,
    createEntityEquipmentPacket,
    sendPlayerListEntry,
    sendPlayerListData,
    createDisconnectPacket,
    sendBlockChange,
    createBlockEffectPacket,
    BLOCK_EFFECT_BREAK,
    BLOCK_EFFECT_PLACE,
    BLOCK_EFFECT_INTERACT,
    sendSignTextUpdate,
    createEntityMetadataPacket,
    createAnimationPacket
} from './packets.js';
import config from './config.js';
import Logger from './logger.js';
import { isBanned, describeBan } from './bans.js';
import getServerWorld, { setBlockActionEmitter } from './World.js';
import { getBlockAt as getServerBlockAt } from './world.js';
import { getWeatherState } from './weather.js';
import { emitBlockAction } from './ServerModLoader.js';
import { setRadio, clearRadio, setBlockRadio, clearBlockRadio, sendRadioStates } from './radios.js';
import { RADIO_SOURCE_BLOCK, RADIO_UPDATE_PACKET_ID } from '../util/RadioConstants.js';
import Block from '../client/world/block/Block.js';
import { BlockRegistry } from '../client/world/block/BlockRegistry.js';
import { getGeneratedBaseColumn } from './WorldGen.js';
import { NO_MODULES } from '../util/environment.js';
import {
    OFF_GRID_BEARING_CELL_PACKET_ID,
    OFF_GRID_BEARING_PACKET_ID,
    OFF_GRID_CELL_PACKET_ID,
    OFF_GRID_REQUEST_PACKET_ID
} from '../util/OffGridConstants.js';
import {
    applyBearingCell as applyOffGridBearingCell,
    applyBearingPose as applyOffGridBearingPose,
    applyCellEdit as applyOffGridCellEdit,
    broadcastCellEdit as broadcastOffGridCellEdit,
    sendState as sendOffGridState
} from './offgrid.js';

let filter = null;
if (!NO_MODULES) {
    import('bad-words')
        .then((mod) => {
            const FilterClass = (mod.default && mod.default.Filter) || mod.default || mod.Filter;
            filter = new FilterClass();
        })
        .catch(() => {});
}

function sanitizeText(text) {
    return filter ? filter.clean(text) : text;
}

const FLUID_IDS = new Set([8, 9, 10, 11]);
function isSolidBlock(blockId) {
    return blockId !== 0 && !FLUID_IDS.has(blockId);
}

function isLiquidBlockId(blockId) {
    if (blockId === 0) return false;
    const block = Block.getById(blockId);
    return !!block && typeof block.isLiquid === 'function' && block.isLiquid();
}

function isSafeStandingPosition(x, y, z, dimension) {
    if (y <= 0 || y + 1 >= 256) return false;

    if (getBlockAt(x, y, z, dimension) !== 0) return false;
    if (getBlockAt(x, y + 1, z, dimension) !== 0) return false;

    const below = getBlockAt(x, y - 1, z, dimension);
    return isSolidBlock(below) && !isLiquidBlockId(below);
}

let log = Logger;

function doSaveWorld() {
    try {
        saveWorld();
    } catch (e) {
        log.error('Server', 'Failed to save world: ' + (e && e.message));
    }
}

const SAVE_DEBOUNCE_MS = 2000;
let pendingSaveTimer = null;

function safeSaveWorld() {
    if (pendingSaveTimer !== null) return;
    pendingSaveTimer = setTimeout(() => {
        pendingSaveTimer = null;
        doSaveWorld();
    }, SAVE_DEBOUNCE_MS);
    if (typeof pendingSaveTimer.unref === 'function') pendingSaveTimer.unref();
}

function flushSaveWorld() {
    if (pendingSaveTimer === null) return false;
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
    doSaveWorld();
    return true;
}

function canSee(viewer, target) {
    if (isSpectator(target)) {
        return isSpectator(viewer);
    }
    return true;
}

const ENTITY_VIEW_RANGE = 64;

function isEntityInRange(viewer, entity) {
    if (!viewer || !entity) return false;
    if (!viewer.ws || viewer.ws.readyState !== 1) return false;
    if (entity.dimension !== undefined && (viewer.dimension ?? 0) !== (entity.dimension ?? 0)) return false;

    const dx = (viewer.x ?? 0) - (entity.x ?? 0);
    const dy = (viewer.y ?? 0) - (entity.y ?? 0);
    const dz = (viewer.z ?? 0) - (entity.z ?? 0);
    return dx * dx + dy * dy + dz * dz <= ENTITY_VIEW_RANGE * ENTITY_VIEW_RANGE;
}

const playerChunks = new Map();

function readPosition(buffer, offset) {
    const val = readLongBE(buffer, offset);

    let x = val >> 38n;
    let y = (val >> 26n) & 0xFFFn;
    let z = val & 0x3FFFFFFn;

    const xBit = 1n << 25n;
    const yBit = 1n << 11n;
    const zBit = 1n << 25n;

    if (x >= xBit) x = x - (1n << 26n);
    if (y >= yBit) y = y - (1n << 12n);
    if (z >= zBit) z = z - (1n << 26n);

    return [Number(x), Number(y), Number(z)];
}

function handlePacket(player, buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        return;
    }

    setActiveDimension(player.dimension ?? 0);

    try {
        let offset = 0;
        const [length, lenBytes] = readVarInt(buffer, offset);
        offset += lenBytes;

        if (length < 1 || length + lenBytes > buffer.length) {
            throw new MalformedPacketError('Packet length mismatch');
        }

        const [packetId, idBytes] = readVarInt(buffer, offset);
        offset += idBytes;

        if (player.protocolState === 'handshake') {
            handleHandshakePacket(player, packetId, buffer, offset);
            return;
        }

        if (player.protocolState === 'login') {
            handleLoginPacket(player, packetId, buffer, offset);
            return;
        }

        handlePlayPacket(player, packetId, buffer, offset);
    } catch (err) {
        const who = player.username || 'unknown';
        if (err instanceof MalformedPacketError) {
            log.warn('Server', `Rejected malformed packet from ${who}: ${err.message}`);
            try {
                if (player.ws && player.ws.readyState === 1) {
                    player.ws.close();
                }
            } catch (e) {
            }
        } else {
            log.error('Server', `Error handling packet from ${who}: ${err.message}`);
        }
    }
}

function handleHandshakePacket(player, packetId, buffer, offset) {
    let ver, verBytes, addr, addrBytes, port, state, stateBytes;
    [ver, verBytes] = readVarInt(buffer, offset);
    offset += verBytes;
    [addr, addrBytes] = readString(buffer, offset);
    offset += addrBytes;
    ensureReadable(buffer, offset, 2);
    port = buffer.readUInt16BE(offset);
    offset += 2;
    [state, stateBytes] = readVarInt(buffer, offset);
    offset += stateBytes;

    player.protocolState = state === 2 ? 'login' : 'status';

    if (state === 2 && buffer.length - offset > 0) {
        let count, countBytes;
        [count, countBytes] = readVarInt(buffer, offset);
        offset += countBytes;
        const mods = [];
        for (let i = 0; i < count; i++) {
            let modId, modName, modVersion, bytes;
            [modId, bytes] = readString(buffer, offset);
            offset += bytes;
            [modName, bytes] = readString(buffer, offset);
            offset += bytes;
            [modVersion, bytes] = readString(buffer, offset);
            offset += bytes;
            mods.push({ id: modId, name: modName, version: modVersion });
        }
        player.mods = mods;

        if (mods.length > 0) {
            log.info('Server', `${player.username || 'Unknown'} has mods: ${mods.map(m => `${m.name} v${m.version}`).join(', ')}`);
        }
    }
}

function handleLoginPacket(player, packetId, buffer, offset) {
    if (packetId === 0x00) {
        const [username, bytesConsumed] = readString(buffer, offset);

        if (!username || username.length > 32) {
            log.info('Server', `Rejected login with invalid username length`);
            if (player.ws.readyState === 1) {
                player.ws.send(createDisconnectPacket('§cInvalid username.'));
                player.ws.close();
            }
            return;
        }

        player.username = username;

        const ban = isBanned(username);
        if (ban) {
            log.info('Server', `${username} refused - banned${ban.reason ? ': ' + ban.reason : ''}`);
            if (player.ws.readyState === 1) {
                player.ws.send(createDisconnectPacket(describeBan(ban)));
                player.ws.close();
            }
            return;
        }

        if (!config.allowMods && player.mods && player.mods.length > 0) {
            const modNames = player.mods.map(m => m.name).join(', ');
            log.info('Server', `${username} kicked - mods not allowed (has: ${modNames})`);
            if (player.ws.readyState === 1) {
                player.ws.send(createDisconnectPacket(`§cThis server does not allow mods. Please disable your mods to join.`));
                player.ws.close();
            }
            return;
        }

        const existingPlayer = findPlayerByUsername(username);
        if (existingPlayer) {
            if (existingPlayer.ws && existingPlayer.ws.readyState === 1) {
                existingPlayer.ws.close();
            }
            if (existingPlayer.eid !== null) {
                clearRadio(existingPlayer);
                removePlayer(existingPlayer);
                cleanupPlayerChunks(existingPlayer.eid);
                existingPlayer.eid = null;
            }
        }

        player.protocolState = 'play';

        let spawn = getSpawnPosition();

        const playerData = loadPlayerData(username);
        const savedDimension = playerData ? Number(playerData.dimension) : 0;
        player.dimension = savedDimension === NETHER_DIMENSION || savedDimension === BOB_DIMENSION
            || savedDimension === ISLANDS_DIMENSION
            ? savedDimension
            : 0;
        if (player.dimension !== 0) {
            spawn = getSpawnPosition(player.dimension);
        }
        if (playerData) {
            player.x = typeof playerData.x === 'number' ? playerData.x : spawn.x;
            player.y = typeof playerData.y === 'number' ? playerData.y : spawn.y;
            player.z = typeof playerData.z === 'number' ? playerData.z : spawn.z;
            player.yaw = typeof playerData.yaw === 'number' ? playerData.yaw : 0;
            player.pitch = typeof playerData.pitch === 'number' ? playerData.pitch : 0;
            player.isFlying = playerData.isFlying || false;
            player.gamemode = typeof playerData.gamemode === 'number' ? playerData.gamemode : player.gamemode;
            player.health = typeof playerData.health === 'number' && playerData.health > 0 ? playerData.health : 20;
            player.inventory = normalizeInventoryState(playerData.inventory);
            player.cape = typeof playerData.cape === 'string' ? playerData.cape : null;
            player.slim = playerData.slim === true;
            const savedCamera = playerData.cctvCamera;
            player.cctvCamera = savedCamera
                && Number.isFinite(savedCamera.x) && Number.isFinite(savedCamera.y) && Number.isFinite(savedCamera.z)
                ? { x: Math.floor(savedCamera.x), y: Math.floor(savedCamera.y), z: Math.floor(savedCamera.z) }
                : null;

            const px = Math.floor(player.x);
            const py = Math.floor(player.y);
            const pz = Math.floor(player.z);
            if (!isSafeStandingPosition(px, py, pz, player.dimension ?? 0)) {
                player.x = spawn.x;
                player.y = spawn.y;
                player.z = spawn.z;
            }
        } else {
            player.x = spawn.x;
            player.y = spawn.y;
            player.z = spawn.z;
            player.yaw = 0;
            player.pitch = 0;
            player.isFlying = false;
            player.inventory = normalizeInventoryState([]);
            player.cape = null;
            player.slim = false;
            player.cctvCamera = null;
        }

        addPlayer(player);
        log.info('Chat', `${player.username} joined the game.`);

        sendLoginSuccess(player);
        sendServerRules(player);
        sendJoinGame(player);
        sendWorldInfo(player);
        sendServerMods(player);
        sendSpawnPosition(player);

        sendPlayerPositionLook(player);

        if (player.ws.readyState === 1) {
            player.ws.send(JSON.stringify({
                type: 'playerState',
                x: player.x,
                y: player.y,
                z: player.z,
                yaw: player.yaw,
                pitch: player.pitch,
                health: player.health,
                gamemode: player.gamemode,
                flying: !!player.isFlying
            }));
        }

        if (player.ws.readyState === 1) {
            player.ws.send(JSON.stringify({
                type: 'inventory',
                inventory: player.inventory
            }));
            player.ws.send(JSON.stringify({
                type: 'health',
                health: player.health
            }));
            player.ws.send(JSON.stringify({
                type: 'gamemode',
                gamemode: player.gamemode,
                flying: !!player.isFlying
            }));
        }

        const sentChunks = new Set();
        if (announceClientTerrain(player) === null) {
            for (let cx = -2; cx <= 2; cx++) {
                for (let cz = -2; cz <= 2; cz++) {
                    sentChunks.add(`${cx},${cz}`);
                }
            }
        }
        playerChunks.set(player.eid, sentChunks);

        sendChunks(player);

        checkAndSendChunks(player);

        if (player.ws.readyState === 1) {
            player.ws.send(JSON.stringify({
                type: 'blockInventories',
                inventories: getAllBlockInventoriesState()
            }));

            player.ws.send(JSON.stringify({
                type: 'cctv:state',
                camera: player.cctvCamera || null
            }));

            const inventories = getBlockInventories();
            for (const [key, inv] of inventories) {
                if (inv && inv.text) {
                    const [x, y, z] = key.split(',').map(Number);
                    sendSignTextUpdate(player.ws, x, y, z, inv.text);
                }
            }
        }

        sendTimeUpdate(player, getWorldTime());
        sendWeatherUpdate(player, getWeatherState());

        const players = getPlayers();
        const visiblePlayers = Array.from(players.values()).filter(p => p.eid === player.eid || canSee(player, p));
        player.ws.send(sendPlayerListEntry(visiblePlayers, 0));
        player.ws.send(sendPlayerListData());

        for (const [eid, p] of players) {
            if (eid === player.eid) continue;
            if (canSee(player, p)) {
                player.ws.send(createSpawnPlayerPacket(p));
                sendPlayerEquipment(player, p);
            }
            if (canSee(p, player)) {
                p.ws.send(createSpawnPlayerPacket(player));
                sendPlayerEquipment(p, player);
            }
            if (canSee(p, player)) {
                p.ws.send(sendPlayerListEntry([player], 0));
            }
        }

        sendRadioStates(player);

        const allItems = getAllItemEntities();
        for (const item of allItems) {
            if (!isEntityInRange(player, item)) continue;
            player.ws.send(createSpawnObjectPacket(item));
        }

        sendChatMessage(`§e${player.username} joined the game.`);
    } else {
        log.error('Server', `Unknown login packet ID: 0x${packetId.toString(16)}`);
    }
}

function handlePlayPacket(player, packetId, buffer, offset) {
    switch (packetId) {
        case 0x01: { 
            const [msg] = readString(buffer, offset);

            if (msg.startsWith('/')) {
                handleCommand(player, msg);
                log.info('Chat', `<${player.username}> executed command: ${msg}`);
            } else {
                log.info('Chat', `<${player.username}>: ${msg}`);
                let newname = player.username;
                if (player.username === "AlexMinecrafter") newname = '§d' + player.username + '§7';
                if (player.username === "developer") newname = '§4' + player.username + '§7';
                if (player.username === "kai") newname = '§b' + player.username + '§7';
                if (player.username === "LowQualityCoding") newname = '§a</>§f ' + player.username + '§7';
                if (player.username === "ZxCuh") newname = '§a' + player.username + '§7';
                if (player.username === "Marw-Programmer") newname = '§a' + player.username + '§7';
                if (player.username === "Hoofries") newname = '§1' + player.username + '§7';
                const chatName = isSuperOp(player)
                    ? `§7[§f${newname}§7]`
                    : `§7<§f${newname}§7>`;
                sendChatMessage(`${chatName} §f${msg}`);
            }
            break;
        }

        case 0x04: { 
            ensureReadable(buffer, offset, 25);
            if (Date.now() < (player.teleportGraceUntil || 0)) {
                break;
            }
            player.x = buffer.readDoubleBE(offset);
            player.y = buffer.readDoubleBE(offset + 8);
            player.z = buffer.readDoubleBE(offset + 16);
            player.onGround = buffer.readUInt8(offset + 24) === 1;
            broadcastMovement(player);
            checkAndSendChunks(player);
            checkPortalTravel(player);
            break;
        }

        case 0x05: { 
            ensureReadable(buffer, offset, 9);
            player.yaw = buffer.readFloatBE(offset);
            player.pitch = buffer.readFloatBE(offset + 4);
            player.onGround = buffer.readUInt8(offset + 8) === 1;
            broadcastMovement(player);
            break;
        }

        case 0x06: { 
            ensureReadable(buffer, offset, 33);
            if (Date.now() < (player.teleportGraceUntil || 0)) {
                break;
            }
            player.x = buffer.readDoubleBE(offset);
            player.y = buffer.readDoubleBE(offset + 8);
            player.z = buffer.readDoubleBE(offset + 16);
            player.yaw = buffer.readFloatBE(offset + 24);
            player.pitch = buffer.readFloatBE(offset + 28);
            player.onGround = buffer.readUInt8(offset + 32) === 1;
            broadcastMovement(player);
            checkAndSendChunks(player);
            checkPortalTravel(player);
            break;
        }

        case 0x07: { 
            handlePlayerDigging(player, buffer, offset);
            break;
        }

        case 0x08: { 
            handleBlockPlacement(player, buffer, offset);
            break;
        }

        case 0x0A: { 
            broadcastAnimation(player);
            break;
        }

        case 0x0B: { 
            const [entityId, eidBytes] = readVarInt(buffer, offset);
            ensureReadable(buffer, offset + eidBytes, 1);
            const state = buffer.readUInt8(offset + eidBytes);
            const [jumpBoost, boostBytes] = readVarInt(buffer, offset + eidBytes + 1);

            if (entityId === player.eid) {
                if (state === 0) { 
                    player.isSneaking = true;
                    broadcastEntityMetadata(player);
                } else if (state === 1) { 
                    player.isSneaking = false;
                    broadcastEntityMetadata(player);
                }
            }
            break;
        }

        case 0x09: { 
            handleDropItem(player, buffer, offset);
            break;
        }

        case 0x0D: { 
            handlePickupItem(player, buffer, offset);
            break;
        }

        case 0x0E: { 
            handleUpdateSignText(player, buffer, offset);
            break;
        }

        case RADIO_UPDATE_PACKET_ID: {
            ensureReadable(buffer, offset, 1);
            const kind = buffer.readUInt8(offset);
            offset += 1;

            if (kind === RADIO_SOURCE_BLOCK) {
                ensureReadable(buffer, offset, 4);
                const x = buffer.readInt32BE(offset);
                offset += 4;

                let y;
                let bytes;
                [y, bytes] = readVarInt(buffer, offset);
                y = y >>> 0;
                offset += bytes;

                ensureReadable(buffer, offset, 4);
                const z = buffer.readInt32BE(offset);
                offset += 4;

                const [station] = readString(buffer, offset);
                if (isRadioBlockAt(x, y, z, player.dimension ?? 0)) {
                    setBlockRadio(player, x, y, z, station);
                }
                break;
            }

            const [station] = readString(buffer, offset);
            setRadio(player, station);
            break;
        }

        case OFF_GRID_REQUEST_PACKET_ID: { 
            sendOffGridState(player);
            break;
        }

        case OFF_GRID_CELL_PACKET_ID: { 
            handleOffGridCellEdit(player, buffer, offset);
            break;
        }

        case OFF_GRID_BEARING_PACKET_ID: { 
            handleOffGridBearingPose(player, buffer, offset);
            break;
        }

        case OFF_GRID_BEARING_CELL_PACKET_ID: {
            handleOffGridBearingCell(player, buffer, offset);
            break;
        }

    }
}

function handleOffGridCellEdit(player, buffer, offset) {
    if (isSpectator(player)) {
        return;
    }

    ensureReadable(buffer, offset, 4);
    const x = buffer.readInt32BE(offset);
    offset += 4;

    let y;
    let bytes;
    [y, bytes] = readVarInt(buffer, offset);
    offset += bytes;

    ensureReadable(buffer, offset, 4);
    const z = buffer.readInt32BE(offset);
    offset += 4;

    let typeId;
    [typeId, bytes] = readVarInt(buffer, offset);
    typeId = typeId >>> 0;
    offset += bytes;

    ensureReadable(buffer, offset, 1);
    const data = buffer.readUInt8(offset);

    const result = applyOffGridCellEdit(x, y, z, typeId, data);
    if (!result.valid) {
        sendOffGridState(player);
        return;
    }
    if (!result.changed) {
        return;
    }

    broadcastOffGridCellEdit(x, y, z, typeId === 0 ? 0 : typeId, typeId === 0 ? 0 : data);
}

function handleOffGridBearingPose(player, buffer, offset) {
    if (isSpectator(player)) {
        return;
    }

    ensureReadable(buffer, offset, 4);
    const x = buffer.readInt32BE(offset);
    offset += 4;

    let y;
    let bytes;
    [y, bytes] = readVarInt(buffer, offset);
    y = y >>> 0;
    offset += bytes;

    ensureReadable(buffer, offset, 4);
    const z = buffer.readInt32BE(offset);
    offset += 4;

    ensureReadable(buffer, offset, 17);
    const axis = buffer.readUInt8(offset) & 3;
    const angle = buffer.readFloatBE(offset + 1);
    const pivot = {
        x: buffer.readFloatBE(offset + 5),
        y: buffer.readFloatBE(offset + 9),
        z: buffer.readFloatBE(offset + 13)
    };

    const block = Block.getById(getServerBlockAt(x, y, z));
    if (!block || typeof block.getBearingAttachment !== 'function') {
        return;
    }

    applyOffGridBearingPose(x, y, z, axis, angle, pivot, player);
}

function handleOffGridBearingCell(player, buffer, offset) {
    if (isSpectator(player)) {
        return;
    }

    setActiveDimension(player.dimension ?? 0);

    ensureReadable(buffer, offset, 4);
    const x = buffer.readInt32BE(offset);
    offset += 4;

    let y;
    let bytes;
    [y, bytes] = readVarInt(buffer, offset);
    y = y >>> 0;
    offset += bytes;

    ensureReadable(buffer, offset, 4);
    const z = buffer.readInt32BE(offset);
    offset += 4;

    ensureReadable(buffer, offset, 4);
    const cellX = buffer.readInt32BE(offset);
    offset += 4;

    let cellY;
    [cellY, bytes] = readVarInt(buffer, offset);
    cellY = cellY >>> 0;
    offset += bytes;

    ensureReadable(buffer, offset, 4);
    const cellZ = buffer.readInt32BE(offset);
    offset += 4;

    let typeId;
    [typeId, bytes] = readVarInt(buffer, offset);
    typeId = typeId >>> 0;
    offset += bytes;

    ensureReadable(buffer, offset, 1);
    const data = buffer.readUInt8(offset) & 0xF;

    const block = Block.getById(getServerBlockAt(x, y, z));
    if (!block || typeof block.getBearingAttachment !== 'function') {
        return;
    }

    if (applyOffGridBearingCell(x, y, z, cellX, cellY, cellZ, typeId, data)) {
        safeSaveWorld();
    }
}

setBlockActionEmitter((action, data) => emitBlockAction(action, data));

function getHeldItemId(player) {
    const inventory = player.inventory;
    if (!inventory) return 0;
    const slot = Number(inventory.selectedSlotIndex) || 0;
    return inventory.items?.[slot]?.typeId || 0;
}

function sendPlayerEquipment(target, player) {
    if (!target || target === player) return;
    if (!isEntityInRange(target, player)) return;

    target.ws.send(createEntityEquipmentPacket(player));
}

function broadcastPlayerEquipment(player) {
    if (!player || player.eid === null || player.eid === undefined) return;

    for (const other of getPlayers().values()) {
        if (other === player) continue;
        sendPlayerEquipment(other, player);
    }
}

function revertBlockForPlayer(player, x, y, z) {
    const blockId = getBlockAt(x, y, z) || 0;
    const metadata = getBlockMetadata(x, y, z) || 0;
    sendBlockChange(player.ws, x, y, z, (blockId << 4) | metadata);
}

function rejectPlacement(player, x, y, z) {
    revertBlockForPlayer(player, x, y, z);
    if (player.ws && player.ws.readyState === 1) {
        player.ws.send(JSON.stringify({ type: 'placeRejected', x, y, z }));
    }
}

function isInteractiveBlock(block) {
    return !!block &&
        typeof block.onMouseButton === 'function' &&
        block.onMouseButton !== Block.prototype.onMouseButton;
}

function isRadioBlockAt(x, y, z, dimension) {
    const block = Block.getById(getBlockAt(x, y, z, dimension) || 0);
    return !!block && block.name === 'radio';
}

function emitServerBlockAction(action, player, x, y, z, options = {}) {
    const world = getServerWorld();
    const targetBlockId = getBlockAt(x, y, z) || 0;
    const targetBlock = Block.getById(targetBlockId);
    const currentBlockId = options.currentBlockId ?? getHeldItemId(player);
    const currentBlock = Block.getById(currentBlockId);
    const clicked = options.clickedPos || { x, y, z };
    const clickedBlockId = getBlockAt(clicked.x, clicked.y, clicked.z) || 0;

    return emitBlockAction(action, {
        action,
        username: player.username,
        x, y, z,
        pos: { x, y, z },
        currentBlock,
        currentBlockId,
        targetBlock,
        targetBlockId,
        clickedBlock: Block.getById(clickedBlockId),
        clickedBlockId,
        clickedPos: { x: clicked.x, y: clicked.y, z: clicked.z },
        placePos: { x, y, z },
        face: options.face ?? null,
        metadata: options.metadata ?? (getBlockMetadata(x, y, z) || 0),
        world,
        minecraft: null
    });
}

function handlePlayerDigging(player, buffer, offset) {
    setActiveDimension(player.dimension ?? 0);
    ensureReadable(buffer, offset, 10);
    const status = buffer.readUInt8(offset); 
    const [x, y, z] = readPosition(buffer, offset + 1);
    const face = buffer.readUInt8(offset + 9);

    if (status === 2) {
        const blockId = 0; 
        const prevBlockId = getBlockAt(x, y, z);
        const serverWorld = getServerWorld();

        if (prevBlockId !== 0) {
            const breakAction = emitServerBlockAction('break', player, x, y, z, {
                face,
                metadata: getBlockMetadata(x, y, z) || 0
            });
            if (breakAction.canceled) {
                revertBlockForPlayer(player, x, y, z);
                return;
            }
        }

        addWorldChange(x, y, z, blockId);
        clearBlockRadio(player.dimension ?? 0, x, y, z);

        const removedRopes = removeRopesAt(player.dimension ?? 0, x, y, z);
        if (removedRopes.length > 0) {
            const ropePlayers = getPlayers();
            for (const rope of removedRopes) {
                const message = JSON.stringify({ type: 'rope:remove', id: rope.id });
                for (const p of ropePlayers.values()) {
                    if (p.ws.readyState === 1) {
                        p.ws.send(message);
                    }
                }
            }
        }

        deleteBlockInventory(`${x},${y},${z}`);

        const prevBlock = Block.getById(prevBlockId);
        if (prevBlock && prevBlock.onBlockRemoved) {
            try {
                prevBlock.onBlockRemoved(serverWorld, x, y, z);
            } catch (e) {
                log.error('Server', `onBlockRemoved error at ${x},${y},${z}: ${e.message}`);
            }
        }

        serverWorld.scheduleNeighborTicks(x, y, z);
        serverWorld.notifyNeighborBlockChange(x, y, z);

        safeSaveWorld();

        const players = getPlayers();
        const blockState = (blockId << 4) | 0; 
        for (const p of players.values()) {
            sendBlockChange(p.ws, x, y, z, blockState);
        }

        broadcastBlockEffect(player, x, y, z, prevBlockId, BLOCK_EFFECT_BREAK);

        broadcastAnimation(player);
    }
}

function handleUpdateSignText(player, buffer, offset) {
    ensureReadable(buffer, offset, 8);
    const [x, y, z] = readPosition(buffer, offset);
    const [rawText, textBytes] = readString(buffer, offset + 8);

    // TV blocks store a stream URL in the same slot. URLs are much longer
    // than sign lines and must not pass through the word filter, which would
    // corrupt random tokens.
    const block = Block.getById(getBlockAt(x, y, z));
    const isTv = !!block && block.id === BlockRegistry.TV?.id;
    const text = (isTv ? rawText : sanitizeText(rawText)).substring(0, isTv ? 4000 : 200);

    log.info('Server', `${isTv ? 'TV URL' : 'Sign text'} update: ${x},${y},${z} = "${text}"`);

    const blockKey = `${x},${y},${z}`;
    const existing = getBlockInventory(blockKey);
    if (existing && typeof existing === 'object' && existing.items === undefined) {
        // Keep other block data (TV ID, computer code, converter ID).
        existing.text = text;
        setBlockInventory(blockKey, existing);
    } else {
        setBlockInventory(blockKey, { text: text });
    }
    safeSaveWorld();

    const players = getPlayers();
    for (const p of players.values()) {
        if (p.ws.readyState === 1) {
            sendSignTextUpdate(p.ws, x, y, z, text);
        }
    }
}

function handleBlockPlacement(player, buffer, offset) {
    setActiveDimension(player.dimension ?? 0);
    ensureReadable(buffer, offset, 11);
    const [x, y, z] = readPosition(buffer, offset);
    const direction = buffer.readUInt8(offset + 8);

    const heldItemId = buffer.readInt16BE(offset + 9);

    let metadataOverride = -1;
    if (buffer.length > offset + 18) {
        const override = buffer.readUInt8(offset + 18);
        if (override !== 255) {
            metadataOverride = override & 0xF;
        }
    }

    if (direction === 255) {
        const serverWorld = getServerWorld();
        const heldBlock = heldItemId > 0 ? Block.getById(heldItemId) : null;

        const targetId = getBlockAt(x, y, z);

        if (heldItemId === 236) {
            const ignitionTarget = Block.getById(targetId);
            if (ignitionTarget && typeof ignitionTarget.ignite === 'function') {
                const interactAction = emitServerBlockAction('interact', player, x, y, z, {
                    currentBlockId: heldItemId,
                    face: direction
                });
                if (interactAction.canceled) {
                    revertBlockForPlayer(player, x, y, z);
                    return;
                }

                try {
                    ignitionTarget.onMouseButton(serverWorld, x, y, z, 2, heldItemId);
                } catch (e) {
                    log.error('Server', `onMouseButton error at ${x},${y},${z}: ${e.message}`);
                }
                return;
            }

            if (lightPortal(player, x, y, z)) {
                return;
            }

            const fireBlock = BlockRegistry.FIRE;
            if (fireBlock && metadataOverride >= 0 && metadataOverride <= 5) {
                const offsets = [
                    [0, -1, 0], [0, 1, 0], [0, 0, -1],
                    [0, 0, 1], [-1, 0, 0], [1, 0, 0]
                ];
                const offset = offsets[metadataOverride];
                const placeX = x + offset[0];
                const placeY = y + offset[1];
                const placeZ = z + offset[2];

                if (placeY > 0 && placeY < 256) {
                    const existingId = getBlockAt(placeX, placeY, placeZ);
                    const existingBlock = existingId !== 0 ? Block.getById(existingId) : null;
                    const replaceable = existingId === 0
                        || (existingBlock && typeof existingBlock.isReplaceable === 'function'
                            && existingBlock.isReplaceable(serverWorld, placeX, placeY, placeZ));

                    if (replaceable && (typeof fireBlock.canPlaceAt !== 'function'
                        || fireBlock.canPlaceAt(serverWorld, placeX, placeY, placeZ, metadataOverride))) {
                        const placeAction = emitServerBlockAction('place', player, placeX, placeY, placeZ, {
                            currentBlockId: fireBlock.id,
                            face: metadataOverride,
                            clickedPos: { x, y, z },
                            metadata: 0
                        });

                        if (!placeAction.canceled) {
                            addWorldChange(placeX, placeY, placeZ, fireBlock.id, 0);

                            if (typeof fireBlock.onBlockAdded === 'function') {
                                try {
                                    fireBlock.onBlockAdded(serverWorld, placeX, placeY, placeZ);
                                } catch (e) {
                                    log.error('Server', `onBlockAdded error at ${placeX},${placeY},${placeZ}: ${e.message}`);
                                }
                            }
                            if (typeof fireBlock.onBlockTick === 'function') {
                                serverWorld.scheduleBlockTick(placeX, placeY, placeZ, fireBlock.tickRate || 30);
                            }
                            serverWorld.scheduleNeighborTicks(placeX, placeY, placeZ);
                            serverWorld.notifyNeighborBlockChange(placeX, placeY, placeZ);
                            safeSaveWorld();

                            const blockState = (fireBlock.id << 4);
                            for (const p of getPlayers().values()) {
                                if (p.ws?.readyState === 1) {
                                    sendBlockChange(p.ws, placeX, placeY, placeZ, blockState);
                                }
                            }
                            broadcastBlockEffect(player, placeX, placeY, placeZ, fireBlock.id, BLOCK_EFFECT_PLACE);
                        }
                    }
                }
            }
            return;
        }

        if ((heldBlock?.isPavementSlope === true || heldBlock?.isSnowLayer === true) && targetId === heldItemId) {
            const layerData = (getBlockMetadata(x, y, z) || 0) & 7;
            if (layerData < 7) {
                const placeAction = emitServerBlockAction('place', player, x, y, z, {
                    currentBlockId: heldItemId,
                    face: direction,
                    metadata: layerData
                });
                if (placeAction.canceled) {
                    rejectPlacement(player, x, y, z);
                    return;
                }

                addWorldChange(x, y, z, targetId, layerData + 1);
                safeSaveWorld();
                const blockState = (targetId << 4) | (layerData + 1);
                for (const p of getPlayers().values()) {
                    sendBlockChange(p.ws, x, y, z, blockState);
                }

                broadcastBlockEffect(player, x, y, z, heldItemId, BLOCK_EFFECT_PLACE);
            }
            return;
        }

        if (heldBlock && typeof heldBlock.onUseOnBlockServer === 'function') {
            const interactAction = emitServerBlockAction('interact', player, x, y, z, {
                currentBlockId: heldItemId,
                face: direction
            });
            if (interactAction.canceled) {
                revertBlockForPlayer(player, x, y, z);
                return;
            }

            let used = false;
            try {
                used = heldBlock.onUseOnBlockServer(serverWorld, x, y, z, player) === true;
            } catch (e) {
                log.error('Server', `onUseOnBlockServer error at ${x},${y},${z}: ${e.message}`);
            }
            if (used) {
                return;
            }
        }

        const targetBlock = Block.getById(targetId);
        const blockHeldItemId = heldItemId < 0 ? getHeldItemId(player) : heldItemId;
        if (!player.isSneaking && isInteractiveBlock(targetBlock)) {
            const interactAction = emitServerBlockAction('interact', player, x, y, z, {
                currentBlockId: blockHeldItemId,
                face: direction
            });
            if (interactAction.canceled) {
                revertBlockForPlayer(player, x, y, z);
                return;
            }

            try {
                const clickFace = metadataOverride >= 0 ? metadataOverride : 2;
                const interacted = targetBlock.onMouseButton(serverWorld, x, y, z, 2, blockHeldItemId, clickFace, player);

                if (interacted === true && typeof targetBlock.getInteractSound === 'function'
                    && targetBlock.getInteractSound(serverWorld, x, y, z)) {
                    broadcastBlockEffect(player, x, y, z, targetId, BLOCK_EFFECT_INTERACT);
                }
            } catch (e) {
                log.error('Server', `onMouseButton error at ${x},${y},${z}: ${e.message}`);
            }
        }
        return;
    }

    if (direction !== 255) {
        const dx = [0, 0, 0, 0, -1, 1][direction];
        const dy = [-1, 1, 0, 0, 0, 0][direction];
        const dz = [0, 0, -1, 1, 0, 0][direction];

        const placeX = x + dx;
        const placeY = y + dy;
        const placeZ = z + dz;

        if (placeY < 0) {
            return;
        }

        const heldBlock = heldItemId > 0 ? Block.getById(heldItemId) : null;
        const serverWorld = getServerWorld();

        const placedBoxes = heldBlock ? Block.getPlacedCollisionBoxes(
            serverWorld, heldBlock, placeX, placeY, placeZ, direction,
            player.yaw ?? player.rotationYaw ?? 0,
            metadataOverride >= 0 ? metadataOverride : null
        ) : [];

        if (placedBoxes.length > 0) {
            const players = getPlayers();
            for (const p of players.values()) {
                const playerMinX = p.x - 0.3;
                const playerMaxX = p.x + 0.3;
                const playerMinY = p.y;
                const playerMaxY = p.y + 1.8;
                const playerMinZ = p.z - 0.3;
                const playerMaxZ = p.z + 0.3;

                for (const box of placedBoxes) {
                    if (box.minX < playerMaxX && box.maxX > playerMinX &&
                        box.minY < playerMaxY && box.maxY > playerMinY &&
                        box.minZ < playerMaxZ && box.maxZ > playerMinZ) {
                        rejectPlacement(player, placeX, placeY, placeZ);
                        return;
                    }
                }
            }
        }

        if (heldBlock === null || (typeof heldBlock.isItem === 'function' && heldBlock.isItem())) {
            return;
        }
        const blockId = heldItemId;

        const existingId = getBlockAt(placeX, placeY, placeZ);
        if (existingId !== 0) {
            const existingBlock = Block.getById(existingId);
            const newBlock = heldItemId > 0 ? Block.getById(heldItemId) : null;
            const replaceable = !!existingBlock && typeof existingBlock.isReplaceable === 'function'
                && existingBlock.isReplaceable(serverWorld, placeX, placeY, placeZ);
            const liquidInto = isLiquidBlockId(existingId)
                && !!newBlock && typeof newBlock.isLiquid === 'function' && newBlock.isLiquid();

            const laysPavement = heldBlock.isPavement === true || heldBlock.isPavementSlope === true;

            if ((!replaceable || liquidInto) && !laysPavement) {
                rejectPlacement(player, placeX, placeY, placeZ);
                return;
            }
        }

        if (direction === 1 && existingId === 0 && getBlockAt(x, y, z) === blockId
            && heldBlock.isBluestoneDust === true) {
            rejectPlacement(player, placeX, placeY, placeZ);
            return;
        }

        if (typeof heldBlock.canPlaceAt === 'function' &&
            !heldBlock.canPlaceAt(serverWorld, placeX, placeY, placeZ, direction)) {
            rejectPlacement(player, placeX, placeY, placeZ);
            return;
        }

        const placeAction = emitServerBlockAction('place', player, placeX, placeY, placeZ, {
            currentBlockId: blockId,
            face: direction,
            clickedPos: { x, y, z },
            metadata: getBlockMetadata(placeX, placeY, placeZ) || 0
        });
        if (placeAction.canceled) {
            rejectPlacement(player, placeX, placeY, placeZ);
            return;
        }

        const heldBlockForMeta = Block.getById(blockId);
        let metadata = 0;
        if (metadataOverride >= 0) {
            metadata = metadataOverride;
        } else if (heldBlockForMeta && typeof heldBlockForMeta.getPlacementMetadata === 'function') {
            metadata = heldBlockForMeta.getPlacementMetadata(
                serverWorld,
                placeX, placeY, placeZ,
                direction,
                player.yaw ?? player.rotationYaw ?? 0,
                player
            ) || 0;
        }

        addWorldChange(placeX, placeY, placeZ, blockId, metadata);
        clearBlockRadio(player.dimension ?? 0, placeX, placeY, placeZ);

        const placedBlock = Block.getById(blockId);

        let doorTop = null;
        if (placedBlock && placedBlock.doorTopId !== undefined
            && blockId === placedBlock.doorBottomId) {
            const topY = placeY + 1;
            const aboveId = getBlockAt(placeX, topY, placeZ);
            const aboveBlock = Block.getById(aboveId);
            const aboveFree = aboveId === 0
                || (aboveBlock && typeof aboveBlock.isReplaceable === 'function'
                    && aboveBlock.isReplaceable(serverWorld, placeX, topY, placeZ));
            if (aboveFree) {
                addWorldChange(placeX, topY, placeZ, placedBlock.doorTopId, metadata);
                doorTop = [placeX, topY, placeZ];
            }
        }

        let bedHead = null;
        if (placedBlock && placedBlock.bedFootId !== undefined && blockId === placedBlock.bedFootId) {
            const bedOffsets = [[0, 1], [-1, 0], [0, -1], [1, 0]];
            const [bedDx, bedDz] = bedOffsets[metadata & 3];
            const bedHeadX = placeX + bedDx;
            const bedHeadZ = placeZ + bedDz;
            if (getBlockAt(bedHeadX, placeY, bedHeadZ) === 0) {
                addWorldChange(bedHeadX, placeY, bedHeadZ, placedBlock.bedHeadId, metadata);
                bedHead = [bedHeadX, placeY, bedHeadZ];
            }
        }

        if (placedBlock && typeof placedBlock.onBlockAdded === 'function') {
            try {
                placedBlock.onBlockAdded(serverWorld, placeX, placeY, placeZ);
            } catch (e) {
                log.error('Server', `onBlockAdded error at ${placeX},${placeY},${placeZ}: ${e.message}`);
            }
        }
        if (placedBlock && typeof placedBlock.onBlockTick === 'function') {
            serverWorld.scheduleBlockTick(placeX, placeY, placeZ, 3);
        }
        serverWorld.scheduleNeighborTicks(placeX, placeY, placeZ);
        serverWorld.notifyNeighborBlockChange(placeX, placeY, placeZ);

        safeSaveWorld();

        const finalBlockState = (getBlockAt(placeX, placeY, placeZ) << 4)
            | (getBlockMetadata(placeX, placeY, placeZ) & 0xF);
        const blockStates = [[placeX, placeY, placeZ, finalBlockState]];
        if (bedHead) {
            blockStates.push([bedHead[0], bedHead[1], bedHead[2], (placedBlock.bedHeadId << 4) | metadata]);
        }
        if (doorTop) {
            blockStates.push([doorTop[0], doorTop[1], doorTop[2], (placedBlock.doorTopId << 4) | metadata]);
        }
        const recipients = getPlayers();
        for (const [bx, by, bz, state] of blockStates) {
            for (const p of recipients.values()) {
                sendBlockChange(p.ws, bx, by, bz, state);
            }
        }

        broadcastBlockEffect(player, placeX, placeY, placeZ, blockId, BLOCK_EFFECT_PLACE);

        broadcastAnimation(player);
    }
}

function broadcastMovement(player) {
    const packet = createEntityTeleportPacket(player);
    const players = getPlayers();
    for (const [eid, p] of players) {
        if (eid === player.eid) continue;
        if (!canSee(p, player)) continue;
        if (!isEntityInRange(p, player)) continue;
        p.ws.send(packet);
    }
}

function broadcastEntityMetadata(player) {
    const packet = createEntityMetadataPacket(player);
    const players = getPlayers();
    for (const [eid, p] of players) {
        if (eid === player.eid) continue;
        if (!canSee(p, player)) continue;
        if (!isEntityInRange(p, player)) continue;
        p.ws.send(packet);
    }
}

const BLOCK_EFFECT_RANGE = 8;

function broadcastBlockEffect(source, x, y, z, blockId, action) {
    if (!blockId) return;

    const packet = createBlockEffectPacket(x, y, z, blockId, action);
    const centerX = x + 0.5;
    const centerY = y + 0.5;
    const centerZ = z + 0.5;
    const maxDistanceSq = BLOCK_EFFECT_RANGE * BLOCK_EFFECT_RANGE;

    for (const p of getPlayers().values()) {
        if (p === source || p.ws?.readyState !== 1) continue;
        if ((p.dimension ?? 0) !== (source.dimension ?? 0)) continue;

        const dx = p.x - centerX;
        const dy = p.y - centerY;
        const dz = p.z - centerZ;
        if (dx * dx + dy * dy + dz * dz > maxDistanceSq) continue;

        p.ws.send(packet);
    }
}

function broadcastAnimation(player) {
    const packet = createAnimationPacket(player);
    const players = getPlayers();
    for (const [eid, p] of players) {
        if (eid === player.eid) continue;
        if (!canSee(p, player)) continue;
        if (!isEntityInRange(p, player)) continue;
        p.ws.send(packet);
    }
}

function handleDropItem(player, buffer, offset) {
    ensureReadable(buffer, offset, 15);
    const blockId = buffer.readInt16BE(offset);

    const spawnX = buffer.readInt32BE(offset + 2) + 0.5;
    const spawnY = buffer.readInt32BE(offset + 6) + 0.5;
    const spawnZ = buffer.readInt32BE(offset + 10) + 0.5;

    const hasPickupDelay = buffer.readUInt8(offset + 14) === 1;

    let motionX = (Math.random() - 0.5) * 0.15;
    let motionY = 0.2;
    let motionZ = (Math.random() - 0.5) * 0.15;

    if (buffer.length >= offset + 21) {
        const tossedX = buffer.readInt16BE(offset + 15) / 8000;
        const tossedY = buffer.readInt16BE(offset + 17) / 8000;
        const tossedZ = buffer.readInt16BE(offset + 19) / 8000;
        if (tossedX !== 0 || tossedY !== 0 || tossedZ !== 0) {
            motionX = tossedX;
            motionY = tossedY;
            motionZ = tossedZ;
        }
    }

    const entity = addItemEntity(blockId, spawnX, spawnY, spawnZ, motionX, motionY, motionZ, player.eid, hasPickupDelay);

    const packet = createSpawnObjectPacket(entity);
    const players = getPlayers();
    for (const p of players.values()) {
        if ((p.dimension ?? 0) !== (player.dimension ?? 0)) continue;
        if (!isEntityInRange(p, entity)) continue;
        p.ws.send(packet);
    }
}

function handlePickupItem(player, buffer, offset) {
    const [entityId, eidBytes] = readVarInt(buffer, offset);

    const entity = getItemEntity(entityId);
    if (!entity) return;

    removeItemEntity(entityId);

    const destroyPacket = createDestroyEntityPacket(entityId);
    const players = getPlayers();
    for (const p of players.values()) {
        if ((p.dimension ?? 0) !== (player.dimension ?? 0)) continue;
        if (!isEntityInRange(p, entity)) continue;
        p.ws.send(destroyPacket);
    }
}

const PORTAL_ID = 356;
const BOB_PORTAL_ID = 417;
const ISLAND_PORTAL_ID = 645;
const OBSIDIAN_ID = 256;
const BOB_FRAME_ID = 416;
const GLOWSTONE_ID = 355;
const PORTAL_COOLDOWN_MS = 3000;

const PORTAL_GRACE_MS = 750;

const PORTAL_FRAMES = [
    { frameId: OBSIDIAN_ID, portalId: PORTAL_ID },
    { frameId: BOB_FRAME_ID, portalId: BOB_PORTAL_ID },
    { frameId: GLOWSTONE_ID, portalId: ISLAND_PORTAL_ID }
];

function broadcastBlockToDimension(dimension, x, y, z, blockId, metadata) {
    for (const other of getPlayers().values()) {
        if ((other.dimension ?? 0) !== dimension || other.ws?.readyState !== 1) continue;
        sendBlockChange(other.ws, x, y, z, (blockId << 4) | (metadata & 0xF));
    }
}

function lightPortal(player, x, y, z) {
    const dimension = player.dimension ?? 0;

    for (const frame of PORTAL_FRAMES) {
        if (tryLightPortal(dimension, frame.frameId, frame.portalId, x, y, z)) {
            return true;
        }
    }

    return false;
}

function tryLightPortal(dimension, frameId, portalId, x, y, z) {
    const isFrame = (bx, by, bz) => getBlockAt(bx, by, bz, dimension) === frameId;
    const isOpen = (bx, by, bz) => {
        const id = getBlockAt(bx, by, bz, dimension);
        return id === 0 || id === portalId;
    };

    for (const [dx, dz] of [[1, 0], [0, 1]]) {
        for (let ox = -1; ox <= 2; ox++) {
            for (let oy = -1; oy <= 3; oy++) {
                const bx = x - ox * dx;
                const by = y - oy;
                const bz = z - ox * dz;

                let valid = true;
                for (let i = 0; i < 2 && valid; i++) {
                    for (let j = 0; j < 3; j++) {
                        if (!isOpen(bx + i * dx, by + j, bz + i * dz)) {
                            valid = false;
                            break;
                        }
                    }
                }
                if (!valid) continue;

                for (let i = -1; i <= 2 && valid; i++) {
                    if (!isFrame(bx + i * dx, by - 1, bz + i * dz)
                        || !isFrame(bx + i * dx, by + 3, bz + i * dz)) {
                        valid = false;
                    }
                }
                for (let j = 0; j < 3 && valid; j++) {
                    if (!isFrame(bx - dx, by + j, bz - dz)
                        || !isFrame(bx + 2 * dx, by + j, bz + 2 * dz)) {
                        valid = false;
                    }
                }
                if (!valid) continue;

                const portalData = dx === 0 ? 1 : 0;
                for (let i = 0; i < 2; i++) {
                    for (let j = 0; j < 3; j++) {
                        addWorldChange(bx + i * dx, by + j, bz + i * dz, portalId, portalData, dimension);
                        broadcastBlockToDimension(dimension, bx + i * dx, by + j, bz + i * dz, portalId, portalData);
                    }
                }
                return true;
            }
        }
    }

    return false;
}

function checkPortalTravel(player) {
    const dimension = player.dimension ?? 0;

    if (dimension === ISLANDS_DIMENSION && player.y < 0) {
        teleportFromIslandFall(player);
        return;
    }

    if (Date.now() < (player.portalCooldown || 0)) return;

    const px = Math.floor(player.x);
    const py = Math.floor(player.y);
    const pz = Math.floor(player.z);

    const feetId = getBlockAt(px, py, pz, dimension);
    const headId = getBlockAt(px, py + 1, pz, dimension);
    const inPortal = feetId === PORTAL_ID || headId === PORTAL_ID
        || feetId === BOB_PORTAL_ID || headId === BOB_PORTAL_ID
        || feetId === ISLAND_PORTAL_ID || headId === ISLAND_PORTAL_ID;

    if (!inPortal) {
        player.portalArmed = true;
        return;
    }

    if (player.portalArmed === false) {
        return;
    }

    const portalId = feetId === ISLAND_PORTAL_ID || headId === ISLAND_PORTAL_ID
        ? ISLAND_PORTAL_ID
        : feetId === BOB_PORTAL_ID || headId === BOB_PORTAL_ID
            ? BOB_PORTAL_ID
            : PORTAL_ID;

    const targetDimension = dimension !== 0
        ? 0
        : portalId === ISLAND_PORTAL_ID ? ISLANDS_DIMENSION
            : portalId === BOB_PORTAL_ID ? BOB_DIMENSION : NETHER_DIMENSION;

    travelToDimension(player, targetDimension);
}

function travelToDimension(player, targetDimension) {
    if ((player.dimension ?? 0) === targetDimension) return;

    clearRadio(player);

    const fromDimension = player.dimension ?? 0;
    const scale = targetDimension === NETHER_DIMENSION ? 1 / 8
        : fromDimension === NETHER_DIMENSION ? 8 : 1;
    const tx = Math.floor(player.x * scale);
    const tz = Math.floor(player.z * scale);
    const ty = targetDimension === ISLANDS_DIMENSION
        ? findIslandArrivalY(tx, tz)
        : Math.max(4, Math.min(Math.floor(player.y), targetDimension === NETHER_DIMENSION ? 100 : 200));

    const targetPortalId = targetDimension === ISLANDS_DIMENSION
        ? ISLAND_PORTAL_ID
        : targetDimension === BOB_DIMENSION ? BOB_PORTAL_ID : PORTAL_ID;
    const targetFrameId = targetDimension === ISLANDS_DIMENSION
        ? GLOWSTONE_ID
        : targetDimension === BOB_DIMENSION ? BOB_FRAME_ID : OBSIDIAN_ID;

    const left = tx - 1;
    const right = tx + 2;
    const bottom = ty - 1;
    const top = ty + 3;

    for (let x = left; x <= right; x++) {
        for (let z = tz; z <= tz + 2; z++) {
            for (let y = ty; y <= top; y++) {
                addWorldChange(x, y, z, 0, 0, targetDimension);
            }
            addWorldChange(x, bottom, z, targetFrameId, 0, targetDimension);
        }
    }

    for (let x = left; x <= right; x++) {
        addWorldChange(x, top, tz, targetFrameId, 0, targetDimension);
    }
    for (let y = ty; y <= ty + 2; y++) {
        addWorldChange(left, y, tz, targetFrameId, 0, targetDimension);
        addWorldChange(right, y, tz, targetFrameId, 0, targetDimension);
    }

    for (let x = tx; x <= tx + 1; x++) {
        for (let y = ty; y <= ty + 2; y++) {
            addWorldChange(x, y, tz, targetPortalId, 0, targetDimension);
        }
    }

    player.dimension = targetDimension;
    player.x = tx + 0.5;
    player.y = ty;
    player.z = tz + 2.5;
    player.onGround = false;
    player.portalCooldown = Date.now() + PORTAL_COOLDOWN_MS;
    player.portalArmed = false;
    player.teleportGraceUntil = Date.now() + PORTAL_GRACE_MS;

    finishDimensionChange(player, targetDimension);
}

function findIslandArrivalY(tx, tz) {
    for (let y = 140; y >= 20; y--) {
        if (getBlockAt(tx, y, tz, ISLANDS_DIMENSION) !== 0) {
            return y + 1;
        }
    }
    return 66;
}

function finishDimensionChange(player, targetDimension) {
    playerChunks.set(player.eid, new Set());
    savePlayerData(player);

    if (player.ws.readyState === 1) {
        player.ws.send(JSON.stringify({
            type: 'dimension',
            dimension: targetDimension,
            worldType: getDimensionType(targetDimension)
        }));
    }

    sendWorldInfo(player);
    checkAndSendChunks(player);
    sendSpawnPosition(player);
    sendPlayerPositionLook(player);

    sendRadioStates(player);

    {
        const teleportPacket = createEntityTeleportPacket(player);
        for (const p of getPlayers().values()) {
            if (p === player || !isEntityInRange(p, player)) continue;
            p.ws.send(teleportPacket);
        }
    }
}

function teleportFromIslandFall(player) {
    clearRadio(player);
    player.dimension = 0;
    player.y = 193;
    player.onGround = false;
    player.portalCooldown = Date.now() + PORTAL_COOLDOWN_MS;
    player.portalArmed = false;
    player.teleportGraceUntil = Date.now() + PORTAL_GRACE_MS;
    finishDimensionChange(player, 0);
}

function seedGeneratedLiquids(player, playerChunkX, playerChunkZ) {
    if (!player.generatedLiquidChunks) {
        player.generatedLiquidChunks = new Set();
    }
    const waterId = BlockRegistry.WATER.getId();
    const lavaId = BlockRegistry.LAVA.getId();
    const serverWorld = getServerWorld();
    const radius = 2;

    for (let cx = playerChunkX - radius; cx <= playerChunkX + radius; cx++) {
        for (let cz = playerChunkZ - radius; cz <= playerChunkZ + radius; cz++) {
            const key = `${cx},${cz}`;
            if (player.generatedLiquidChunks.has(key)) continue;
            player.generatedLiquidChunks.add(key);

            const blocks = getGeneratedBaseColumn(cx, cz);
            if (!blocks) continue;

            for (let y = 1; y < 160; y++) {
                for (let lz = 0; lz < 16; lz++) {
                    for (let lx = 0; lx < 16; lx++) {
                        const index = (y << 8) | (lz << 4) | lx;
                        const id = blocks[index];
                        if (id !== waterId && id !== lavaId) continue;

                        let open = false;
                        if (y > 1 && blocks[index - 256] === 0) open = true;
                        else if (lx > 0 && blocks[index - 1] === 0) open = true;
                        else if (lx < 15 && blocks[index + 1] === 0) open = true;
                        else if (lz > 0 && blocks[index - 16] === 0) open = true;
                        else if (lz < 15 && blocks[index + 16] === 0) open = true;
                        if (!open) continue;

                        const block = Block.getById(id);
                        serverWorld.scheduleBlockTick(
                            cx * 16 + lx, y, cz * 16 + lz,
                            block && block.tickRate ? block.tickRate : 5
                        );
                    }
                }
            }
        }
    }
}

function checkAndSendChunks(player) {
    const renderDistance = 5;
    const dimension = player.dimension ?? 0;
    const playerChunkX = Math.floor(player.x / 16);
    const playerChunkZ = Math.floor(player.z / 16);

    const sentChunks = playerChunks.get(player.eid) || new Set();

    const keepDistance = renderDistance + 2;
    for (const chunkKey of sentChunks) {
        const [cx, cz] = chunkKey.split(',').map(Number);
        if (Math.abs(cx - playerChunkX) > keepDistance || Math.abs(cz - playerChunkZ) > keepDistance) {
            unloadChunk(player, cx, cz);
            sentChunks.delete(chunkKey);
        }
    }

    if (announceClientTerrain(player) !== null) {
        if (dimension === 0) {
            seedGeneratedLiquids(player, playerChunkX, playerChunkZ);
        }
        const store = getDimensionStore(dimension);

        for (let cx = playerChunkX - renderDistance; cx <= playerChunkX + renderDistance; cx++) {
            for (let cz = playerChunkZ - renderDistance; cz <= playerChunkZ + renderDistance; cz++) {
                const chunkKey = `${cx},${cz}`;
                if (sentChunks.has(chunkKey) || !store.hasChunk(cx, cz)) {
                    continue;
                }

                sendSingleChunk(player, cx, cz, dimension);
                sentChunks.add(chunkKey);
            }
        }

        playerChunks.set(player.eid, sentChunks);
        return;
    }

    for (let cx = playerChunkX - renderDistance; cx <= playerChunkX + renderDistance; cx++) {
        for (let cz = playerChunkZ - renderDistance; cz <= playerChunkZ + renderDistance; cz++) {
            const chunkKey = `${cx},${cz}`;
            if (!sentChunks.has(chunkKey)) {
                sendSingleChunk(player, cx, cz, dimension);
                sentChunks.add(chunkKey);
            }
        }
    }

    playerChunks.set(player.eid, sentChunks);
}

function cleanupPlayerChunks(eid) {
    playerChunks.delete(eid);
}

function respawnPlayer(player) {
    const spawn = getSpawnPosition(player.dimension ?? 0);

    player.x = spawn.x;
    player.y = spawn.y;
    player.z = spawn.z;
    player.yaw = 0.0;
    player.pitch = 0.0;
    player.onGround = false;
    player.health = 20;
    player.isFlying = false;
    savePlayerData(player);

    const sentChunks = new Set();
    if (announceClientTerrain(player) === null) {
        for (let cx = -2; cx <= 2; cx++) {
            for (let cz = -2; cz <= 2; cz++) {
                sentChunks.add(`${cx},${cz}`);
            }
        }
    }
    playerChunks.set(player.eid, sentChunks);

    if (player.ws.readyState === 1) {
        player.ws.send(JSON.stringify({
            type: 'respawn',
            x: player.x,
            y: player.y,
            z: player.z,
            yaw: player.yaw,
            pitch: player.pitch,
            health: player.health,
            gamemode: player.gamemode,
            flying: !!player.isFlying
        }));
    }

    sendChunks(player);
    checkAndSendChunks(player);
    sendSpawnPosition(player);

    {
        const teleportPacket = createEntityTeleportPacket(player);
        for (const p of getPlayers().values()) {
            if (p === player || !isEntityInRange(p, player)) continue;
            p.ws.send(teleportPacket);
        }
    }
}

function handleMoverMuttBlock(player, message) {
    if (!player || typeof player.username !== 'string') return;
    if (typeof player.health === 'number' && player.health <= 0) return;
    if (config.allowMobGriefing === false) return;

    setActiveDimension(player.dimension ?? 0);

    const x = Math.floor(Number(message.x));
    const y = Math.floor(Number(message.y));
    const z = Math.floor(Number(message.z));
    const blockId = Math.floor(Number(message.blockId));
    const rawMetadata = Math.floor(Number(message.metadata));

    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    if (y < 0 || y > 255) return;
    if (!Number.isFinite(blockId) || blockId < 0 || blockId > 4095) return;

    if (Math.abs(player.x - (x + 0.5)) > 32 || Math.abs(player.y - y) > 32 || Math.abs(player.z - (z + 0.5)) > 32) return;

    const metadata = Number.isFinite(rawMetadata) && rawMetadata >= 0 ? Math.min(rawMetadata, 15) : 0;
    const serverWorld = getServerWorld();
    const currentId = serverWorld.getBlockAt(x, y, z);
    const currentBlock = Block.getById(currentId);

    if (blockId === 0) {
        if (currentId === 0 || currentBlock === null) return;
        if (typeof currentBlock.getHardness === 'function' && currentBlock.getHardness() < 0) return;
    } else {
        const block = Block.getById(blockId);
        if (block === null || block === undefined) return;
        if (typeof block.getHardness === 'function' && block.getHardness() < 0) return;

        const replaceable = currentId === 0
            || (currentBlock && typeof currentBlock.isReplaceable === 'function' && currentBlock.isReplaceable(serverWorld, x, y, z));
        if (!replaceable) return;
    }

    serverWorld.setBlockAt(x, y, z, blockId, metadata);
    safeSaveWorld();
}

function handlePushBlock(player, message) {
    if (!player || typeof player.username !== 'string') return;
    if (typeof player.health === 'number' && player.health <= 0) return;

    setActiveDimension(player.dimension ?? 0);

    const x = Math.floor(Number(message.x));
    const y = Math.floor(Number(message.y));
    const z = Math.floor(Number(message.z));

    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    if (y < 0) return;

    const dx = Math.sign(Number(message.dx) || 0);
    const dz = Math.sign(Number(message.dz) || 0);
    if (Math.abs(dx) + Math.abs(dz) !== 1) return;

    if (Math.abs(player.x - (x + 0.5)) > 3 || Math.abs(player.z - (z + 0.5)) > 3) return;
    if (Math.abs(player.y - y) > 3) return;

    const serverWorld = getServerWorld();
    const block = Block.getById(serverWorld.getBlockAt(x, y, z));
    if (block === null || typeof block.onPushedByEntity !== 'function') return;

    try {
        block.onPushedByEntity(serverWorld, x, y, z, dx, dz);
    } catch (e) {
        log.error('Server', `Failed to push block at ${x},${y},${z}: ${e.message}`);
    }
}

export {
    handlePacket,
    handlePushBlock,
    handleMoverMuttBlock,
    cleanupPlayerChunks,
    respawnPlayer,
    safeSaveWorld,
    flushSaveWorld,
    broadcastPlayerEquipment,
    lightPortal,
    emitServerBlockAction
};
