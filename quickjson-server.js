#!/usr/bin/env node
/*
 * QuickJSON server - a deliberately tiny JsonMultiplayer server.
 *
 * Supports only: breaking and placing blocks, painting, ropes, chat, and seeing
 * other players. It keeps no world file, no accounts and no inventory. The flat world
 * is described with the QuickJSON "terrain" message so the client generates
 * chunks locally instead of downloading them; block edits and paint live in
 * memory until the process stops.
 *
 *   node quickjson-server.js [port]     (default 25565)
 *
 * Then in the client: Play Multiplayer -> Direct, address "localhost",
 * Protocol: QuickJSON.
 */

const { WebSocketServer } = require("ws");

const PORT = Number(process.argv[2] || process.env.PORT || 25565);
const VIEW_DISTANCE = 4;                     // chunks the client generates around itself
const MAX_BUILD_Y = 15;                      // terrain only fills the bottom chunk section
const TERRAIN_LAYERS = [                     // applied top to bottom by baseBlockId
    { from: 0, to: 0, block: 7 },            // bedrock
    { from: 1, to: 7, block: 1 },            // stone
    { from: 8, to: 8, block: 3 },            // dirt
    { from: 9, to: 9, block: 2 }             // grass
];
const SPAWN = { x: 0.5, y: 10, z: 0.5 };     // standing on the grass at y = 9

// Pavement ids laid by the Road Builder (black/white, flat/slope). The tool
// replaces the ground it crosses, so these may overwrite an occupied cell.
const PAVEMENT_BLOCKS = new Set([318, 320, 323, 325]);
const JOIN_TIME = 6000;
const KEEP_ALIVE_MS = 15000;

// Clicked face -> offset of the block that gets placed.
const FACES = [
    [0, -1, 0],  // 0 bottom
    [0, 1, 0],   // 1 top
    [0, 0, -1],  // 2 north
    [0, 0, 1],   // 3 south
    [-1, 0, 0],  // 4 west
    [1, 0, 0]    // 5 east
];

const MAX_PALETTE_INDEX = 18; // 16 hues + black + grey; 0 is white and strips paint
const MAX_ROPES = 4096;
const MAX_ROPE_LENGTH = 64;
const ROPE_FACE_OFFSETS = [
    [0, -0.5, 0], [0, 0.5, 0], [0, 0, -0.5],
    [0, 0, 0.5], [-0.5, 0, 0], [0.5, 0, 0]
];

const players = new Map();   // ws -> player
const edits = new Map();     // "x,y,z" -> block state (id << 4 | metadata)
const paints = new Map();    // "x,y,z" -> palette color index
const ropes = new Map();     // canonical id -> rope connection
const mutts = new Map();     // mutt sync id -> mutt state
let nextEid = 2;
let nextKeepAlive = 1;

function baseBlockId(y) {
    for (let i = TERRAIN_LAYERS.length - 1; i >= 0; i--) {
        const layer = TERRAIN_LAYERS[i];
        if (y >= layer.from && y <= layer.to) return layer.block;
    }
    return 0;                // air
}

function paintTints() {
    const tints = [];
    for (const [key, color] of paints) {
        const [x, y, z] = key.split(",");
        tints.push({ dimension: 0, x: Number(x), y: Number(y), z: Number(z), color: color });
    }
    return tints;
}

function blockStateAt(x, y, z) {
    if (!Number.isFinite(y) || y < 0 || y > 255) return 0;
    const edited = edits.get(x + "," + y + "," + z);
    return edited === undefined ? baseBlockId(y) << 4 : edited;
}

function ropePoint(rope, end) {
    const x = end === 1 ? rope.x1 : rope.x2;
    const y = end === 1 ? rope.y1 : rope.y2;
    const z = end === 1 ? rope.z1 : rope.z2;
    const face = end === 1 ? rope.face1 : rope.face2;
    const offset = ROPE_FACE_OFFSETS[face] || ROPE_FACE_OFFSETS[0];
    return [x + 0.5 + offset[0], y + 0.5 + offset[1], z + 0.5 + offset[2]];
}

function normalizeRope(message) {
    const source = message && typeof message.rope === "object" ? message.rope : message;
    if (!source || typeof source !== "object") return null;

    const coords = [];
    for (const axis of ["x1", "y1", "z1", "x2", "y2", "z2"]) {
        const value = Math.trunc(Number(source[axis]));
        if (!Number.isFinite(value) || Math.abs(value) > 30000000) return null;
        coords.push(value);
    }

    const [x1, y1, z1, x2, y2, z2] = coords;
    if (y1 < 0 || y1 > MAX_BUILD_Y || y2 < 0 || y2 > MAX_BUILD_Y) return null;
    if (x1 === x2 && y1 === y2 && z1 === z2) return null;

    const face1 = Math.trunc(Number(source.face1));
    const face2 = Math.trunc(Number(source.face2));
    if (!ROPE_FACE_OFFSETS[face1] || !ROPE_FACE_OFFSETS[face2]) return null;

    const rope = { id: "", dimension: 0, x1, y1, z1, face1, x2, y2, z2, face2 };
    const start = ropePoint(rope, 1);
    const end = ropePoint(rope, 2);
    const length = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
    if (length < 0.05 || length > MAX_ROPE_LENGTH) {
        return null;
    }

    const a = x1 + "," + y1 + "," + z1 + "," + face1;
    const b = x2 + "," + y2 + "," + z2 + "," + face2;
    const pair = [a, b].sort();
    rope.id = "0|" + pair[0] + "|" + pair[1];
    return rope;
}

function removeRopesAt(x, y, z) {
    const removed = [];
    for (const rope of ropes.values()) {
        const first = rope.x1 === x && rope.y1 === y && rope.z1 === z;
        const second = rope.x2 === x && rope.y2 === y && rope.z2 === z;
        if (!first && !second) continue;

        ropes.delete(rope.id);
        removed.push(rope);
    }
    return removed;
}

function send(ws, message) {
    if (ws.readyState === 1) {
        ws.send(JSON.stringify(message));
    }
}

function broadcast(message) {
    for (const player of players.values()) {
        if (player.alive) send(player.ws, message);
    }
}

function broadcastOthers(from, message) {
    for (const player of players.values()) {
        if (player.alive && player !== from) send(player.ws, message);
    }
}

function uuidFor(username) {
    let hash = 0;
    for (let i = 0; i < username.length; i++) {
        hash = (hash * 31 + username.charCodeAt(i)) >>> 0;
    }
    return hash.toString(16).padStart(8, "0") + "-0000-4000-8000-000000000000";
}

function sanitizeMuttState(id, message, owner) {
    if (typeof id !== "string" || id.length === 0 || id.length > 64) return null;
    if (message.muttType !== "MuttMutt" && message.muttType !== "MoverMuttMutt") return null;

    const x = Number(message.x);
    const y = Number(message.y);
    const z = Number(message.z);
    if (![x, y, z].every((value) => Number.isFinite(value) && Math.abs(value) <= 30000000)) return null;

    const yaw = Number(message.yaw);
    const health = Number(message.health);
    const state = {
        type: "mutt:state",
        id: id,
        owner: owner,
        muttType: message.muttType,
        x: x,
        y: y,
        z: z,
        yaw: Number.isFinite(yaw) ? ((yaw % 360) + 360) % 360 : 0,
        health: Number.isFinite(health) ? Math.max(1, Math.min(1000, health)) : 10
    };

    if (message.muttType === "MoverMuttMutt") {
        const blockId = Math.trunc(Number(message.carriedBlockId));
        const blockData = Math.trunc(Number(message.carriedBlockData));
        const carryTicks = Math.trunc(Number(message.carryTicks));
        state.carriedBlockId = Number.isFinite(blockId) ? Math.max(0, Math.min(4095, blockId)) : 0;
        state.carriedBlockData = Number.isFinite(blockData) ? Math.max(0, Math.min(15, blockData)) : 0;
        state.carryTicks = Number.isFinite(carryTicks) ? Math.max(0, Math.min(1000000, carryTicks)) : 0;
        for (const axis of ["pickupX", "pickupY", "pickupZ"]) {
            const value = Number(message[axis]);
            state[axis] = Number.isFinite(value) && Math.abs(value) <= 30000000 ? value : 0;
        }
    }

    return state;
}

function spawnMessage(player) {
    return {
        type: "spawnPlayer",
        eid: player.eid,
        uuid: player.uuid,
        username: player.username,
        x: player.x,
        y: player.y,
        z: player.z,
        yaw: player.yaw,
        pitch: player.pitch
    };
}

function join(player) {
    player.alive = true;

    send(player.ws, { type: "loginSuccess", uuid: player.uuid, username: player.username });
    send(player.ws, {
        type: "joinGame",
        eid: player.eid,
        gamemode: 1,
        dimension: 0,
        difficulty: 1,
        maxPlayers: 20,
        worldType: "default"
    });
    send(player.ws, {
        type: "terrain",
        generator: "flat",
        viewDistance: VIEW_DISTANCE,
        layers: TERRAIN_LAYERS
    });
    send(player.ws, { type: "spawnPosition", x: 0, y: SPAWN.y, z: 0 });
    send(player.ws, { type: "time", time: JOIN_TIME });
    send(player.ws, { type: "paintTints", tints: paintTints() });
    send(player.ws, { type: "ropes", ropes: Array.from(ropes.values()) });
    for (const mutt of mutts.values()) {
        if (mutt.owner == null) {
            mutt.owner = player.eid;
            broadcast({ type: "mutt:owner", id: mutt.id, owner: player.eid });
        }
        send(player.ws, mutt);
    }
    send(player.ws, {
        type: "position",
        x: SPAWN.x,
        y: SPAWN.y,
        z: SPAWN.z,
        yaw: 0,
        pitch: 0
    });

    for (const other of players.values()) {
        if (!other.alive || other === player) continue;
        send(player.ws, spawnMessage(other));
        send(other.ws, spawnMessage(player));
    }

    broadcast({ type: "chat", text: "\u00a7e" + player.username + " joined the game" });
    console.log("[QuickJSON] " + player.username + " joined (eid " + player.eid + ")");
}

function leave(player) {
    if (!player.alive) return;

    player.alive = false;

    const remaining = [...players.values()].filter((other) => other.alive && other !== player);
    let index = 0;
    for (const mutt of mutts.values()) {
        if (mutt.owner !== player.eid) continue;
        const next = remaining.length === 0 ? null : remaining[index++ % remaining.length];
        mutt.owner = next ? next.eid : null;
        broadcast({ type: "mutt:owner", id: mutt.id, owner: mutt.owner });
    }

    broadcastOthers(player, { type: "destroyEntities", eids: [player.eid] });
    broadcast({ type: "chat", text: "\u00a7e" + player.username + " left the game" });
    console.log("[QuickJSON] " + player.username + " left");
}

function handleMessage(player, raw) {
    let message;
    try {
        message = JSON.parse(raw);
    } catch (error) {
        return;
    }

    if (!message || typeof message !== "object") return;

    switch (message.type) {
        case "handshake":
            return;

        case "login": {
            if (player.alive) return;

            const requested = String(message.username || "").trim();
            player.username = /^[A-Za-z0-9_]{1,16}$/.test(requested) ? requested : "Player" + player.eid;
            player.uuid = uuidFor(player.username);
            join(player);
            return;
        }

        case "move": {
            if (!player.alive) return;

            for (const axis of ["x", "y", "z", "yaw", "pitch"]) {
                const value = Number(message[axis]);
                if (Number.isFinite(value) && Math.abs(value) <= 30000000) {
                    player[axis] = value;
                }
            }

            broadcastOthers(player, {
                type: "entityTeleport",
                eid: player.eid,
                x: player.x,
                y: player.y,
                z: player.z,
                yaw: player.yaw,
                pitch: player.pitch,
                onGround: message.onGround === true
            });
            return;
        }

        case "chat": {
            if (!player.alive) return;

            const text = String(message.message || "").replace(/[\r\n]/g, " ").trim().slice(0, 200);
            if (text.length === 0) return;

            broadcast({ type: "chat", text: "<" + player.username + "> " + text });
            return;
        }

        case "dig": {
            if (!player.alive) return;
            if (Number(message.status) !== 2) return; // only a finished break changes blocks

            const x = Math.floor(Number(message.x));
            const y = Math.floor(Number(message.y));
            const z = Math.floor(Number(message.z));

            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
            if (y < 0 || y > MAX_BUILD_Y) return;
            if (blockStateAt(x, y, z) === 0) return;

            edits.set(x + "," + y + "," + z, 0);
            paints.delete(x + "," + y + "," + z);
            for (const rope of removeRopesAt(x, y, z)) {
                broadcast({ type: "rope:remove", id: rope.id });
            }
            broadcast({ type: "blockChange", x: x, y: y, z: z, blockState: 0 });
            return;
        }

        case "moverMuttBlock": {
            if (!player.alive) return;

            const x = Math.floor(Number(message.x));
            const y = Math.floor(Number(message.y));
            const z = Math.floor(Number(message.z));
            const blockId = Math.floor(Number(message.blockId));
            const rawMetadata = Math.floor(Number(message.metadata));

            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
            if (y < 0 || y > MAX_BUILD_Y) return;
            if (!Number.isFinite(blockId) || blockId < 0 || blockId > 4095) return;

            if (Math.abs(player.x - (x + 0.5)) > 32 || Math.abs(player.y - y) > 32 || Math.abs(player.z - (z + 0.5)) > 32) return;

            const key = x + "," + y + "," + z;

            if (blockId === 0) {
                if (blockStateAt(x, y, z) === 0) return;
                edits.set(key, 0);
                paints.delete(key);
                broadcast({ type: "blockChange", x: x, y: y, z: z, blockState: 0 });
                return;
            }

            const metadata = Number.isFinite(rawMetadata) && rawMetadata >= 0 ? Math.min(rawMetadata, 15) : 0;
            const state = (blockId << 4) | metadata;
            edits.set(key, state);
            paints.delete(key);
            broadcast({ type: "blockChange", x: x, y: y, z: z, blockState: state });
            return;
        }

        case "mutt:state": {
            if (!player.alive) return;

            const id = typeof message.id === "string" ? message.id.slice(0, 64) : "";
            if (id.length === 0) return;

            const existing = mutts.get(id);
            if (existing && existing.owner != null && existing.owner !== player.eid) return;

            const state = sanitizeMuttState(id, message, player.eid);
            if (!state) return;

            mutts.set(id, state);
            if (!existing || existing.owner == null) {
                broadcast({ type: "mutt:owner", id: id, owner: player.eid });
            }
            broadcastOthers(player, state);
            return;
        }

        case "mutt:remove": {
            if (!player.alive) return;

            const id = typeof message.id === "string" ? message.id.slice(0, 64) : "";
            const existing = mutts.get(id);
            if (!existing) return;
            if (existing.owner != null && existing.owner !== player.eid) return;

            mutts.delete(id);
            broadcastOthers(player, { type: "mutt:remove", id: id });
            return;
        }

        case "mutt:request": {
            if (!player.alive) return;

            for (const mutt of mutts.values()) {
                if (mutt.owner == null) {
                    mutt.owner = player.eid;
                    broadcast({ type: "mutt:owner", id: mutt.id, owner: player.eid });
                }
                send(player.ws, mutt);
            }
            return;
        }

        case "placeBlock": {
            if (!player.alive) return;

            const face = Number(message.face);
            const clickedX = Math.floor(Number(message.x));
            const clickedY = Math.floor(Number(message.y));
            const clickedZ = Math.floor(Number(message.z));
            const blockId = Math.floor(Number(message.blockId));
            const rawMetadata = Math.floor(Number(message.metadata));

            if (!FACES[face]) return;
            if (!Number.isFinite(clickedX) || !Number.isFinite(clickedY) || !Number.isFinite(clickedZ)) return;
            if (!Number.isFinite(blockId) || blockId < 1 || blockId > 255) return;

            const metadata = Number.isFinite(rawMetadata) && rawMetadata >= 0
                ? Math.min(rawMetadata, 15)
                : 0;

            const [dx, dy, dz] = FACES[face];
            const x = clickedX + dx;
            const y = clickedY + dy;
            const z = clickedZ + dz;

            if (y < 0 || y > MAX_BUILD_Y) {
                // Out of the sent chunk section: undo the client's prediction.
                send(player.ws, { type: "blockChange", x: x, y: y, z: z, blockState: 0 });
                return;
            }

            const existing = blockStateAt(x, y, z);
            if (existing !== 0 && !PAVEMENT_BLOCKS.has(blockId)) {
                // Occupied: tell the client what is really there.
                send(player.ws, { type: "blockChange", x: x, y: y, z: z, blockState: existing });
                return;
            }

            const state = (blockId << 4) | metadata;
            edits.set(x + "," + y + "," + z, state);
            paints.delete(x + "," + y + "," + z);
            broadcast({ type: "blockChange", x: x, y: y, z: z, blockState: state });
            return;
        }

        case "paint": {
            if (!player.alive) return;

            const x = Math.floor(Number(message.x));
            const y = Math.floor(Number(message.y));
            const z = Math.floor(Number(message.z));
            const color = Math.floor(Number(message.color));

            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
            if (y < 0 || y > MAX_BUILD_Y) return;
            if (blockStateAt(x, y, z) === 0) return;
            if (!Number.isFinite(color) || color < 0 || color > MAX_PALETTE_INDEX) return;

            const key = x + "," + y + "," + z;
            if (color === 0) {
                paints.delete(key);
            } else {
                paints.set(key, color);
            }
            broadcast({ type: "paint", dimension: 0, x: x, y: y, z: z, color: color });
            return;
        }

        case "paint:request": {
            if (!player.alive) return;
            send(player.ws, { type: "paintTints", tints: paintTints() });
            return;
        }

        case "rope:request": {
            if (!player.alive) return;
            send(player.ws, { type: "ropes", ropes: Array.from(ropes.values()) });
            return;
        }

        case "rope:add": {
            if (!player.alive) return;

            const rope = normalizeRope(message);
            if (!rope) return;
            if (ropes.has(rope.id) || ropes.size >= MAX_ROPES) return;
            if (blockStateAt(rope.x1, rope.y1, rope.z1) === 0) return;
            if (blockStateAt(rope.x2, rope.y2, rope.z2) === 0) return;

            ropes.set(rope.id, rope);
            broadcast({ type: "rope:add", rope: rope });
            return;
        }

        case "rope:remove": {
            if (!player.alive) return;

            const id = String(message.id || "");
            if (!ropes.delete(id)) return;
            broadcast({ type: "rope:remove", id: id });
            return;
        }

        default:
            return;
    }
}

const server = new WebSocketServer({ port: PORT });

server.on("connection", (ws) => {
    const player = {
        ws: ws,
        eid: nextEid++,
        username: null,
        uuid: null,
        alive: false,
        x: SPAWN.x,
        y: SPAWN.y,
        z: SPAWN.z,
        yaw: 0,
        pitch: 0
    };

    players.set(ws, player);

    ws.on("message", (data, isBinary) => {
        if (isBinary) return;
        handleMessage(player, data.toString("utf8"));
    });

    ws.on("close", () => {
        leave(player);
        players.delete(ws);
    });

    ws.on("error", () => ws.close());
});

setInterval(() => {
    const id = nextKeepAlive++;
    for (const player of players.values()) {
        if (player.alive) send(player.ws, { type: "keepAlive", id: id });
    }
}, KEEP_ALIVE_MS);

server.on("listening", () => {
    console.log("[QuickJSON] listening on port " + PORT);
    console.log("[QuickJSON] connect with the QuickJSON protocol to localhost:" + PORT);
});

process.on("SIGINT", () => {
    for (const player of players.values()) {
        send(player.ws, { type: "disconnect", reason: "Server closed" });
    }
    server.close(() => process.exit(0));
});
