
import Primer from "./Primer.js";
import WorldGenerator from "./WorldGenerator.js";
import HellWorldGenerator from "./HellWorldGenerator.js";
import BobWorldGenerator from "./BobWorldGenerator.js";
import IslandsWorldGenerator from "./IslandsWorldGenerator.js";
import Random from "../../../util/Random.js";
import Long from "../../../../../../../libraries/long.js";

export const COLUMN_BLOCK_COUNT = 16 * 256 * 16;

export function seedTextToLong(seedText) {
    const seed = String(seedText ?? "");
    if (seed.length === 0) {
        return new Random().nextLong();
    }
    if (isNaN(seed)) {
        let h = 0;
        for (let i = 0; i < seed.length; i++) {
            h = 31 * h + seed.charCodeAt(i);
        }
        return Long.fromNumber(h);
    }
    return Long.fromString(seed);
}

export function flatBlockId(worldY) {
    if (worldY === 0) return 7;              
    if (worldY >= 1 && worldY <= 7) return 1; 
    if (worldY === 8) return 3;              
    if (worldY === 9) return 2;              
    return 0;
}

function createGenerator(world, seedLong, worldType) {
    if (worldType === "hellish") {
        return new HellWorldGenerator(world, seedLong);
    }
    if (worldType === "bob") {
        return new BobWorldGenerator(world, seedLong, "bob");
    }
    if (worldType === "islands") {
        return new IslandsWorldGenerator(world, seedLong);
    }
    return new WorldGenerator(world, seedLong, worldType);
}

class ColumnChunk {
    constructor() {
        this.blocks = new Uint16Array(COLUMN_BLOCK_COUNT);
    }

    getBlockAt(x, y, z) {
        return this.blocks[(y << 8) | (z << 4) | x];
    }

    setBlockAt(x, y, z, typeId) {
        this.blocks[(y << 8) | (z << 4) | x] = typeId;
    }
}

class PopulateWorldStub {
    constructor() {
        this.blocks = null;
        this.blocksData = null;
        this.targetX = 0;
        this.targetZ = 0;
        this.worldType = "normal";
        this.seedLong = null;
        this.placed = new Map();
        this.placedData = new Map();
        this.forcePlains = false;
    }

    clearPlaced() {
        this.placed.clear();
        this.placedData.clear();
    }

    getBlockDataAt(x, y, z) {
        if (y < 0 || y >= 256) return 0;
        const key = x + "," + y + "," + z;
        if (this.placedData.has(key)) return this.placedData.get(key);
        if ((x >> 4) === this.targetX && (z >> 4) === this.targetZ && this.blocksData) {
            return this.blocksData[(y << 8) | ((z & 15) << 4) | (x & 15)];
        }
        return 0;
    }

    baseBlocks(x, z) {
        return getBaseColumn(this.worldType, this.seedLong, x >> 4, z >> 4, this.forcePlains);
    }

    getBlockAt(x, y, z) {
        if (y < 0 || y >= 256) return 0;
        const key = x + "," + y + "," + z;
        if (this.placed.has(key)) return this.placed.get(key);
        if ((x >> 4) === this.targetX && (z >> 4) === this.targetZ) {
            return this.blocks[(y << 8) | ((z & 15) << 4) | (x & 15)];
        }
        const blocks = this.baseBlocks(x, z);
        if (!blocks) return 0;
        return blocks[(y << 8) | ((z & 15) << 4) | (x & 15)];
    }

    setBlockAt(x, y, z, typeId, data = 0) {
        if (y < 0 || y >= 256) return;
        const key = x + "," + y + "," + z;
        this.placed.set(key, typeId);
        if (data) {
            this.placedData.set(key, data & 15);
        } else {
            this.placedData.delete(key);
        }
        if ((x >> 4) !== this.targetX || (z >> 4) !== this.targetZ) return;
        const index = (y << 8) | ((z & 15) << 4) | (x & 15);
        this.blocks[index] = typeId;
        if (this.blocksData) this.blocksData[index] = data & 15;
    }

    getHeightAt(x, z) {
        const blocks = this.baseBlocks(x, z);
        if (!blocks) return 0;
        const lx = x & 15;
        const lz = z & 15;
        for (let y = 255; y >= 0; y--) {
            if (blocks[(y << 8) | (lz << 4) | lx] !== 0) return y + 1;
        }
        return 0;
    }

    getHighestBlockAt(x, z) {
        return this.getHeightAt(x, z) - 1;
    }
}

const baseColumns = new Map();
const BASE_CACHE_MAX = 256;
const populateStub = new PopulateWorldStub();

const generatorCache = new Map();

function getGenerator(worldType, seedLong, forPopulate, forcePlains = false) {
    const key = `${worldType}:${seedLong.toString()}:${forPopulate ? "p" : "b"}:${forcePlains ? "plains" : ""}`;
    let generator = generatorCache.get(key);
    if (generator === undefined) {
        const world = { seed: seedLong, getBlockAt: () => 0 };
        generator = createGenerator(world, seedLong, worldType);
        generator.forcePlains = forcePlains === true;
        generatorCache.set(key, generator);
    }
    return generator;
}

function generateBaseColumn(worldType, seedLong, chunkX, chunkZ, forcePlains = false) {
    const generator = getGenerator(worldType, seedLong, false, forcePlains);
    const chunk = new ColumnChunk();
    const primer = new Primer(chunk);

    generator.random.setSeed(chunkX * 0x4f9939f508 + chunkZ * 0x1ef1565bd5);
    generator.generateInChunk(chunkX, chunkZ, primer);

    if (forcePlains) {
        flattenPlainsColumn(chunk.blocks, chunkX * 16, chunkZ * 16);
    }

    return chunk.blocks;
}

function flattenPlainsColumn(blocks, originX, originZ) {
    const BASE_TOP = 96;
    const STONE = 1;
    const GRASS = 2;
    const DIRT = 3;
    const BEDROCK = 7;

    blocks.fill(0);

    for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
            const wx = originX + lx;
            const wz = originZ + lz;
            const hill = Math.sin(wx * 0.12) + Math.cos(wz * 0.12) > 1.0 ? 1 : 0;
            const top = BASE_TOP + hill;

            for (let y = 0; y <= top; y++) {
                let id = STONE;
                if (y === 0) id = BEDROCK;
                else if (y === top) id = GRASS;
                else if (y >= top - 3) id = DIRT;

                blocks[(y << 8) | (lz << 4) | lx] = id;
            }
        }
    }
}

function getBaseColumn(worldType, seedLong, chunkX, chunkZ, forcePlains = false) {
    const key = `${worldType}:${seedLong.toString()}:${chunkX},${chunkZ}:${forcePlains ? "plains" : ""}`;
    let blocks = baseColumns.get(key);
    if (blocks !== undefined) {
        return blocks;
    }

    blocks = generateBaseColumn(worldType, seedLong, chunkX, chunkZ, forcePlains);
    baseColumns.set(key, blocks);
    if (baseColumns.size > BASE_CACHE_MAX) {
        const oldest = baseColumns.keys().next().value;
        baseColumns.delete(oldest);
    }
    return blocks;
}

export function generateBaseBlocks(worldType, seedText, chunkX, chunkZ, forcePlains = false) {
    return getBaseColumn(worldType, seedTextToLong(seedText), chunkX, chunkZ, forcePlains);
}

export function generateColumnData(worldType, seedText, chunkX, chunkZ, forcePlains = false) {
    const seedLong = seedTextToLong(seedText);
    const blocks = new Uint16Array(getBaseColumn(worldType, seedLong, chunkX, chunkZ, forcePlains));
    const blocksData = new Uint8Array(COLUMN_BLOCK_COUNT);

    const populateGenerator = getGenerator(worldType, seedLong, true, forcePlains);
    populateStub.blocks = blocks;
    populateStub.blocksData = blocksData;
    populateStub.targetX = chunkX;
    populateStub.targetZ = chunkZ;
    populateStub.worldType = worldType;
    populateStub.seedLong = seedLong;
    populateStub.forcePlains = forcePlains === true;
    populateGenerator.world = populateStub;

    populateStub.clearPlaced();
    if (typeof populateGenerator.populateVillage === "function") {
        for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
                populateGenerator.populateVillage(chunkX + dx, chunkZ + dz);
            }
        }
    }
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            populateGenerator.populateChunk(chunkX + dx, chunkZ + dz, true);
        }
    }

    return {blocks, blocksData};
}

export function generateColumnBlocks(worldType, seedText, chunkX, chunkZ) {
    return generateColumnData(worldType, seedText, chunkX, chunkZ).blocks;
}
