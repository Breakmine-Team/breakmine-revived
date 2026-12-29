
const CHUNK_SIZE = 16;
const SECTION_VOLUME = CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE;
const SECTION_BLOCK_BYTES = SECTION_VOLUME * 2;
const SECTION_LIGHT_BYTES = SECTION_VOLUME / 2;
const SECTION_BYTES = SECTION_BLOCK_BYTES + SECTION_LIGHT_BYTES * 2;
const SECTION_AMOUNT = 16;

const MIN_VIEW_DISTANCE = 2;
const MAX_VIEW_DISTANCE = 8;
const DEFAULT_VIEW_DISTANCE = 2;

function toInt(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.floor(number) : null;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

export function parseTerrainDescriptor(message) {
    if (!message || typeof message !== "object") {
        return null;
    }

    const viewDistance = clamp(
        toInt(message.viewDistance) ?? DEFAULT_VIEW_DISTANCE,
        MIN_VIEW_DISTANCE,
        MAX_VIEW_DISTANCE
    );

    if (message.generator === "normal" || message.generator === "hellish") {
        const seed = String(message.seed ?? "").trim();
        if (seed.length === 0) {
            return null;
        }
        return {
            generator: message.generator,
            seed: seed,
            viewDistance: viewDistance,
            skyLight: message.skyLight !== false
        };
    }

    if (message.generator !== "flat") {
        return null;
    }

    const layers = [];
    if (Array.isArray(message.layers)) {
        for (const rawLayer of message.layers) {
            if (!rawLayer || typeof rawLayer !== "object") continue;

            const block = toInt(rawLayer.block);
            if (block === null || block < 0 || block > 4095) continue;

            let from = toInt(rawLayer.from ?? rawLayer.y);
            let to = toInt(rawLayer.to ?? rawLayer.from ?? rawLayer.y);
            if (from === null || to === null) continue;

            if (from > to) {
                const swap = from;
                from = to;
                to = swap;
            }

            layers.push({
                from: clamp(from, 0, 255),
                to: clamp(to, 0, 255),
                block: block,
                metadata: clamp(toInt(rawLayer.metadata) ?? 0, 0, 15)
            });
        }
    }

    return {
        generator: "flat",
        viewDistance: viewDistance,
        skyLight: message.skyLight !== false,
        layers: layers
    };
}

export function buildTerrainPayload(descriptor) {
    let maxY = 0;
    for (const layer of descriptor.layers) {
        maxY = Math.max(maxY, layer.to);
    }

    const sections = clamp(Math.floor(maxY / CHUNK_SIZE) + 1, 1, SECTION_AMOUNT);
    const mask = ((1 << sections) - 1) & 0xFFFF;

    const data = new Uint8Array(sections * SECTION_BYTES);
    const view = new DataView(data.buffer);

    for (const layer of descriptor.layers) {
        const state = ((layer.block & 0xFFF) << 4) | (layer.metadata & 0xF);
        const lastY = Math.min(layer.to, sections * CHUNK_SIZE - 1);

        for (let y = layer.from; y <= lastY; y++) {
            const section = y >> 4;
            const offset = section * SECTION_BYTES + (y & 15) * CHUNK_SIZE * CHUNK_SIZE * 2;

            for (let i = 0; i < CHUNK_SIZE * CHUNK_SIZE; i++) {
                view.setUint16(offset + i * 2, state, true);
            }
        }
    }

    if (descriptor.skyLight) {
        for (let section = 0; section < sections; section++) {
            const start = section * SECTION_BYTES + SECTION_BLOCK_BYTES + SECTION_LIGHT_BYTES;
            data.fill(0xFF, start, start + SECTION_LIGHT_BYTES);
        }
    }

    return { data, mask };
}

let queuedDescriptor = null;

export function clearQueuedTerrain() {
    queuedDescriptor = null;
}

export function queueTerrain(world, descriptor) {
    if (!descriptor) {
        return false;
    }

    if (applyTerrain(world, descriptor)) {
        queuedDescriptor = null;
        return true;
    }

    queuedDescriptor = descriptor;
    return false;
}

export function applyQueuedTerrain(world) {
    if (queuedDescriptor === null || !world) {
        return false;
    }

    if (!applyTerrain(world, queuedDescriptor)) {
        return false;
    }

    queuedDescriptor = null;
    return true;
}

function applyTerrain(world, descriptor) {
    if (!world || typeof world.getChunkProvider !== "function") {
        return false;
    }

    const provider = world.getChunkProvider();
    if (!provider || typeof provider.setTerrain !== "function") {
        return false;
    }

    provider.setTerrain(descriptor);

    const spawn = world.spawn || { x: 0, z: 0 };
    provider.updateTerrainChunks(spawn.x, spawn.z);
    return true;
}
