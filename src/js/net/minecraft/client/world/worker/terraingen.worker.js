
import { generateColumnData } from "../generator/ColumnGenerator.js";
import { BlockRegistry } from "../block/BlockRegistry.js";
import { BiomeRegistry } from "../biome/BiomeRegistry.js";

if (!BlockRegistry.init) {
    BlockRegistry.create();
}

if (!BiomeRegistry.init) {
    BiomeRegistry.create();
}

const SECTION_COUNT = 16;
const SECTION_BLOCK_BYTES = 16 * 16 * 16 * 2;
const SECTION_LIGHT_BYTES = (16 * 16 * 16) / 2;
const SECTION_BYTES = SECTION_BLOCK_BYTES + SECTION_LIGHT_BYTES * 2;

function buildPayload(blocks, blocksData) {
    const data = new Uint8Array(SECTION_COUNT * SECTION_BYTES);
    const view = new DataView(data.buffer, 0, data.length);

    for (let y = 0; y < 256; y++) {
        const sectionOffset = (y >> 4) * SECTION_BYTES;
        const yBase = y << 8;

        for (let z = 0; z < 16; z++) {
            for (let x = 0; x < 16; x++) {
                const index = yBase | (z << 4) | x;
                const id = blocks[index] || 0;
                const meta = blocksData ? (blocksData[index] & 15) : 0;
                const localIndex = ((y & 15) << 8) | (z << 4) | x;
                view.setUint16(sectionOffset + localIndex * 2, ((id << 4) | meta) & 0xFFFF, true);
            }
        }
    }

    for (let section = 0; section < SECTION_COUNT; section++) {
        const start = section * SECTION_BYTES + SECTION_BLOCK_BYTES + SECTION_LIGHT_BYTES;
        data.fill(0xFF, start, start + SECTION_LIGHT_BYTES);
    }

    return data;
}

self.onmessage = (event) => {
    const message = event.data;
    if (!message || message.type !== "generate") {
        return;
    }

    try {
        const column = generateColumnData(message.worldType, message.seed, message.chunkX, message.chunkZ, message.forcePlains === true);
        const data = buildPayload(column.blocks, column.blocksData);
        self.postMessage(
            { type: "generated", x: message.chunkX, z: message.chunkZ, mask: 0xFFFF, data: data },
            [data.buffer]
        );
    } catch (error) {
        self.postMessage({
            type: "error",
            x: message.chunkX,
            z: message.chunkZ,
            message: error && error.message ? error.message : String(error)
        });
    }
};
