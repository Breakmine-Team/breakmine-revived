import { initWorld, saveWorld, getSubChunkStore, loadCurrentWorld, getWorldTime, setWorldTime, tickWorldTime, setBlockInventory, getBlockInventories, getCurrentWorldName, setActiveDimension, getBlockAt } from './world.js';
import { tickAllFurnaces, broadcastFurnaceChanges } from './Furnace.js';
import { sendTimeUpdate, sendWeatherUpdate, sendChatMessage, sendPlayerListEntry } from './packets.js';
import { handlePacket, handlePushBlock, cleanupPlayerChunks, respawnPlayer, safeSaveWorld, flushSaveWorld, broadcastPlayerEquipment, emitServerBlockAction } from './handlers.js';
import { tickWeather, getWeatherVersion, getWeatherState } from './weather.js';
import { tickMobSpawning } from './mobs.js';
import { addPlayer, removePlayer, getPlayerCount, getPlayers, savePlayerData, normalizeInventoryState } from './players.js';
import { clearRadio } from './radios.js';
import Logger from './logger.js';
import { BlockRegistry } from '../client/world/block/BlockRegistry.js';
import { handleModMessage, loadServerSideMods } from './ServerModLoader.js';
import { getRagdoll, listRagdolls, removeRagdoll, setRagdollOwner, storeRagdoll, isRagdollReportSuppressed } from './ragdolls.js';
import { getContraption, listContraptions, removeContraption, setContraptionOwner, storeContraption, storeContraptionPose, updateContraptionPose, applyCellEdits as applyContraptionCellEdits, isContraptionReportSuppressed } from './contraptions.js';
import { handleStructurePaste } from './structurePaste.js';
import { setPaintTint, getPaintTint, listPaintTints } from './paintTints.js';
import Rope from '../util/Rope.js';
import { addRope, getRope, removeRope, listRopes } from './ropes.js';
import { storeCart, getCart, removeCart, listCarts } from './carts.js';
import getServerWorld from './World.js';
import config from './config.js';
import * as protocol from './protocol.js';

const log = Logger;

let tickInterval = null;
let autosaveInterval = null;
let playerSaveInterval = null;
let latencyInterval = null;
let started = false;
let paused = false;
let lastWeatherVersion = -1;

const MAX_CAPE_DATA_URL_LENGTH = 512 * 1024;

// Paint is stored by the server so it survives a restart and every player sees
// the same colors. The client that painted already shows the color, so the
// echo also corrects it if the two disagreed.
function broadcastPaint(entry) {
    const message = JSON.stringify({
        type: 'paint',
        dimension: entry.dimension,
        x: entry.x,
        y: entry.y,
        z: entry.z,
        color: entry.color
    });
    for (const peer of getPlayers().values()) {
        if (peer.ws && peer.ws.readyState === 1) {
            peer.ws.send(message);
        }
    }
}

function sendPaintTints(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;
    target.ws.send(JSON.stringify({ type: 'paintTints', tints: listPaintTints() }));
}

function handlePaintMessage(player, payload) {
    if (!player || player.eid == null) return;

    const x = Math.trunc(Number(payload.x));
    const y = Math.trunc(Number(payload.y));
    const z = Math.trunc(Number(payload.z));
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;

    // The server decides which dimension the painter is in; a client cannot
    // paint a cell of another dimension by sending its own number.
    const dimension = player.dimension ?? 0;

    // Paint changes the block, so server mods that intercept block actions
    // must be able to cancel it. The client already showed the color locally,
    // so send the real color back when the action is canceled.
    const interactAction = emitServerBlockAction('interact', player, x, y, z, { face: null });
    if (interactAction.canceled) {
        if (player.ws && player.ws.readyState === 1) {
            player.ws.send(JSON.stringify({
                type: 'paint',
                dimension: dimension,
                x: x,
                y: y,
                z: z,
                color: getPaintTint(x, y, z, dimension)
            }));
        }
        return;
    }

    const entry = setPaintTint(x, y, z, payload.color, dimension);
    if (entry === null) return;

    broadcastPaint(entry);
}

// Ropes are world data, not blocks. The server validates both endpoints and
// broadcasts the canonical connection so every client draws the same line.
function broadcastRope(rope) {
    const message = JSON.stringify({ type: 'rope:add', rope });
    for (const peer of getPlayers().values()) {
        if (peer.ws && peer.ws.readyState === 1) {
            peer.ws.send(message);
        }
    }
}

function broadcastRopeRemoved(id) {
    const message = JSON.stringify({ type: 'rope:remove', id });
    for (const peer of getPlayers().values()) {
        if (peer.ws && peer.ws.readyState === 1) {
            peer.ws.send(message);
        }
    }
}

function sendRopes(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;
    target.ws.send(JSON.stringify({ type: 'ropes', ropes: listRopes() }));
}

function isWithinRopeReach(player, x, y, z) {
    if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.y) || !Number.isFinite(player.z)) {
        return false;
    }

    const dx = x + 0.5 - player.x;
    const dy = y + 0.5 - player.y;
    const dz = z + 0.5 - player.z;
    return dx * dx + dy * dy + dz * dz <= 64;
}

function handleRopeAddMessage(player, payload) {
    if (!player || player.eid == null) return;

    const dimension = player.dimension ?? 0;
    const source = payload && typeof payload.rope === 'object' ? payload.rope : payload;
    const rope = Rope.normalize({ ...source, dimension });
    if (rope === null) return;

    if (getBlockAt(rope.x1, rope.y1, rope.z1, dimension) === 0
        || getBlockAt(rope.x2, rope.y2, rope.z2, dimension) === 0) {
        return;
    }

    if (!isWithinRopeReach(player, rope.x1, rope.y1, rope.z1)
        || !isWithinRopeReach(player, rope.x2, rope.y2, rope.z2)) {
        return;
    }

    const added = addRope(rope);
    if (added === null) return;

    safeSaveWorld();
    broadcastRope(added);
}

function handleRopeRemoveMessage(player, payload) {
    if (!player || !payload || payload.id === undefined) return;

    const rope = getRope(payload.id);
    if (rope === null) return;

    // Cutting only needs the player at one end; the other end can be far away.
    if (!isWithinRopeReach(player, rope.x1, rope.y1, rope.z1)
        && !isWithinRopeReach(player, rope.x2, rope.y2, rope.z2)) {
        return;
    }

    if (!removeRope(rope.id)) return;

    safeSaveWorld();
    broadcastRopeRemoved(rope.id);
}

// Ragdolls are simulated by one client and reported to the server, which keeps
// the latest pose, hands it to players who join later and stores it with the
// world. Physics never runs on the server.
function sendRagdolls(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;

    for (const state of listRagdolls()) {
        target.ws.send(JSON.stringify(state));
    }
}

function relayRagdolls(player, state) {
    const message = JSON.stringify(state);
    for (const peer of getPlayers().values()) {
        if (peer.eid === player.eid) continue;
        if (peer.ws.readyState === 1) peer.ws.send(message);
    }
}

// A sitter is simulated by their own client alone. The server keeps just the
// part everyone else needs to draw them: that they are seated, and which way a
// chair holds them. Seats live in the world, so nothing here is saved.
function sanitizeSeatBlock(block) {
    if (!block || typeof block !== 'object') return null;

    const x = Math.floor(Number(block.x));
    const y = Math.floor(Number(block.y));
    const z = Math.floor(Number(block.z));

    if (![x, y, z].every((value) => Number.isFinite(value) && Math.abs(value) <= MAX_WORLD_COORD)) {
        return null;
    }

    return {x, y, z};
}

function sanitizeSeatState(seat) {
    if (!seat || seat.sitting !== true) return null;

    // A cart rider is left facing where they look; only a chair fixes the body.
    if (seat.cart === true) return {sitting: true, cart: true, yaw: null, block: null, slot: 0};

    const yaw = Number(seat.yaw);
    if (!Number.isFinite(yaw)) return null;

    const slot = Math.floor(Number(seat.slot));

    return {
        sitting: true,
        cart: false,
        yaw: ((yaw % 360) + 360) % 360,
        block: sanitizeSeatBlock(seat.block),
        slot: Number.isFinite(slot) && slot >= 0 && slot < 8 ? slot : 0
    };
}

function seatStateMessage(player) {
    return JSON.stringify({type: 'seat:state', eid: player.eid, seat: player.seat || null});
}

function handleSeatState(player, payload) {
    if (!player || player.eid == null) return;

    player.seat = sanitizeSeatState(payload.seat);

    const message = seatStateMessage(player);
    for (const peer of getPlayers().values()) {
        if (peer.eid === player.eid) continue;
        if (peer.ws.readyState === 1) peer.ws.send(message);
    }
}

function sendSeatStates(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;

    for (const peer of getPlayers().values()) {
        if (peer.eid == null || peer.eid === target.eid) continue;
        if (peer.seat) target.ws.send(seatStateMessage(peer));
    }
}

// Sword blocking is also simulated by the player's own client. The server only
// passes on whether they hold a block, so other clients draw the block pose.
function blockingStateMessage(player) {
    return JSON.stringify({type: 'blocking:state', eid: player.eid, blocking: player.blocking === true});
}

function handleBlockingState(player, payload) {
    if (!player || player.eid == null) return;

    player.blocking = payload.blocking === true;

    const message = blockingStateMessage(player);
    for (const peer of getPlayers().values()) {
        if (peer.eid === player.eid) continue;
        if (peer.ws.readyState === 1) peer.ws.send(message);
    }
}

function sendBlockingStates(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;

    for (const peer of getPlayers().values()) {
        if (peer.eid == null || peer.eid === target.eid) continue;
        if (peer.blocking === true) target.ws.send(blockingStateMessage(peer));
    }
}

// Minecarts are simulated on whichever client is driving them. The poses are
// kept on disk (carts.js) and the owner only in memory, so a cart outlives its
// owner logging off but nobody can move it until a client claims it again.
const cartRuntime = new Map(); // id -> {owner, occupant, updatedAt}

// A client that goes quiet leaves its cart parked where it was: a crash, a
// dimension change, or a cart unloaded with its chunk all look the same here.
const CLIENT_CART_TIMEOUT_MS = 10 * 1000;

function sanitizeCartState(payload) {
    const x = Number(payload.x);
    const y = Number(payload.y);
    const z = Number(payload.z);

    if (![x, y, z].every((value) => Number.isFinite(value) && Math.abs(value) <= MAX_WORLD_COORD)) {
        return null;
    }

    const yaw = Number(payload.yaw);

    return {
        x, y, z,
        yaw: Number.isFinite(yaw) ? ((yaw % 360) + 360) % 360 : 0,
        occupant: payload.occupant === true
    };
}

function cartStateMessage(cart) {
    const runtime = cartRuntime.get(cart.id);

    return JSON.stringify({
        type: 'cart:state',
        id: cart.id,
        dimension: cart.dimension,
        x: cart.x,
        y: cart.y,
        z: cart.z,
        yaw: cart.yaw,
        occupant: runtime?.occupant === true
    });
}

function relayCarts(sourceEid, message) {
    for (const peer of getPlayers().values()) {
        if (peer.eid === sourceEid) continue;
        if (peer.ws.readyState !== 1) continue;
        peer.ws.send(message);
    }
}

function handleCartState(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (id.length === 0) return;

    // Only the client simulating a cart may say where it is.
    const runtime = cartRuntime.get(id);
    if (runtime && runtime.owner != null && runtime.owner !== player.eid) return;

    const state = sanitizeCartState(payload);
    if (state === null) return;

    const cart = storeCart({
        id,
        dimension: player.dimension ?? 0,
        x: state.x,
        y: state.y,
        z: state.z,
        yaw: state.yaw
    });
    if (cart === null) return;

    cartRuntime.set(id, {owner: player.eid, occupant: state.occupant, updatedAt: Date.now()});

    relayCarts(player.eid, cartStateMessage(cart));
}

// Clicking somebody else's cart asks for the simulation to move here, so the
// rider's own client is the one that drives it.
function handleCartClaim(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (id.length === 0) return;

    const cart = getCart(id);
    if (cart === null) return;

    const runtime = cartRuntime.get(id);
    if (runtime && runtime.occupant === true) return;
    if (runtime && runtime.owner === player.eid) return;

    cartRuntime.set(id, {owner: player.eid, occupant: false, updatedAt: Date.now()});

    relayCarts(null, JSON.stringify({type: 'cart:owner', id, owner: player.eid}));
}

function dropCart(id) {
    removeCart(id);
    cartRuntime.delete(id);

    relayCarts(null, JSON.stringify({type: 'cart:remove', id}));
}

function handleCartRemove(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (getCart(id) === null) return;

    // A cart with somebody in it is theirs to keep.
    const runtime = cartRuntime.get(id);
    if (runtime && runtime.occupant === true) return;

    dropCart(id);
}

function sendCarts(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;

    for (const cart of listCarts()) {
        target.ws.send(cartStateMessage(cart));
    }
}

// A cart whose client stopped reporting stays in the world; it is simply
// nobody's to move until a client claims it again.
function expireCarts() {
    const cutoff = Date.now() - CLIENT_CART_TIMEOUT_MS;

    for (const [id, runtime] of cartRuntime) {
        if (runtime.owner == null) continue;
        if (runtime.updatedAt >= cutoff) continue;

        cartRuntime.set(id, {owner: null, occupant: false, updatedAt: 0});
    }
}

function releaseCartsFor(player) {
    for (const [id, runtime] of cartRuntime) {
        if (runtime.owner !== player.eid) continue;
        cartRuntime.set(id, {owner: null, occupant: false, updatedAt: 0});
    }
}

function broadcastRagdoll(state) {
    const message = JSON.stringify(state);
    for (const peer of getPlayers().values()) {
        if (peer.ws && peer.ws.readyState === 1) {
            peer.ws.send(message);
        }
    }
}

function handleRagdollMessage(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (id.length === 0) return;

    const existing = getRagdoll(id);

    if (payload.type === 'ragdoll:remove') {
        if (existing !== null && existing.owner != null && existing.owner !== player.eid) {
            return;
        }
        if (removeRagdoll(id)) {
            relayRagdolls(player, {type: 'ragdoll:remove', id: id});
        }
        return;
    }

    // The list was just cleared: a report sent before its removal arrived must
    // not put the deleted body back.
    if (isRagdollReportSuppressed()) return;

    // Only the client that currently simulates a body may report its pose.
    if (existing !== null && existing.owner != null && existing.owner !== player.eid) {
        return;
    }

    const state = storeRagdoll(id, payload, player.eid);
    if (state === null) return;

    relayRagdolls(player, state);
}

// A client that wants to touch somebody else's ragdoll asks for it first; the
// server moves the simulation there and tells everyone else to stop running it.
function handleRagdollClaim(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    const state = setRagdollOwner(id, player.eid);
    if (state === null) return;

    broadcastRagdoll({type: 'ragdoll:owner', id: id, owner: player.eid});

    if (player.ws && player.ws.readyState === 1) {
        player.ws.send(JSON.stringify(state));
    }
}

// When a client leaves, its bodies are handed to another client (round robin)
// so their physics keeps running instead of freezing in mid air.
function removeRagdollsFor(player) {
    if (!player || player.eid == null) return;

    const peers = [...getPlayers().values()].filter((peer) =>
        peer.eid !== player.eid && peer.ws && peer.ws.readyState === 1);

    let index = 0;
    for (const state of listRagdolls()) {
        if (state.owner !== player.eid) continue;

        const nextOwner = peers.length === 0 ? null : peers[index++ % peers.length].eid;
        setRagdollOwner(state.id, nextOwner);
        broadcastRagdoll({type: 'ragdoll:owner', id: state.id, owner: nextOwner});
    }
}

// Contraptions work like ragdolls: a client simulates the body and reports its
// cells and pose, and the server keeps the latest report so it can be written
// with the world and handed to players who join later.
function sendContraptions(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;

    for (const state of listContraptions()) {
        // A restored body has nobody simulating it yet, so it goes to the client
        // that asks first. That client runs its physics and reports the pose;
        // everybody else replays it.
        if (state.owner == null && target.eid != null) {
            setContraptionOwner(state.id, target.eid);
        }

        target.ws.send(JSON.stringify(state));
    }
}

// When the client that simulates a body leaves, hand it to another one, or its
// physics would stop and every other client would keep replaying a frozen pose.
function removeContraptionsFor(player) {
    if (!player || player.eid == null) return;

    const peers = [...getPlayers().values()].filter((peer) =>
        peer.eid !== player.eid && peer.ws && peer.ws.readyState === 1);

    let index = 0;
    for (const state of listContraptions()) {
        if (state.owner !== player.eid) continue;

        const next = peers.length === 0 ? null : peers[index++ % peers.length];
        setContraptionOwner(state.id, next === null ? null : next.eid);

        // The new owner has to hear about it, or it would go on replaying a body
        // that nobody simulates any more.
        if (next !== null) {
            try {
                next.ws.send(JSON.stringify(state));
            } catch (error) {
                // The next owner dropped too; the following report fixes it up.
            }
        }
    }
}

function relayContraptions(player, state) {
    const message = JSON.stringify(state);
    for (const peer of getPlayers().values()) {
        if (peer.eid === player.eid) continue;
        if (peer.ws.readyState === 1) peer.ws.send(message);
    }
}

function handleContraptionMessage(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (id.length === 0) return;

    if (payload.type === 'contraption:remove') {
        if (removeContraption(id)) {
            relayContraptions(player, {type: 'contraption:remove', id: id});
        }
        return;
    }

    // The list was just cleared: a report sent before its removal arrived must
    // not rebuild the deleted body.
    if (isContraptionReportSuppressed()) return;

    const stored = getContraption(id);

    // A body that already exists only moves on a full report. Who simulates it
    // is settled when it is claimed or handed on, never by whoever reports last,
    // and its cells change only through the cell edits below. Letting a report
    // replace the cells and the owner is what made two players building on one
    // hull revert each other's blocks, each report redrawing the other's copy.
    if (stored !== null) {
        if (stored.owner != null && stored.owner !== player.eid) return;

        const state = updateContraptionPose(id, payload);
        if (state === null) return;

        relayContraptions(player, state);
        return;
    }

    const state = storeContraption(id, payload, false, player.eid);
    if (state === null) return;

    relayContraptions(player, state);
}

// The physics wand picks a body up on the client that clicked it, so that client
// becomes the one simulating it. The relayed state tells the previous owner to
// go back to replaying the pose instead of running its own physics next to it.
function handleContraptionClaim(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (id.length === 0) return;

    const state = setContraptionOwner(id, player.eid);
    if (state === null) return;

    relayContraptions(player, state);
}

// A block placed on or broken out of a hull somebody else is driving. The edit
// is added to the stored cells and relayed to every client, the one simulating
// the body included, so the change shows up for everyone without anybody taking
// the physics away from its owner.
function handleContraptionCell(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (id.length === 0) return;

    const message = applyContraptionCellEdits(id, payload.add, payload.remove);
    if (message === null) return;

    relayContraptions(player, message);
}

// A contraption is moved by the one client that simulates it. A player at the
// helm on another client sends their keys here, and the server hands them to
// that client, so WASD steering works between players instead of only for the
// player whose game assembled the hull.
function handleContraptionControl(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (id.length === 0) return;

    const state = getContraption(id);
    if (state === null || state.owner == null || state.owner === player.eid) return;

    const forward = Number(payload.forward);
    const strafe = Number(payload.strafe);
    if (!Number.isFinite(forward) || !Number.isFinite(strafe)) return;

    const owner = getPlayers().get(state.owner);
    if (!owner || !owner.ws || owner.ws.readyState !== 1) return;

    const yaw = Number(payload.yaw);

    try {
        owner.ws.send(JSON.stringify({
            type: 'contraption:control',
            id: id,
            forward: Math.max(-1, Math.min(1, forward)),
            strafe: Math.max(-1, Math.min(1, strafe)),
            yaw: Number.isFinite(yaw) ? yaw : 0
        }));
    } catch (error) {
        // The owner dropped mid-key; the next report puts the boat back intact.
    }
}

// Pose only reports go out far more often than full ones, so a contraption
// another player is driving moves smoothly on this client instead of jumping
// once a second - and carries whoever stands on it.
function handleContraptionPose(player, payload) {
    if (!player || player.eid == null) return;

    const id = typeof payload.id === 'string' ? payload.id.slice(0, 64) : '';
    if (id.length === 0) return;

    // Only the client that currently simulates a body may move it.
    const stored = getContraption(id);
    if (stored === null || (stored.owner != null && stored.owner !== player.eid)) return;

    const pose = storeContraptionPose(id, payload);
    if (pose === null) return;

    relayContraptions(player, pose);
}

function isValidCapeDataUrl(value) {
    return value === null || (
        typeof value === 'string' &&
        value.startsWith('data:image/png;base64,') &&
        value.length <= MAX_CAPE_DATA_URL_LENGTH
    );
}

function sendCapeStates(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;
    for (const player of getPlayers().values()) {
        if (!player.cape) continue;
        target.ws.send(JSON.stringify({
            type: 'cape:state',
            username: player.username,
            cape: player.cape
        }));
    }
}

function broadcastCapeState(player) {
    const message = JSON.stringify({
        type: 'cape:state',
        username: player.username,
        cape: player.cape || null
    });
    for (const peer of getPlayers().values()) {
        if (peer.ws.readyState === 1) peer.ws.send(message);
    }
}

function sendCctvState(target) {
    if (!target?.ws || target.ws.readyState !== 1) return;
    target.ws.send(JSON.stringify({
        type: 'cctv:state',
        camera: target.cctvCamera || null
    }));
}

const MAX_WORLD_COORD = 30000000;

function handleCctvPair(player, payload) {
    if (!player.username) return;

    const x = Math.floor(Number(payload.x));
    const y = Math.floor(Number(payload.y));
    const z = Math.floor(Number(payload.z));

    const inBounds = [x, y, z].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_WORLD_COORD);
    const cameraBlock = BlockRegistry.CCTV_CAMERA;
    const isCamera = inBounds && cameraBlock && getBlockAt(x, y, z, player.dimension ?? 0) === cameraBlock.id;

    if (isCamera) {
        player.cctvCamera = { x, y, z };
        savePlayerData(player);
    }

    sendCctvState(player);
}





function probeLatency(player) {
    if (!player?.ws || player.ws.readyState !== 1) return;

    const now = Date.now();
    if (player.pingSentAt && now - player.pingSentAt < 5000) return;

    player.pingId = (player.pingId || 0) + 1;
    player.pingSentAt = now;
    try {
        player.ws.send(JSON.stringify({ type: 'ping', id: player.pingId }));
    } catch (e) {
        player.pingSentAt = 0;
    }
}




// Pause only the world tick. The server keeps ticking while more than one
// player is online, so a shared world never freezes for the others.
export function setServerPaused(value) {
    paused = value === true;
}

export function initServer() {
    if (started) {
        return;
    }
    started = true;
    paused = false;

    const currentWorld = config.requestedServer || loadCurrentWorld();
    config.reload(currentWorld);
    log.info('Server', `TNT ${config.allowTNT !== false ? 'enabled' : 'disabled'}, liquid flow ${config.allowLiquidFlow !== false ? 'enabled' : 'disabled'}`);
    initWorld(currentWorld);
    BlockRegistry.create(); 
    loadServerSideMods(); 
    const serverWorld = getServerWorld(); 

    serverWorld.seedScheduledTicks(getSubChunkStore());

    tickInterval = setInterval(() => {
        if (paused && getPlayerCount() <= 1) {
            return;
        }
        try {
            setActiveDimension(0);
            serverWorld.onTick();
            tickWorldTime();
            tickWeather();
            tickMobSpawning();
            expireCarts();

            if (getWeatherVersion() !== lastWeatherVersion) {
                lastWeatherVersion = getWeatherVersion();
                const weatherState = getWeatherState();
                for (const player of getPlayers().values()) {
                    if (player.ws.readyState === 1) {
                        sendWeatherUpdate(player, weatherState);
                    }
                }
            }

            const furnaces = tickAllFurnaces(getBlockInventories());
            broadcastFurnaceChanges(getPlayers(), furnaces);

            const players = getPlayers();
            for (const player of players.values()) {
                if (player.ws.readyState === 1) {
                    sendTimeUpdate(player, getWorldTime(player.dimension ?? 0));
                }
            }
        } catch (e) {
            log.error('Server', 'Error during server tick: ' + e.message);
        }
    }, 1000 / 20); 

    autosaveInterval = setInterval(() => {
        saveWorld();
    }, 15 * 1000);

    playerSaveInterval = setInterval(() => {
        const players = getPlayers();
        for (const player of players.values()) {
            if (player.username) {
                savePlayerData(player);
            }
        }
    }, 15 * 1000);

    latencyInterval = setInterval(() => {
        for (const player of getPlayers().values()) {
            probeLatency(player);
        }
    }, 2 * 1000);

    log.info('Server', `Minecraft server started (world: ${getCurrentWorldName()})`);
}




export function onConnection(ws, req) {
    const player = {
        ws,
        eid: null,
        username: null,
        protocolState: 'handshake', 
        x: 0.0,
        y: 64.0,
        z: 0.0,
        yaw: 0.0,
        pitch: 0.0,
        onGround: true,
        isSneaking: false,

        // What everyone else draws this player sitting with, or null.
        seat: null,

        // True while the player holds a sword block, for the pose on other clients.
        blocking: false
    };

    const handleMessage = (message, isBinary) => {
        try {
            if (isBinary) {
                handlePacket(player, message);
                return;
            }

            const text = typeof message === 'string' ? message : message.toString('utf8');
            if (text === 'ping' || text === 'status') {
                const payload = {
                    type: 'status',
                    players: getPlayerCount(),
                    maxPlayers: 35,
                    motd: config.motd || '',
                    icon: config.getServerIcon()
                };
                ws.send(JSON.stringify(payload));
                return;
            }

            const payload = JSON.parse(text);
            if (payload && payload.type === 'pong') {
                if (player.pingSentAt && payload.id === player.pingId) {
                    const rtt = Date.now() - player.pingSentAt;
                    if (Number.isFinite(rtt) && rtt >= 0 && rtt <= 60000) {
                        player.ping = Math.round(rtt);
                        protocol.broadcast(sendPlayerListEntry([player], 2), getPlayers());
                    }
                    player.pingSentAt = 0;
                }
            } else if (payload && payload.type === 'clientCapabilities') {
                // Only clients that can build the world themselves get terrain
                // descriptors instead of chunk packets.
                player.clientWorldGen = payload.clientWorldGen === true;
            } else if (payload && payload.type === 'inventory') {
                player.inventory = normalizeInventoryState(payload.inventory);
                broadcastPlayerEquipment(player);
                savePlayerData(player);
            } else if (payload && payload.type === 'structurePaste') {
                handleStructurePaste(player, payload);
            } else if (payload && payload.type === 'pushBlock') {
                handlePushBlock(player, payload);
            } else if (payload && payload.type === 'modMessage') {
                if (player.username && typeof payload.modId === 'string' && payload.modId.length <= 64) {
                    handleModMessage(player, payload.modId, payload.payload);
                }
            } else if (payload && payload.type === 'cape:request') {
                sendCapeStates(player);
            } else if (payload && payload.type === 'cape:update') {
                if (!player.username || payload.username !== player.username) {
                    return;
                }
                if (!isValidCapeDataUrl(payload.cape)) {
                    log.warn('Server', `Rejected invalid cape from ${player.username}`);
                    return;
                }
                player.cape = payload.cape;
                savePlayerData(player);
                broadcastCapeState(player);
            } else if (payload && payload.type === 'seat:state') {
                handleSeatState(player, payload);
            } else if (payload && payload.type === 'seat:request') {
                sendSeatStates(player);
            } else if (payload && payload.type === 'blocking:state') {
                handleBlockingState(player, payload);
            } else if (payload && payload.type === 'blocking:request') {
                sendBlockingStates(player);
            } else if (payload && payload.type === 'cart:state') {
                handleCartState(player, payload);
            } else if (payload && payload.type === 'cart:remove') {
                handleCartRemove(player, payload);
            } else if (payload && payload.type === 'cart:claim') {
                handleCartClaim(player, payload);
            } else if (payload && payload.type === 'cart:request') {
                sendCarts(player);
            } else if (payload && payload.type === 'ragdoll:state') {
                handleRagdollMessage(player, payload);
            } else if (payload && payload.type === 'ragdoll:remove') {
                handleRagdollMessage(player, payload);
            } else if (payload && payload.type === 'ragdoll:claim') {
                handleRagdollClaim(player, payload);
            } else if (payload && payload.type === 'ragdoll:request') {
                sendRagdolls(player);
            } else if (payload && payload.type === 'contraption:state') {
                handleContraptionMessage(player, payload);
            } else if (payload && payload.type === 'contraption:pose') {
                handleContraptionPose(player, payload);
            } else if (payload && payload.type === 'contraption:control') {
                handleContraptionControl(player, payload);
            } else if (payload && payload.type === 'contraption:remove') {
                handleContraptionMessage(player, payload);
            } else if (payload && payload.type === 'contraption:cell') {
                handleContraptionCell(player, payload);
            } else if (payload && payload.type === 'contraption:claim') {
                handleContraptionClaim(player, payload);
            } else if (payload && payload.type === 'contraption:request') {
                sendContraptions(player);
            } else if (payload && payload.type === 'cctv:request' && player) {
                sendCctvState(player);
            } else if (payload && payload.type === 'cctv:pair' && player) {
                handleCctvPair(player, payload);
            } else if (payload && payload.type === 'health') {
                if (typeof payload.health === 'number') {
                    player.health = Math.max(0, Math.min(20, payload.health));
                    savePlayerData(player);
                }
            } else if (payload && payload.type === 'gamemode') {
                if (typeof payload.gamemode === 'number') {
                    player.gamemode = payload.gamemode;
                    if (typeof payload.flying === 'boolean') {
                        player.isFlying = payload.flying;
                    }
                    savePlayerData(player);
                    protocol.broadcast(sendPlayerListEntry([player], 1), getPlayers());
                }
            } else if (payload && payload.type === 'blockInventory') {
                const blockKey = payload.key || `chest:${payload.position?.x}:${payload.position?.y}:${payload.position?.z}`;
                if (blockKey && payload.inventory) {
                    setBlockInventory(blockKey, payload.inventory);
                    saveWorld();
                }
            } else if (payload && payload.type === 'rope:add') {
                handleRopeAddMessage(player, payload);
            } else if (payload && payload.type === 'rope:remove') {
                handleRopeRemoveMessage(player, payload);
            } else if (payload && payload.type === 'rope:request') {
                sendRopes(player);
            } else if (payload && payload.type === 'paint') {
                handlePaintMessage(player, payload);
            } else if (payload && payload.type === 'paint:request') {
                sendPaintTints(player);
            } else if (payload && payload.type === 'death' && player) {
                const deathMsg = `§e${payload.username} ${payload.message}`;
                sendChatMessage(deathMsg);
                player.health = 0;
                savePlayerData(player);
            } else if (payload && payload.type === 'respawn' && player) {
                respawnPlayer(player);
            } else if (payload && payload.type === 'sleep' && player) {
                const wakeTime = Number(payload.time);
                if (Number.isFinite(wakeTime)) {
                    const wrapped = ((Math.floor(wakeTime) % 24000) + 24000) % 24000;
                    setWorldTime(wrapped, player.dimension ?? 0);
                }
            } else if (payload && payload.type === 'attack' && player) {
                const targetId = payload.target;
                const damage = payload.damage || 2;
                const attacker = player.username;
                // Enforce the attack cooldown on the server as well, so a client
                // cannot skip the wait and hit faster than the weapon allows.
                const now = Date.now();
                const cooldownMs = Math.max(250, Math.min(1000, Number(payload.cooldown) * 50 || 250));
                if (now - (player.lastAttackTime || 0) < cooldownMs) {
                    return;
                }
                player.lastAttackTime = now;
                if (targetId != null) {
                    const players = getPlayers();
                    const hurtPacket = JSON.stringify({
                        type: 'hurt', eid: targetId, damage, attacker,
                        fromX: payload.fromX, fromZ: payload.fromZ, knockback: payload.knockback
                    });
                    for (const [eid, p] of players) {
                        if (eid !== player.eid && p.ws.readyState === 1) {
                            p.ws.send(hurtPacket);
                        }
                    }
                }
            } else if (payload && payload.type === 'voice' && player) {
                if (payload.action === 'announce') {
                    const relay = JSON.stringify({
                        type: 'voice',
                        action: 'announce',
                        username: String(payload.username || '').slice(0, 32),
                        peerId: String(payload.peerId || '')
                    });
                    for (const [eid, p] of getPlayers()) {
                        if (eid !== player.eid && p.ws.readyState === 1) {
                            p.ws.send(relay);
                        }
                    }
                }
            }
        } catch (err) {
            log.warn('Server', 'Rejected bad message from client: ' + (err && err.message));
        }
    };

    ws.on('message', (message, isBinary) => {
        handleMessage(message, isBinary);
    });

    ws.on('error', () => {
    });

    ws.on('close', () => {
        if (player.eid !== null) {
            removeRagdollsFor(player);
            removeContraptionsFor(player);
            releaseCartsFor(player);
            clearRadio(player);
            removePlayer(player);
            cleanupPlayerChunks(player.eid);
        }
    });
}



export function stopServer() {
    if (!started) {
        return;
    }
    started = false;
    paused = false;

    if (tickInterval !== null) clearInterval(tickInterval);
    if (autosaveInterval !== null) clearInterval(autosaveInterval);
    if (playerSaveInterval !== null) clearInterval(playerSaveInterval);
    if (latencyInterval !== null) clearInterval(latencyInterval);
    tickInterval = null;
    autosaveInterval = null;
    playerSaveInterval = null;
    latencyInterval = null;

    if (flushSaveWorld()) return;

    try {
        saveWorld();
    } catch (e) {
        log.error('Server', 'Failed to save world on shutdown: ' + e.message);
    }
}
