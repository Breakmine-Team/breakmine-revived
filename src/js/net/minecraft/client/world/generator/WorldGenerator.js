import NoiseGeneratorOctaves from "./noise/NoiseGeneratorOctaves.js";
import Primer from "./Primer.js";
import CaveGenerator from "./structure/CaveGenerator.js";
import RavineGenerator from "./structure/RavineGenerator.js";
import {BlockRegistry} from "../block/BlockRegistry.js";
import Block from "../block/Block.js";
import BlockLeave from "../block/type/BlockLeave.js";
import BlockLog from "../block/type/BlockLog.js";
import BlockLogBark from "../block/type/BlockLogBark.js";
import TreeGenerator from "./structure/TreeGenerator.js";
import BigTreeGenerator from "./structure/BigTreeGenerator.js";
import Generator from "./Generator.js";
import UndergroundHouseGenerator from "./structure/UndergroundHouseGenerator.js";
import DockGenerator from "./structure/DockGenerator.js";
import {BiomeRegistry} from "../biome/BiomeRegistry.js";

const AIR_ID = 0;

export default class WorldGenerator extends Generator {

    constructor(world, seed, worldType = "normal") {
        super(world, seed);

        this.amplified = worldType === "amplified";

        this.STONE_ID = BlockRegistry.STONE.getId();
        this.WATER_ID = BlockRegistry.WATER.getId();
        this.GRASS_ID = BlockRegistry.GRASS.getId();
        this.DIRT_ID = BlockRegistry.DIRT.getId();
        this.PODZOL_ID = BlockRegistry.PODZOL.getId();
        this.BEDROCK_ID = BlockRegistry.BEDROCK.getId();
        this.SAND_ID = BlockRegistry.SAND.getId();
        this.CLAY_ID = BlockRegistry.CLAY.getId();
        this.GRAVEL_ID = BlockRegistry.GRAVEL.getId();
        this.COAL_ORE_ID = BlockRegistry.COAL_ORE.getId();
        this.IRON_ORE_ID = BlockRegistry.IRON_ORE.getId();
        this.GOLD_ORE_ID = BlockRegistry.GOLD_ORE.getId();
        this.DIAMOND_ORE_ID = BlockRegistry.DIAMOND_ORE.getId();
        this.EMERALD_ORE_ID = BlockRegistry.EMERALD_ORE.getId();
        this.SAPPHIRE_ORE_ID = BlockRegistry.SAPPHIRE_ORE.getId();
        this.BLUESTONE_ORE_ID = BlockRegistry.BLUESTONE_ORE.getId();
        this.URANIUM_ORE_ID = BlockRegistry.URANIUM_ORE.getId();
        this.SNOW_ID = BlockRegistry.SNOW.getId();
        this.SNOW_LAYER_ID = BlockRegistry.SNOW_LAYER.getId();
        this.ICE_ID = BlockRegistry.ICE.getId();

        this.COMMON_FLOWER_IDS = [
            BlockRegistry.FLOWER_ROSE.getId(),
            BlockRegistry.FLOWER_DANDELION.getId(),
            BlockRegistry.FLOWER_RED_TULIP.getId(),
            BlockRegistry.FLOWER_ORANGE_TULIP.getId(),
            BlockRegistry.FLOWER_WHITE_TULIP.getId(),
            BlockRegistry.FLOWER_PINK_TULIP.getId(),
        ];
        this.RARE_FLOWER_IDS = [
            BlockRegistry.FLOWER_BLUE_ORCHID.getId(),
            BlockRegistry.FLOWER_ALLIUM.getId(),
            BlockRegistry.FLOWER_AZURE_BLUET.getId(),
            BlockRegistry.FLOWER_OXEYE_DAISY.getId(),
            BlockRegistry.FLOWER_CORNFLOWER.getId(),
            BlockRegistry.FLOWER_WITHER_ROSE.getId(),
        ];
        this.GRASS_PLANT_ID = BlockRegistry.GRASS_PLANT.getId();
        this.LOG_ID = BlockRegistry.LOG.getId();
        this.LEAVE_ID = BlockRegistry.LEAVE.getId();

        this.caveGenerator = new CaveGenerator(world, seed);
        this.ravineGenerator = new RavineGenerator(world, seed);

        this.terrainGenerator4 = new NoiseGeneratorOctaves(this.random, 16);
        this.terrainGenerator5 = new NoiseGeneratorOctaves(this.random, 16);
        this.terrainGenerator3 = new NoiseGeneratorOctaves(this.random, 8);

        this.natureGenerator1 = new NoiseGeneratorOctaves(this.random, 4);
        this.natureGenerator2 = new NoiseGeneratorOctaves(this.random, 4);

        this.terrainGenerator1 = new NoiseGeneratorOctaves(this.random, 10);
        this.terrainGenerator2 = new NoiseGeneratorOctaves(this.random, 16);

        this.populationNoiseGenerator = new NoiseGeneratorOctaves(this.random, 8);

        this.biomeGenerator = new NoiseGeneratorOctaves(this.random, 4);
        this.humidityGenerator = new NoiseGeneratorOctaves(this.random, 4);

        this.seaLevel = 120;

        this.RED_SAND_ID = BlockRegistry.RED_SAND.getId();
        this.TERRACOTTA_ID = BlockRegistry.TERRACOTTA.getId();
        this.ORANGE_TERRACOTTA_ID = BlockRegistry.ORANGE_TERRACOTTA.getId();
        this.YELLOW_TERRACOTTA_ID = BlockRegistry.YELLOW_TERRACOTTA.getId();
        this.BROWN_TERRACOTTA_ID = BlockRegistry.BROWN_TERRACOTTA.getId();
        this.RED_TERRACOTTA_ID = BlockRegistry.RED_TERRACOTTA.getId();
        this.WHITE_TERRACOTTA_ID = BlockRegistry.WHITE_TERRACOTTA.getId();
        this.LIGHT_GRAY_TERRACOTTA_ID = BlockRegistry.LIGHT_GRAY_TERRACOTTA.getId();

        // One band list per world, shared by every mesa column.
        this.mesaBandNoise = new NoiseGeneratorOctaves(this.random, 1);
        this.random.setSeed(seed);
        this.mesaBands = this.buildMesaBands();
    }

    isTreeBlock(typeId) {
        if (typeId === 0) return false;
        const block = Block.getById(typeId);
        return block instanceof BlockLeave || block instanceof BlockLog || block instanceof BlockLogBark;
    }

    // True when any tree block stands above the given point in this column.
    hasTreeAbove(x, z, fromY) {
        for (let y = fromY; y < 256; y++) {
            if (this.isTreeBlock(this.world.getBlockAt(x, y, z))) return true;
        }
        return false;
    }

    buildMesaBands() {
        const bands = new Array(64).fill(this.TERRACOTTA_ID);
        const rand = this.random;

        // Orange bands with gaps of plain terracotta.
        for (let i = 0; i < 64; i++) {
            i += rand.nextInt(5) + 1;
            if (i < 64) bands[i] = this.ORANGE_TERRACOTTA_ID;
        }

        let count = rand.nextInt(4) + 2;
        for (let i = 0; i < count; i++) {
            let len = rand.nextInt(3) + 1;
            let start = rand.nextInt(64);
            for (let l = 0; start + l < 64 && l < len; l++) {
                bands[start + l] = this.YELLOW_TERRACOTTA_ID;
            }
        }

        count = rand.nextInt(4) + 2;
        for (let i = 0; i < count; i++) {
            let len = rand.nextInt(3) + 2;
            let start = rand.nextInt(64);
            for (let l = 0; start + l < 64 && l < len; l++) {
                bands[start + l] = this.BROWN_TERRACOTTA_ID;
            }
        }

        count = rand.nextInt(4) + 2;
        for (let i = 0; i < count; i++) {
            let len = rand.nextInt(3) + 1;
            let start = rand.nextInt(64);
            for (let l = 0; start + l < 64 && l < len; l++) {
                bands[start + l] = this.RED_TERRACOTTA_ID;
            }
        }

        // Thin white and light gray bands near the top.
        count = rand.nextInt(3) + 3;
        let cursor = 0;
        for (let i = 0; i < count; i++) {
            cursor += rand.nextInt(16) + 4;
            for (let l = 0; cursor + l < 64 && l < 1; l++) {
                bands[cursor + l] = this.WHITE_TERRACOTTA_ID;
                if (cursor + l > 1 && rand.nextInt(2) === 0) {
                    bands[cursor + l - 1] = this.LIGHT_GRAY_TERRACOTTA_ID;
                }
                if (cursor + l < 63 && rand.nextInt(2) === 0) {
                    bands[cursor + l + 1] = this.LIGHT_GRAY_TERRACOTTA_ID;
                }
            }
        }

        return bands;
    }

    getMesaBandId(x, y, z) {
        const offset = Math.round(this.mesaBandNoise.perlin(x * 0.001953125, z * 0.001953125) * 2);
        const index = ((y + offset) % 64 + 64) % 64;
        return this.mesaBands[index];
    }

    getMesaSurfaceId() {
        return this.RED_SAND_ID;
    }

    getMesaInnerId(x, y, z) {
        if (y < this.seaLevel - 1) {
            return this.ORANGE_TERRACOTTA_ID;
        }
        return this.getMesaBandId(x, y, z);
    }

    // Biomes follow the biome temperature/humidity table. The temperature
    // noise picks one climate band, and the humidity noise picks a biome in
    // that band whose own temperature and humidity match it. Freezing biomes
    // stay in the cold band and mesa/desert stay in the hot band, so a mesa
    // can never touch a snowy biome: cool and temperate bands sit between.
    getBiomeAt(x, z) {
        const R = BiomeRegistry;
        // Use one smooth octave for both climate fields. The full multi-octave
        // noise jumps too fast, which let a hot and a freezing band touch.
        const t = this.biomeGenerator.generatorCollection[0].perlin(x * 0.003, z * 0.003);
        const h = this.humidityGenerator.generatorCollection[0].perlin(x * 0.006, z * 0.006);

        // Freezing climate: biome temperatures 0.05 and below.
        if (t < -0.3) {
            if (h < -0.55) return R.FROZEN_OCEAN;
            if (h < -0.42) return R.FROZEN_RIVER;
            if (h < -0.28) return R.ICE_MOUNTAINS;
            if (h < -0.12) return R.ICE_PLAINS;
            if (h < 0.02) return R.COLD_TAIGA;
            if (h < 0.14) return R.COLD_TAIGA_HILLS;
            if (h < 0.26) return R.ICE_PLAINS_SPIKES;
            if (h < 0.38) return R.COLD_BEACH;
            if (h < 0.5) return R.COLD_TAIGA_M;
            return R.ICE_MOUNTAINS;
        }

        // Cool climate: biome temperatures around 0.2 to 0.3.
        if (t < 0.0) {
            if (h < -0.55) return R.EXTREME_HILLS_EDGE;
            if (h < -0.42) return R.EXTREME_HILLS;
            if (h < -0.3) return R.EXTREME_HILLS_PLUS;
            if (h < -0.18) return R.EXTREME_HILLS_M;
            if (h < -0.06) return R.EXTREME_HILLS_PLUS_M;
            if (h < 0.06) return R.STONE_BEACH;
            if (h < 0.18) return R.TAIGA_HILLS;
            if (h < 0.3) return R.TAIGA_M;
            if (h < 0.44) return R.MEGA_TAIGA;
            if (h < 0.56) return R.MEGA_TAIGA_HILLS;
            if (h < 0.68) return R.MEGA_SPRUCE_TAIGA;
            if (h < 0.78) return R.REDWOOD_TAIGA_HILLS_M;
            if (h < 0.9) return R.TAIGA;
            return R.MEGA_TAIGA;
        }

        // Temperate climate: biome temperatures around 0.5 to 0.8.
        if (t < 0.22) {
            if (h < -0.42) return R.SUNFLOWER_PLAINS;
            if (h < -0.28) return R.PLAINS;
            if (h < -0.16) return R.BEACH;
            if (h < -0.06) return R.FOREST;
            if (h < 0.02) return R.FOREST_HILLS;
            if (h < 0.1) return R.FLOWER_FOREST;
            if (h < 0.2) return R.BIRCH_FOREST;
            if (h < 0.28) return R.BIRCH_FOREST_HILLS;
            if (h < 0.36) return R.BIRCH_FOREST_M;
            if (h < 0.44) return R.BIRCH_FOREST_HILLS_M;
            if (h < 0.52) return R.ROOFED_FOREST;
            if (h < 0.6) return R.ROOFED_FOREST_M;
            if (h < 0.68) return R.SWAMPLAND;
            if (h < 0.74) return R.SWAMPLAND_M;
            if (h < 0.82) return R.RIVER;
            if (h < 0.88) return R.OCEAN;
            return R.DEEP_OCEAN;
        }

        // Hot climate: biome temperatures 0.8 and above. Dry air gives mesa,
        // desert and savanna; wet air gives jungle and mushroom island.
        if (h < -0.62) return R.MESA;
        if (h < -0.55) return R.MESA_PLATEAU_F;
        if (h < -0.49) return R.MESA_PLATEAU;
        if (h < -0.43) return R.MESA_PLATEAU_F_M;
        if (h < -0.37) return R.MESA_PLATEAU_M;
        if (h < -0.31) return R.MESA_BRYCE;
        if (h < -0.25) return R.DESERT_HILLS;
        if (h < -0.18) return R.DESERT;
        if (h < -0.11) return R.DESERT_M;
        if (h < -0.04) return R.SAVANNA_PLATEAU;
        if (h < 0.04) return R.SAVANNA;
        if (h < 0.09) return R.SAVANNA_M;
        if (h < 0.14) return R.SAVANNA_PLATEAU_M;
        if (h < 0.2) return R.PLAINS;
        if (h < 0.28) return R.BEACH;
        if (h < 0.34) return R.JUNGLE_EDGE;
        if (h < 0.42) return R.JUNGLE_EDGE_M;
        if (h < 0.5) return R.JUNGLE_HILLS;
        if (h < 0.58) return R.JUNGLE;
        if (h < 0.66) return R.JUNGLE_M;
        if (h < 0.74) return R.MUSHROOM_ISLAND_SHORE;
        if (h < 0.82) return R.MUSHROOM_ISLAND;
        if (h < 0.9) return R.RIVER;
        if (h < 0.95) return R.OCEAN;
        return R.DEEP_OCEAN;
    }

    getBiomeBlockId(key, fallbackId) {
        if (!key) return fallbackId;
        const block = BlockRegistry[key];
        return block && typeof block.getId === 'function' ? block.getId() : fallbackId;
    }

    newChunk(world, chunkX, chunkZ, ChunkClass) {
        this.random.setSeed(chunkX * 0x4f9939f508 + chunkZ * 0x1ef1565bd5);

        let chunk = new ChunkClass(world, chunkX, chunkZ);
        let primer = new Primer(chunk);

        this.generateInChunk(chunkX, chunkZ, primer);

        this.generateBiomes(chunkX, chunkZ, chunk);

        chunk.generateSkylightMap();
        chunk.generateBlockLightMap();

        return chunk;
    }

    generateBiomes(chunkX, chunkZ, chunk) {
        let absoluteX = chunkX * 16;
        let absoluteZ = chunkZ * 16;

        for (let x = 0; x < 16; x++) {
            for (let z = 0; z < 16; z++) {
                let worldX = absoluteX + x;
                let worldZ = absoluteZ + z;
                let biome = this.getBiomeAt(worldX, worldZ);
                chunk.setBiomeAt(x, z, biome.id);
            }
        }
    }

    generateInChunk(chunkX, chunkZ, primer) {
        this.generateTerrain(chunkX, chunkZ, primer);
        this.naturalize(chunkX, chunkZ, primer);

        this.caveGenerator.generateInChunk(chunkX, chunkZ, primer);
        this.ravineGenerator.generateInChunk(chunkX, chunkZ, primer);
        // Slime blocks go in last, after caves and ravines are carved, so they
        // only replace surviving stone and never hang in carved air.
        this.caveGenerator.generateSlimeBlocks(chunkX, chunkZ, primer);
        this.generateOres(chunkX, chunkZ, primer);
        this.freezeSnowyWater(chunkX, chunkZ, primer);
    }

    // Cold biomes freeze the top water block of each column into ice.
    freezeSnowyWater(chunkX, chunkZ, primer) {
        const absoluteX = chunkX * 16;
        const absoluteZ = chunkZ * 16;

        for (let x = 0; x < 16; x++) {
            for (let z = 0; z < 16; z++) {
                const biome = this.getBiomeAt(absoluteX + x, absoluteZ + z);
                if (!biome || !biome.isSnowy()) {
                    continue;
                }

                for (let y = 255; y >= 1; y--) {
                    const id = primer.get(x, y, z);
                    if (id === AIR_ID) {
                        continue;
                    }
                    if (id === this.WATER_ID) {
                        primer.set(x, y, z, this.ICE_ID);
                    }
                    break;
                }
            }
        }
    }

    populateChunk(chunkX, chunkZ) {
        this.setChunkSeed(chunkX, chunkZ);

        let absoluteX = chunkX * 16;
        let absoluteZ = chunkZ * 16;
        let treeSeed = this.random.seed;
        const centerBiome = this.getBiomeAt(absoluteX + 8, absoluteZ + 8);
        const isJungle = !!centerBiome && centerBiome.tree === 'jungle';
        let treeAttempts = centerBiome ? (centerBiome.trees ?? 0) : 0;
        if (treeAttempts < 0) treeAttempts = 0;

        for (let i = 0; i < treeAttempts; i++) {
            let totalX = absoluteX + this.random.nextInt(16) + 8;
            let totalZ = absoluteZ + this.random.nextInt(16) + 8;
            let totalY = this.world.getHeightAt(totalX, totalZ);
            if (totalY <= 0 || totalY >= 255) continue;

            // Jungle chunks use their centre biome so the whole chunk fills
            // with trees, even where the narrow jungle patch noise changes.
            let biome = isJungle ? centerBiome : this.getBiomeAt(totalX, totalZ);
            const treeType = biome ? biome.tree : null;
            if (!treeType) continue;

            const roll = this.random.nextInt(100);
            let tg;
            if (treeType === 'oak') {
                tg = roll < 10
                    ? new BigTreeGenerator(this.world, treeSeed, 'oak')
                    : new TreeGenerator(this.world, treeSeed, 'oak');
            } else if (treeType === 'birch') {
                tg = new TreeGenerator(this.world, treeSeed, 'birch');
            } else if (treeType === 'spruce') {
                tg = new TreeGenerator(this.world, treeSeed, roll < 35 ? 'spruce_tall' : 'spruce');
            } else if (treeType === 'mega_spruce') {
                tg = roll < 35
                    ? new TreeGenerator(this.world, treeSeed, 'mega_spruce')
                    : new TreeGenerator(this.world, treeSeed, 'spruce');
            } else if (treeType === 'jungle') {
                if (roll < 8) tg = new BigTreeGenerator(this.world, treeSeed, 'oak');
                else if (roll < 55) tg = new TreeGenerator(this.world, treeSeed, 'mega_jungle');
                else tg = new TreeGenerator(this.world, treeSeed, 'jungle');
            } else if (treeType === 'acacia') {
                tg = roll < 80
                    ? new TreeGenerator(this.world, treeSeed, 'acacia')
                    : new TreeGenerator(this.world, treeSeed, 'oak');
            } else if (treeType === 'dark_oak') {
                tg = new TreeGenerator(this.world, treeSeed, 'dark_oak');
            } else if (treeType === 'swamp_oak') {
                tg = new TreeGenerator(this.world, treeSeed, 'oak');
            } else {
                tg = new TreeGenerator(this.world, treeSeed, 'oak');
            }
            if (tg.generateAtBlock(totalX, totalY, totalZ)) continue;
            // A mega jungle tree needs 2x2 clear ground. Fall back to a normal
            // jungle tree so dense jungle chunks keep their trees.
            if (treeType === 'jungle' && !(tg instanceof TreeGenerator && tg.style === 'jungle')) {
                new TreeGenerator(this.world, treeSeed, 'jungle').generateAtBlock(totalX, totalY, totalZ);
            }
        }

        let houseGenerator = new UndergroundHouseGenerator(this.world, this.random.seed);
        const UNDERGROUND_Y = 40; 
        const RARE_CHANCE_FACTOR = 30;

        if (this.random.nextInt(RARE_CHANCE_FACTOR) === 0) {
            let houseAttempts = 1; 
            for (let i = 0; i < houseAttempts; i++) {
                let totalX = absoluteX + this.random.nextInt(16) + 8;
                let totalZ = absoluteZ + this.random.nextInt(16) + 8;
                let totalY = UNDERGROUND_Y; 

                if (this.world.getBlockAt(totalX, totalY, totalZ) === 0) continue;
                
                let typeIdBelow = this.world.getBlockAt(totalX, totalY, totalZ);
                if (typeIdBelow !== this.STONE_ID) continue;

                houseGenerator.generateAtBlock(totalX, totalY, totalZ);
            }
        }

        let flowerPatches = isJungle ? 4 + this.random.nextInt(4) : this.random.nextInt(2); 
        for (let i = 0; i < flowerPatches; i++) {
            let patchX = absoluteX + this.random.nextInt(16);
            let patchZ = absoluteZ + this.random.nextInt(16);
            let patchCount = isJungle ? 5 + this.random.nextInt(5) : 3 + this.random.nextInt(5); 

            let isDoubleType = this.random.nextInt(10) < 3;
            
            let flowerType1, flowerType2;
            if (this.random.nextInt(4) < 3) {
                flowerType1 = this.COMMON_FLOWER_IDS[this.random.nextInt(this.COMMON_FLOWER_IDS.length)];
            } else {
                flowerType1 = this.RARE_FLOWER_IDS[this.random.nextInt(this.RARE_FLOWER_IDS.length)];
            }
            
            if (isDoubleType) {
                if (this.random.nextInt(4) < 3) {
                    flowerType2 = this.COMMON_FLOWER_IDS[this.random.nextInt(this.COMMON_FLOWER_IDS.length)];
                } else {
                    flowerType2 = this.RARE_FLOWER_IDS[this.random.nextInt(this.RARE_FLOWER_IDS.length)];
                }
            }

            for (let j = 0; j < patchCount; j++) {
                let plantX = patchX + this.random.nextInt(7) - 3;
                let plantZ = patchZ + this.random.nextInt(7) - 3;
                let plantY = this.world.getHeightAt(plantX, plantZ);

                if (plantY <= 0 || plantY >= 256) continue;
                if (this.world.getBlockAt(plantX, plantY - 1, plantZ) !== this.GRASS_ID) continue;
                if (this.world.getBlockAt(plantX, plantY, plantZ) !== 0) continue;
                
                let biome = this.getBiomeAt(plantX, plantZ);
                if (biome && biome.isSnowy()) continue;
                const jungleHere = isJungle || (!!biome && biome.tree === 'jungle');
                if (!jungleHere && this.hasTreeAbove(plantX, plantZ, plantY)) continue;

                let plantId;
                if (isDoubleType && this.random.nextInt(2) === 0) {
                    plantId = flowerType2;
                } else {
                    plantId = flowerType1;
                }

                let witherRoseId = BlockRegistry.FLOWER_WITHER_ROSE.getId();
                if (plantId === witherRoseId) {
                    let hasNearbyStone = false;
                    for (let dx = -2; dx <= 2; dx++) {
                        for (let dz = -2; dz <= 2; dz++) {
                            for (let dy = -2; dy <= 1; dy++) {
                                let checkX = plantX + dx;
                                let checkY = plantY + dy;
                                let checkZ = plantZ + dz;
                                if (this.world.getBlockAt(checkX, checkY, checkZ) === this.STONE_ID) {
                                    hasNearbyStone = true;
                                    break;
                                }
                            }
                            if (hasNearbyStone) break;
                        }
                        if (hasNearbyStone) break;
                    }
                    if (!hasNearbyStone) {
                        if (isDoubleType) {
                            plantId = (plantId === flowerType1) ? flowerType2 : flowerType1;
                            if (plantId === witherRoseId) continue;
                        } else {
                            continue; 
                        }
                    }
                }

                this.world.setBlockAt(plantX, plantY, plantZ, plantId);
            }
        }

        let grassPatches = isJungle ? 10 + this.random.nextInt(6) : 2 + this.random.nextInt(3);
        for (let i = 0; i < grassPatches; i++) {
            let patchX = absoluteX + this.random.nextInt(16);
            let patchZ = absoluteZ + this.random.nextInt(16);
            let patchCount = isJungle ? 8 + this.random.nextInt(7) : 3 + this.random.nextInt(5);

            for (let j = 0; j < patchCount; j++) {
                let plantX = patchX + this.random.nextInt(5) - 2;
                let plantZ = patchZ + this.random.nextInt(5) - 2;
                let plantY = this.world.getHeightAt(plantX, plantZ);

                if (plantY <= 0 || plantY >= 256) continue;
                if (this.world.getBlockAt(plantX, plantY - 1, plantZ) !== this.GRASS_ID) continue;
                if (this.world.getBlockAt(plantX, plantY, plantZ) !== 0) continue;

                let biome = this.getBiomeAt(plantX, plantZ);
                if (biome && biome.isSnowy()) continue;
                const jungleHere = isJungle || (!!biome && biome.tree === 'jungle');
                if (!jungleHere && this.hasTreeAbove(plantX, plantZ, plantY)) continue;

                if (jungleHere && this.random.nextInt(5) === 0) {
                    this.world.setBlockAt(plantX, plantY, plantZ, BlockRegistry.BUSH.getId());
                } else {
                    this.world.setBlockAt(plantX, plantY, plantZ, this.GRASS_PLANT_ID);
                }
            }
        }

        for (let x = 0; x < 16; x++) {
            for (let z = 0; z < 16; z++) {
                let worldX = absoluteX + x;
                let worldZ = absoluteZ + z;
                let biome = this.getBiomeAt(worldX, worldZ);

                if (biome && biome.isSnowy()) {
                    let underTree = false;
                    for (let y = 255; y >= this.seaLevel; y--) {
                        let blockId = this.world.getBlockAt(worldX, y, worldZ);
                        if (blockId === 0) continue;

                        if (this.isTreeBlock(blockId)) {
                            underTree = true;
                            continue;
                        }
                        if (underTree) continue;

                        // Only cover the top block of the column.
                        if (this.world.getBlockAt(worldX, y + 1, worldZ) !== 0) continue;

                        let block = Block.getById(blockId);
                        if (block && block.isSolid && block.isSolid()
                            && blockId !== this.SNOW_ID && blockId !== this.SNOW_LAYER_ID) {
                            if (typeof this.world.setBlockAtNoEvents === "function") {
                                this.world.setBlockAtNoEvents(worldX, y + 1, worldZ, this.SNOW_LAYER_ID, 0);
                            } else {
                                this.world.setBlockAt(worldX, y + 1, worldZ, this.SNOW_LAYER_ID, 0);
                            }
                        }
                    }
                }
            }
        }

        let dockGenerator = new DockGenerator(this.world, this.random.seed, this.seaLevel);
        dockGenerator.generateAtChunk(chunkX, chunkZ);

        let clayPatches = 1 + this.random.nextInt(2);
        for (let i = 0; i < clayPatches; i++) {
            let patchX = absoluteX + this.random.nextInt(16);
            let patchZ = absoluteZ + this.random.nextInt(16);

            let floorY = -1;
            for (let y = this.seaLevel; y > 0; y--) {
                if (this.world.getBlockAt(patchX, y, patchZ) === this.WATER_ID) {
                    for (let fy = y - 1; fy > 0; fy--) {
                        let belowId = this.world.getBlockAt(patchX, fy, patchZ);
                        if (belowId !== this.WATER_ID && belowId !== AIR_ID) {
                            floorY = fy;
                            break;
                        }
                    }
                    break;
                }
            }
            if (floorY <= 0) continue;

            let clayCount = 1 + this.random.nextInt(10);
            for (let j = 0; j < clayCount; j++) {
                let clayX = patchX + this.random.nextInt(3) - 1;
                let clayZ = patchZ + this.random.nextInt(3) - 1;
                let clayY = floorY + this.random.nextInt(2);

                if (clayY <= 0 || clayY >= 256) continue;
                let currentId = this.world.getBlockAt(clayX, clayY, clayZ);
                if (currentId !== this.SAND_ID && currentId !== this.RED_SAND_ID && currentId !== this.DIRT_ID && currentId !== this.GRAVEL_ID) continue;
                if (this.world.getBlockAt(clayX, clayY + 1, clayZ) !== this.WATER_ID) continue;

                this.world.setBlockAt(clayX, clayY, clayZ, this.CLAY_ID);
            }
        }

        // Presents turn up now and then on open ground, mostly in snowy biomes.
        const presentBlock = BlockRegistry.PRESENT;
        if (presentBlock && typeof presentBlock.getId === "function") {
            const centerSnowy = centerBiome ? centerBiome.isSnowy() : false;
            const presentChance = centerSnowy ? 0.3 : 0.03;
            if (this.random.nextFloat() < presentChance) {
                const attempts = centerSnowy ? 2 : 1;
                for (let i = 0; i < attempts; i++) {
                    const presentX = absoluteX + this.random.nextInt(16);
                    const presentZ = absoluteZ + this.random.nextInt(16);
                    const placeBiome = this.getBiomeAt(presentX, presentZ);
                    // Outside snowy land, keep the few presents on snowy ground too.
                    if (!centerSnowy && placeBiome && !placeBiome.isSnowy() && this.random.nextInt(4) !== 0) continue;
                    const presentY = this.findPresentPlaceY(presentX, presentZ);
                    if (presentY < 0) continue;
                    this.world.setBlockAt(presentX, presentY, presentZ, presentBlock.getId());
                }
            }
        }
    }

    // Lowest ground that can hold a present. Snow layers are replaced, and
    // trees, liquid and open air are refused.
    findPresentPlaceY(x, z) {
        for (let y = 255; y > 0; y--) {
            const typeId = this.world.getBlockAt(x, y, z);
            if (typeId === 0) continue;
            if (this.isTreeBlock(typeId)) return -1;
            if (typeId === this.WATER_ID || typeId === BlockRegistry.LAVA?.getId()) return -1;
            if (typeId === this.SNOW_LAYER_ID) return y;

            const block = Block.getById(typeId);
            if (!block || typeof block.isSolid !== "function" || !block.isSolid()) return -1;
            if (this.world.getBlockAt(x, y + 1, z) !== 0) return -1;
            return y + 1;
        }
        return -1;
    }

    generateOres(chunkX, chunkZ, primer) {
        this.setChunkSeed(chunkX, chunkZ);

        this.generateOreVein(primer, this.COAL_ORE_ID, 20, 0, 256, 64);
        this.generateOreVein(primer, this.IRON_ORE_ID, 20, 0, 153, 24);
        this.generateOreVein(primer, this.GOLD_ORE_ID, 10, 0, 32, 8);
        this.generateOreVein(primer, this.DIAMOND_ORE_ID, 8, 0, 16, 3);
        this.generateOreVein(primer, this.EMERALD_ORE_ID, 6, 156, 256, 2);
        this.generateOreVein(primer, this.SAPPHIRE_ORE_ID, 4, 0, 32, 2);
        this.generateOreVein(primer, this.BLUESTONE_ORE_ID, 20, 0, 153, 24);
        this.generateOreVein(primer, this.URANIUM_ORE_ID, 6, 0, 24, 3);
    }

    generateOreVein(primer, oreId, veinSize, minY, maxY, attempts) {
        const heightRange = maxY - minY;
        for (let i = 0; i < attempts; i++) {
            let x = this.random.nextInt(16);
            let y = this.random.nextInt(heightRange) + minY;
            let z = this.random.nextInt(16);

            this.generateVein(primer, oreId, x, y, z, veinSize);
        }
    }

    generateVein(primer, oreId, x, y, z, veinSize) {
        let float1 = this.random.nextFloat() * Math.PI;
        let d = (x + 0.5) - Math.sin(float1) * veinSize / 8.0;
        let d1 = (y + 0.5) + (this.random.nextFloat() * veinSize / 4.0);
        let d2 = (z + 0.5) + Math.cos(float1) * veinSize / 8.0;
        let d3 = x + 0.5 + Math.sin(float1) * veinSize / 8.0;
        let d4 = (y + 0.5) + (this.random.nextFloat() * veinSize / 4.0);
        let d5 = (z + 0.5) - Math.cos(float1) * veinSize / 8.0;

        for (let i = 0; i < veinSize; i++) {
            let f = i / veinSize;
            let f1 = this.random.nextFloat() * 0.2;
            let f2 = this.random.nextFloat() * 0.2;
            let f3 = this.random.nextFloat() * 0.2;

            let d6 = d * (1.0 - f) + d3 * f + (this.random.nextDouble() - 0.5) * 0.5;
            let d7 = d1 * (1.0 - f) + d4 * f + (this.random.nextDouble() - 0.5) * 0.5;
            let d8 = d2 * (1.0 - f) + d5 * f + (this.random.nextDouble() - 0.5) * 0.5;

            let l = Math.floor(d6 + f1);
            let i1 = Math.floor(d7 + f2);
            let j1 = Math.floor(d8 + f3);

            if (l >= 0 && l < 16 && i1 >= 0 && i1 < 256 && j1 >= 0 && j1 < 16) {
                if (primer.get(l, i1, j1) === this.STONE_ID) {
                    primer.set(l, i1, j1, oreId);
                }
            }
        }
    }

    generateTerrain(chunkX, chunkZ, primer) {
        const range = 4;
        const sizeX = 5;
        const sizeZ = 33;
        const factor = 0.25;
        const sec = 0.125;
        const seaLevel = this.seaLevel;

        let noise = this.generateTerrainNoise(chunkX * range, 0, chunkZ * range, sizeX, sizeZ, sizeX);
        let isSnowBiome = false;

        for (let indexX = 0; indexX < range; indexX++) {
            const baseX = indexX * 4;
            const xOffset1 = indexX * sizeX;
            const xOffset2 = (indexX + 1) * sizeX;

            for (let indexZ = 0; indexZ < range; indexZ++) {
                const baseZ = indexZ * 4;
                const idx1Base = (xOffset1 + indexZ) * sizeZ;
                const idx2Base = (xOffset1 + indexZ + 1) * sizeZ;
                const idx3Base = (xOffset2 + indexZ) * sizeZ;
                const idx4Base = (xOffset2 + indexZ + 1) * sizeZ;

                for (let indexY = 0; indexY < 32; indexY++) {
                    const idx1 = idx1Base + indexY;
                    const idx2 = idx2Base + indexY;
                    const idx3 = idx3Base + indexY;
                    const idx4 = idx4Base + indexY;

                    let noise1 = noise[idx1];
                    let noise2 = noise[idx2];
                    let noise3 = noise[idx3];
                    let noise4 = noise[idx4];

                    let mut1 = (noise[idx1 + 1] - noise1) * sec;
                    let mut2 = (noise[idx2 + 1] - noise2) * sec;
                    let mut3 = (noise[idx3 + 1] - noise3) * sec;
                    let mut4 = (noise[idx4 + 1] - noise4) * sec;

                    const baseY = indexY * 8;

                    for (let y = 0; y < 8; y++) {
                        const worldY = baseY + y;
                        let stoneNoiseAtY1 = noise1;
                        let stoneNoiseAtY2 = noise2;

                        let diffNoiseY1 = (noise3 - noise1) * factor;
                        let diffNoiseY2 = (noise4 - noise2) * factor;

                        for (let x = 0; x < 4; x++) {
                            const blockX = baseX + x;
                            let stoneNoise = stoneNoiseAtY1;
                            let diffNoiseX = (stoneNoiseAtY2 - stoneNoiseAtY1) * factor;

                            for (let z = 0; z < 4; z++) {
                                let typeId = AIR_ID;

                                if (worldY < seaLevel) {
                                    typeId = (isSnowBiome && worldY >= seaLevel - 1) ? this.WATER_ID : this.WATER_ID;
                                }

                                if (stoneNoise > 0.0) {
                                    typeId = this.STONE_ID;
                                }

                                if (typeId !== AIR_ID) {
                                    primer.set(blockX, worldY, baseZ + z, typeId);
                                }
                                stoneNoise += diffNoiseX;
                            }

                            stoneNoiseAtY1 += diffNoiseY1;
                            stoneNoiseAtY2 += diffNoiseY2;
                        }

                        noise1 += mut1;
                        noise2 += mut2;
                        noise3 += mut3;
                        noise4 += mut4;
                    }
                }
            }
        }
    }

    naturalize(chunkX, chunkZ, primer) {
        const strength = 0.03125; 
        const chunkSize = Generator.CHUNK_SIZE;
        const seaLevel = this.seaLevel;

        let natureNoise1 = this.natureGenerator1.generateNoiseOctaves(
            chunkX * chunkSize, chunkZ * chunkSize,
            0.0, chunkSize, chunkSize, 1,
            strength, strength, 1.0
        );
        let natureNoise2 = this.natureGenerator1.generateNoiseOctaves(
            chunkZ * chunkSize, 109.0134, chunkX * chunkSize,
            chunkSize, 1, chunkSize,
            strength, 1.0, strength
        );
        let natureNoise3 = this.natureGenerator2.generateNoiseOctaves(
            chunkX * chunkSize, chunkZ * chunkSize, 0.0,
            chunkSize, chunkSize, 1,
            strength * 2, strength * 2, strength * 2
        );

        for (let x = 0; x < 16; x++) {
            for (let z = 0; z < 16; z++) {
                const xzIdx = x + (z << 4);
                let sandPatchNoise = natureNoise1[xzIdx] + this.random.nextFloat() * 0.2 > 0;
                let gravelPatchNoise = natureNoise2[xzIdx] + this.random.nextFloat() * 0.2 > 3;
                let stonePatchNoise = (natureNoise3[xzIdx] / 3 + 3 + this.random.nextFloat() * 0.25);

                const worldX = chunkX * 16 + x;
                const worldZ = chunkZ * 16 + z;
                const columnBiome = this.getBiomeAt(worldX, worldZ);
                let biomeTopId = this.getBiomeBlockId(columnBiome?.topBlock, this.GRASS_ID);
                const biomeFillerId = this.getBiomeBlockId(columnBiome?.fillerBlock, this.DIRT_ID);

                // Jungle floors get patches of podzol. The 4x4 cells keep the
                // patches blocky, and the hash keeps the pattern stable.
                if (biomeTopId === this.GRASS_ID && columnBiome && columnBiome.tree === 'jungle') {
                    const cellX = Math.floor(worldX / 4);
                    const cellZ = Math.floor(worldZ / 4);
                    const hash = Math.floor(Math.abs(Math.sin(cellX * 12.9898 + cellZ * 78.233) * 43758.5453) * 1000) % 100;
                    if (hash < 45) biomeTopId = this.PODZOL_ID;
                }
                const isMesa = columnBiome?.mesa === true;

                let prevStonePatchNoise = -1;
                let mesaSurfaceY = -1;
                let topLayerTypeId = biomeTopId;
                let innerLayerTypeId = biomeFillerId;

                this.random.skip(251);

                for (let y = 255; y >= 0; y--) {
                    let bedrockThreshold = -1;
                    if (y < 5) {
                        bedrockThreshold = (this.random.nextInt(6)) - 1;
                        if (y <= bedrockThreshold || y === 0) {
                            primer.set(x, y, z, this.BEDROCK_ID);
                            continue;
                        }
                    }

                    let typeIdAt = primer.get(x, y, z);

                    if (typeIdAt === AIR_ID) {
                        prevStonePatchNoise = -1;
                        continue;
                    }

                    if (typeIdAt !== this.STONE_ID) {
                        continue;
                    }

                    if (prevStonePatchNoise === -1) {
                        if (stonePatchNoise <= 0) {
                            topLayerTypeId = AIR_ID;
                            innerLayerTypeId = this.STONE_ID;
                        } else if (y >= seaLevel - 4 && y <= seaLevel + 1) {
                            topLayerTypeId = biomeTopId;
                            innerLayerTypeId = biomeFillerId;

                            if (gravelPatchNoise) {
                                topLayerTypeId = AIR_ID;
                                innerLayerTypeId = this.GRAVEL_ID;
                            }

                            if (sandPatchNoise) {
                                topLayerTypeId = isMesa ? this.RED_SAND_ID : this.SAND_ID;
                                innerLayerTypeId = isMesa ? this.RED_SAND_ID : this.SAND_ID;
                            }
                        }

                        if (y < seaLevel && topLayerTypeId === AIR_ID) {
                            topLayerTypeId = this.WATER_ID;
                        }

                        if (isMesa && topLayerTypeId !== AIR_ID && topLayerTypeId !== this.WATER_ID
                            && topLayerTypeId !== this.GRAVEL_ID) {
                            topLayerTypeId = this.getMesaSurfaceId();
                            mesaSurfaceY = y;
                        }

                        prevStonePatchNoise = stonePatchNoise;

                        if (y >= seaLevel - 1) {
                            primer.set(x, y, z, topLayerTypeId);
                        } else {
                            primer.set(x, y, z, isMesa ? this.getMesaInnerId(x, y, z) : innerLayerTypeId);
                        }
                        continue;
                    }

                    if (prevStonePatchNoise > 0) {
                        prevStonePatchNoise--;
                        let fillId = innerLayerTypeId;
                        if (isMesa) {
                            const capDepth = Math.floor(stonePatchNoise / 3 + 3);
                            if (mesaSurfaceY >= 0 && y >= mesaSurfaceY - capDepth && y <= mesaSurfaceY) {
                                fillId = this.RED_SAND_ID;
                            } else {
                                fillId = this.getMesaInnerId(x, y, z);
                            }
                        }
                        primer.set(x, y, z, fillId);
                    }
                }
            }
        }
    }

    generateTerrainNoise(noiseX, noiseY, noiseZ, width, height, depth) {
        const strength = 684.412;

        let terrainNoise1 = this.terrainGenerator1.generateNoiseOctaves(noiseX, noiseY, noiseZ, width, 1, depth, 1.0, 0.0, 1.0);
        let terrainNoise2 = this.terrainGenerator2.generateNoiseOctaves(noiseX, noiseY, noiseZ, width, 1, depth, 100, 0.0, 100);
        let terrainNoise3 = this.terrainGenerator3.generateNoiseOctaves(noiseX, noiseY, noiseZ, width, height, depth, strength / 80, strength / 160, strength / 80);
        let terrainNoise4 = this.terrainGenerator4.generateNoiseOctaves(noiseX, noiseY, noiseZ, width, height, depth, strength, strength, strength);
        let terrainNoise5 = this.terrainGenerator5.generateNoiseOctaves(noiseX, noiseY, noiseZ, width, height, depth, strength, strength, strength);

        let output = new Float64Array(width * height * depth);

        let index = 0;
        let id = 0;

        for (let x = 0; x < width; x++) {
            for (let z = 0; z < depth; z++) {
                let out1 = (terrainNoise1[id] + 256) / 512;
                if (out1 > 1.0) {
                    out1 = 1.0;
                }

                let maxY = 0.0;
                let out2 = terrainNoise2[id] / 8000;

                if (out2 < 0.0) {
                    out2 = -out2;
                }

                out2 = out2 * 3 - 3;

                if (out2 < 0.0) {
                    out2 /= 2;

                    if (out2 < -1) {
                        out2 = -1;
                    }

                    out2 /= 1.4;
                    out2 /= 2;
                    out1 = 0.0;
                } else {
                    if (out2 > 1.0) {
                        out2 = 1.0;
                    }
                    out2 /= 6;
                }

                out1 += 0.5;

                if (this.amplified) {
                    out1 = Math.max(out1 / 3.0, 0.01);
                }

                out2 = (out2 * height) / 16;
                id++;

                let h = height / 2 + out2 * 4;

                for (let y = 0; y < height; y++) {
                    let noise = 0;
                    let value = ((y - h) * 12) / out1;

                    if (value < 0.0) {
                        value *= 4;
                    }

                    let out4 = terrainNoise4[index] / 512;
                    let out5 = terrainNoise5[index] / 512;
                    let out3 = (terrainNoise3[index] / 10 + 1.0) / 2;

                    if (out3 < 0.0) {
                        noise = out4;
                    } else if (out3 > 1.0) {
                        noise = out5;
                    } else {
                        noise = out4 + (out5 - out4) * out3;
                    }

                    noise -= value;

                    if (y > height - 4) {
                        let diff = (y - (height - 4)) / 3;
                        noise = noise * (1.0 - diff) + -10 * diff;
                    }

                    if (y < maxY) {
                        let diff = (maxY - y) / 4;

                        if (diff < 0.0) {
                            diff = 0.0;
                        }

                        if (diff > 1.0) {
                            diff = 1.0;
                        }
                        noise = noise * (1.0 - diff) + -10 * diff;
                    }

                    output[index] = noise;
                    index++;
                }
            }
        }

        return output;
    }
}