import Block from "./block/Block.js";

// Data wires form addressable buses. A message is
// { from, to, type, data }. Devices have an ID. A device only gets messages
// sent to its ID or to "*" (broadcast).

const COMPUTER_TICK_MS = 50;
const MAX_DEVICE_VISITS = 4096;
const MAX_MESSAGES_PROCESSED = 512;
const MAX_MESSAGE_QUEUE = 1024;

const NEIGHBORS = [
    [1, 0, 0], [-1, 0, 0],
    [0, 1, 0], [0, -1, 0],
    [0, 0, 1], [0, 0, -1]
];

let activeWorld = null;
const computers = new Map();
const messageQueue = [];
let lastComputerTick = 0;

function keyOf(x, y, z) {
    return `${x},${y},${z}`;
}

function parseKey(key) {
    if (typeof key !== "string") return null;
    const parts = key.split(",");
    if (parts.length !== 3) return null;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    const z = Number(parts[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
    return { x, y, z };
}

function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
    }
    return Date.now();
}

function safeBlockAt(world, x, y, z) {
    try {
        return world.getBlockAt(x, y, z);
    } catch (e) {
        return 0;
    }
}

function safeBlockObject(world, x, y, z) {
    const id = safeBlockAt(world, x, y, z);
    if (id === 0 || id === null || id === undefined) return null;
    return Block.getById(id);
}

function ensureEntry(world, key) {
    if (!world.blockInventories) {
        world.blockInventories = new Map();
    }
    let entry = world.blockInventories.get(key);
    if (!entry || typeof entry !== "object") {
        entry = {
            toNetworkState() {
                return { size: 0, items: [] };
            }
        };
        world.blockInventories.set(key, entry);
    }
    return entry;
}

export function readBlockState(world, x, y, z) {
    const entry = world?.blockInventories?.get(keyOf(x, y, z));
    return {
        text: entry && typeof entry.text === "string" ? entry.text : "",
        id: entry && typeof entry.id === "string" ? entry.id : "",
        code: entry && typeof entry.code === "string" ? entry.code : "",
        speaker: entry && typeof entry.speaker === "string" ? entry.speaker : ""
    };
}

// Used when remote block state arrives from the server.
export function applyBlockState(world, key, state) {
    if (!world || typeof key !== "string" || !state || typeof state !== "object") return;
    const entry = ensureEntry(world, key);
    for (const name of Object.keys(state)) {
        if (name === "items" || name === "size" || name === "toNetworkState") continue;
        const value = state[name];
        if (value === undefined || typeof value === "function") continue;
        entry[name] = value;
    }
    if (typeof entry.toNetworkState !== "function") {
        entry.toNetworkState = () => ({ size: 0, items: [] });
    }
}

function networkStateOf(entry) {
    const state = {};
    if (typeof entry.text === "string") state.text = entry.text;
    if (typeof entry.id === "string") state.id = entry.id;
    if (typeof entry.code === "string") state.code = entry.code;
    if (typeof entry.speaker === "string") state.speaker = entry.speaker;
    return state;
}

// Merge a patch into one or more block entries and save/sync them.
export function saveBlockStates(world, positions, patch) {
    if (!world || !Array.isArray(positions) || positions.length === 0 || !patch) return;
    const dirty = [];
    for (const pos of positions) {
        const key = keyOf(pos.x, pos.y, pos.z);
        const entry = ensureEntry(world, key);
        let changed = false;
        for (const name of Object.keys(patch)) {
            const value = patch[name];
            if (value === undefined) continue;
            if (entry[name] !== value) {
                entry[name] = value;
                changed = true;
            }
        }
        if (typeof entry.toNetworkState !== "function") {
            entry.toNetworkState = () => ({ size: 0, items: [] });
        }
        if (changed) dirty.push({ key, state: networkStateOf(entry) });
    }

    if (dirty.length === 0) return;

    const minecraft = world.minecraft;
    if (!minecraft) return;

    if (typeof minecraft.isSingleplayer === "function" && !minecraft.isSingleplayer()) {
        const networkManager = minecraft.playerController?.getNetworkHandler?.()?.getNetworkManager?.();
        if (networkManager && typeof networkManager.sendJson === "function") {
            for (const item of dirty) {
                networkManager.sendJson({ type: "signal:state", key: item.key, state: item.state });
            }
        }
    } else if (typeof minecraft.saveWorld === "function") {
        minecraft.saveWorld();
    }
}

export function saveBlockState(world, x, y, z, patch) {
    saveBlockStates(world, [{ x, y, z }], patch);
}

// Send a message from a device position on the connected data wire bus.
export function sendSignal(world, fromPos, message) {
    if (!world || !message) return;
    if (messageQueue.length >= MAX_MESSAGE_QUEUE) return;
    messageQueue.push({
        world,
        from: { x: fromPos.x, y: fromPos.y, z: fromPos.z },
        message: {
            from: message.from === undefined || message.from === null ? "" : String(message.from),
            to: message.to === undefined || message.to === null || message.to === "" ? "*" : String(message.to),
            type: message.type === undefined || message.type === null ? "" : String(message.type),
            data: message.data === undefined ? null : message.data
        }
    });
}

function deviceAddress(device, state) {
    if (state.id) return state.id;
    if (device.block && device.block.isJavaScriptComputer) {
        return `computer@${device.x},${device.y},${device.z}`;
    }
    return "";
}

export function collectReachableDevices(world, origin) {
    const devices = new Map();
    const visited = new Set();
    const queue = [];

    for (const [dx, dy, dz] of NEIGHBORS) {
        const nx = origin.x + dx;
        const ny = origin.y + dy;
        const nz = origin.z + dz;
        const key = keyOf(nx, ny, nz);
        const block = safeBlockObject(world, nx, ny, nz);
        if (!block) continue;
        if (block.isDataWire) {
            if (!visited.has(key)) {
                visited.add(key);
                queue.push([nx, ny, nz]);
            }
        } else if (block.isSignalDevice) {
            devices.set(key, { x: nx, y: ny, z: nz, block });
        }
    }

    while (queue.length > 0 && visited.size < MAX_DEVICE_VISITS) {
        const [x, y, z] = queue.shift();
        for (const [dx, dy, dz] of NEIGHBORS) {
            const nx = x + dx;
            const ny = y + dy;
            const nz = z + dz;
            const key = keyOf(nx, ny, nz);
            if (visited.has(key)) continue;
            const block = safeBlockObject(world, nx, ny, nz);
            if (!block) continue;
            if (block.isDataWire) {
                visited.add(key);
                queue.push([nx, ny, nz]);
            } else if (block.isSignalDevice) {
                visited.add(key);
                devices.set(key, { x: nx, y: ny, z: nz, block });
            }
        }
    }

    return devices;
}

function getComputerRuntime(x, y, z) {
    const key = keyOf(x, y, z);
    let runtime = computers.get(key);
    if (!runtime) {
        runtime = {
            x, y, z,
            code: null,
            rawId: null,
            address: "",
            signalHandlers: [],
            tickHandlers: [],
            error: null
        };
        computers.set(key, runtime);
    }
    return runtime;
}

function compileComputer(runtime, state, world) {
    const address = state.id || `computer@${runtime.x},${runtime.y},${runtime.z}`;
    runtime.code = state.code;
    runtime.rawId = state.id;
    runtime.address = address;
    runtime.error = null;

    const signalHandlers = [];
    const tickHandlers = [];
    runtime.signalHandlers = signalHandlers;
    runtime.tickHandlers = tickHandlers;

    const send = (to, type, data) => {
        sendSignal(world, { x: runtime.x, y: runtime.y, z: runtime.z }, {
            from: address,
            to,
            type,
            data
        });
    };
    const onSignal = (handler) => {
        if (typeof handler === "function") signalHandlers.push(handler);
    };
    const onTick = (handler) => {
        if (typeof handler === "function") tickHandlers.push(handler);
    };
    const log = (...args) => {
        try {
            console.log(`[JavaScript Computer ${address}]`, ...args);
        } catch (e) {
        }
    };
    // Small helper for 3D WebGL scenes on a TV.
    const tv3d = (target) => ({
        begin: (data) => send(target, "tv:gl:begin", data || {}),
        box: (data) => send(target, "tv:gl:box", data || {}),
        mesh: (data) => send(target, "tv:gl:mesh", data || {}),
        end: () => send(target, "tv:gl:end", {}),
        off: () => send(target, "tv:off")
    });
    const api = { id: address, x: runtime.x, y: runtime.y, z: runtime.z, send, tv3d };

    try {
        const runner = new Function("send", "onSignal", "onTick", "log", "api", "tv3d", `"use strict";\n${state.code || ""}`);
        runner(send, onSignal, onTick, log, api, tv3d);
    } catch (err) {
        runtime.error = err;
        console.warn("[JavaScript Computer] code error:", err);
    }
}

function dispatchSignal(world, device, message) {
    const block = device.block;
    if (!block) return;

    if (block.isJavaScriptComputer) {
        const state = readBlockState(world, device.x, device.y, device.z);
        const runtime = getComputerRuntime(device.x, device.y, device.z);
        if (runtime.code !== state.code || runtime.rawId !== state.id) {
            compileComputer(runtime, state, world);
        }
        for (const handler of runtime.signalHandlers.slice()) {
            try {
                handler(message);
            } catch (err) {
                runtime.error = err;
                console.warn("[JavaScript Computer] signal error:", err);
            }
        }
        return;
    }

    if (typeof block.onSignal === "function") {
        try {
            block.onSignal(world, device.x, device.y, device.z, message);
        } catch (err) {
            console.warn("[Signal] device error:", err);
        }
    }
}

function drainMessages(world) {
    let processed = 0;
    while (messageQueue.length > 0 && processed < MAX_MESSAGES_PROCESSED) {
        const item = messageQueue.shift();
        processed++;
        if (item.world !== world) continue;

        const devices = collectReachableDevices(world, item.from);
        for (const device of devices.values()) {
            const state = readBlockState(world, device.x, device.y, device.z);
            const address = deviceAddress(device, state);
            if (!address) continue;

            const to = item.message.to;
            if (to !== "*" && to !== address) continue;
            dispatchSignal(world, device, item.message);
        }
    }
}

// Call every game tick from World.onTick.
export function tickSignalNetwork(world) {
    if (!world) return;

    if (world !== activeWorld) {
        activeWorld = world;
        computers.clear();
        messageQueue.length = 0;
        lastComputerTick = 0;
    }

    drainMessages(world);

    const now = nowMs();
    if (lastComputerTick > 0 && now - lastComputerTick < COMPUTER_TICK_MS) {
        return;
    }
    const dt = lastComputerTick > 0 ? now - lastComputerTick : COMPUTER_TICK_MS;
    lastComputerTick = now;

    const inventories = world.blockInventories;
    if (!inventories) return;

    const entries = Array.from(inventories.entries());
    for (const [key, entry] of entries) {
        if (!entry || typeof entry !== "object") continue;
        if (typeof entry.code !== "string" && typeof entry.id !== "string") continue;
        const pos = parseKey(key);
        if (!pos) continue;

        const block = safeBlockObject(world, pos.x, pos.y, pos.z);
        if (!block || !block.isJavaScriptComputer) continue;

        const state = readBlockState(world, pos.x, pos.y, pos.z);
        const runtime = getComputerRuntime(pos.x, pos.y, pos.z);
        if (runtime.code !== state.code || runtime.rawId !== state.id) {
            compileComputer(runtime, state, world);
        }

        if (runtime.tickHandlers.length === 0) continue;
        for (const handler of runtime.tickHandlers.slice()) {
            try {
                handler(dt);
            } catch (err) {
                runtime.error = err;
                console.warn("[JavaScript Computer] tick error:", err);
            }
        }
    }

    drainMessages(world);
}
