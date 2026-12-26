import {BlockRegistry} from "../../block/BlockRegistry.js";
import Generator from "../Generator.js";

export default class RavineGenerator extends Generator {

    constructor(world, seed) {
        super(world, seed);

        this.chunkRange = 5;
        this.ravineChance = 30;

        this.STONE_ID = BlockRegistry.STONE.getId();
        this.DIRT_ID = BlockRegistry.DIRT.getId();
        this.GRASS_ID = BlockRegistry.GRASS.getId();
        this.SAND_ID = BlockRegistry.SAND.getId();
        this.GRAVEL_ID = BlockRegistry.GRAVEL.getId();
        this.SNOW_ID = BlockRegistry.SNOW.getId();
        this.SNOW_LAYER_ID = BlockRegistry.SNOW_LAYER.getId();
        this.WATER_ID = BlockRegistry.WATER.getId();
        this.LAVA_ID = BlockRegistry.LAVA.getId();
        this.BEDROCK_ID = BlockRegistry.BEDROCK.getId();
        this.SLIME_ID = BlockRegistry.SLIME.getId();

        this.CARVE_IDS = new Set([
            this.SLIME_ID,
            this.STONE_ID,
            this.DIRT_ID,
            this.GRASS_ID,
            this.SAND_ID,
            this.GRAVEL_ID,
            this.SNOW_ID,
            this.SNOW_LAYER_ID
        ]);

        this.ravineCache = new Map();
        this.ravineCacheLimit = 512;
    }

    generateInChunk(originChunkX, originChunkZ, primer) {
        const offset = this.chunkRange;
        const {seedX, seedZ} = this.generateSeedOffset();
        const heightCache = new Int16Array(256).fill(-1);

        for (let chunkX = originChunkX - offset; chunkX <= originChunkX + offset; chunkX++) {
            for (let chunkZ = originChunkZ - offset; chunkZ <= originChunkZ + offset; chunkZ++) {
                const ravine = this.getRavine(chunkX, chunkZ, seedX, seedZ);
                if (ravine !== null) {
                    this.carveRavine(ravine, originChunkX, originChunkZ, primer, heightCache);
                }
            }
        }
    }

    getRavine(chunkX, chunkZ, seedX, seedZ) {
        const key = chunkX + "," + chunkZ;
        const cached = this.ravineCache.get(key);
        if (cached !== undefined) {
            return cached;
        }

        this.setSeedOffset(chunkX, chunkZ, seedX, seedZ);
        if (this.random.nextInt(this.ravineChance) !== 0) {
            return null;
        }

        let x = chunkX * 16 + 8 + this.random.nextInt(8) - 4;
        let z = chunkZ * 16 + 8 + this.random.nextInt(8) - 4;
        let floorY = 62 + this.random.nextInt(36);
        let angle = this.random.nextFloat() * Math.PI * 2;
        let floorDrift = (this.random.nextFloat() - 0.5) * 0.5;

        const steps = 36 + this.random.nextInt(27);
        const stepLength = 1.0 + this.random.nextFloat() * 0.25;
        const radiusX = 3.5 + this.random.nextFloat() * 3.5;
        const radiusZ = 3.5 + this.random.nextFloat() * 3.5;
        const topRadius = 0.85 + this.random.nextFloat() * 0.5;
        const topNarrow = topRadius / Math.max(radiusX, radiusZ);
        const wallSlope = 0.7 + this.random.nextFloat() * 0.6;
        const slices = [];

        for (let step = 0; step < steps; step++) {
            const progress = steps <= 1 ? 1 : step / (steps - 1);
            const taper = 0.3 + 0.7 * Math.sin(Math.PI * progress);

            slices.push({
                x,
                z,
                radiusX: radiusX * taper,
                radiusZ: radiusZ * taper,
                floorY
            });

            angle += (this.random.nextFloat() - 0.5) * 0.16;
            if (this.random.nextInt(12) === 0) {
                angle += (this.random.nextFloat() - 0.5) * 0.8;
            }

            x += Math.cos(angle) * stepLength;
            z += Math.sin(angle) * stepLength;

            floorDrift += (this.random.nextFloat() - 0.5) * 0.06;
            floorDrift *= 0.92;
            floorY += floorDrift;

            if (floorY < 40) {
                floorY = 40;
            } else if (floorY > 110) {
                floorY = 110;
            }
        }

        for (const slice of slices) {
            slice.sources = [];
            if (this.random.nextFloat() < 0.55) {
                slice.sources.push({
                    liquidId: this.WATER_ID,
                    angle: this.random.nextFloat() * Math.PI * 2,
                    frac: 0.35 + this.random.nextFloat() * 0.5,
                    inner: 0.82 + this.random.nextFloat() * 0.15
                });
            }
            if (this.random.nextFloat() < 0.35) {
                slice.sources.push({
                    liquidId: this.LAVA_ID,
                    angle: this.random.nextFloat() * Math.PI * 2,
                    frac: 0.04 + this.random.nextFloat() * 0.28,
                    inner: 0.82 + this.random.nextFloat() * 0.15
                });
            }
        }

        const ravine = {slices, wallSlope, topNarrow};
        this.ravineCache.set(key, ravine);
        if (this.ravineCache.size > this.ravineCacheLimit) {
            this.ravineCache.delete(this.ravineCache.keys().next().value);
        }

        return ravine;
    }

    carveRavine(ravine, originChunkX, originChunkZ, primer, heightCache) {
        const slices = ravine.slices;
        for (let i = 0; i < slices.length; i++) {
            const slice = slices[i];
            this.carveRavineSlice(
                primer, heightCache, originChunkX, originChunkZ,
                slice.x, slice.z, slice.radiusX, slice.radiusZ, slice.floorY,
                ravine.wallSlope, ravine.topNarrow
            );
        }
        for (let i = 0; i < slices.length; i++) {
            this.placeRavineSources(primer, heightCache, originChunkX, originChunkZ, slices[i], ravine.topNarrow);
        }
    }

    carveRavineSlice(primer, heightCache, originChunkX, originChunkZ, centerX, centerZ, radiusX, radiusZ, floorY, wallSlope, topNarrow = 0.15) {
        if (radiusX < 0.5 || radiusZ < 0.5) {
            return;
        }

        const originX = originChunkX * 16;
        const originZ = originChunkZ * 16;
        const minX = Math.max(originX, Math.floor(centerX - radiusX));
        const maxX = Math.min(originX + 15, Math.floor(centerX + radiusX));
        const minZ = Math.max(originZ, Math.floor(centerZ - radiusZ));
        const maxZ = Math.min(originZ + 15, Math.floor(centerZ + radiusZ));

        for (let worldX = minX; worldX <= maxX; worldX++) {
            const localX = worldX - originX;
            const offsetX = (worldX + 0.5 - centerX) / radiusX;

            for (let worldZ = minZ; worldZ <= maxZ; worldZ++) {
                const localZ = worldZ - originZ;
                const offsetZ = (worldZ + 0.5 - centerZ) / radiusZ;
                const distanceSq = offsetX * offsetX + offsetZ * offsetZ;

                if (distanceSq > 1.0) {
                    continue;
                }

                const cacheIndex = localX + (localZ << 4);
                let topY = heightCache[cacheIndex];
                if (topY === -1) {
                    topY = this.getSurfaceY(primer, localX, localZ);
                    heightCache[cacheIndex] = topY;
                }

                if (topY <= 1) {
                    continue;
                }

                const topId = primer.get(localX, topY, localZ);
                if (topId === this.WATER_ID || topId === this.LAVA_ID) {
                    continue;
                }

                const bottomY = Math.max(1, Math.floor(floorY + distanceSq * wallSlope));
                if (bottomY >= topY) {
                    continue;
                }

                const height = Math.max(1, topY - floorY);
                for (let y = topY; y >= bottomY; y--) {
                    const t = Math.max(0, Math.min(1, (y - floorY) / height));
                    const allowed = 1.0 - (1.0 - topNarrow) * Math.pow(t, 1.8);
                    if (distanceSq > allowed * allowed) {
                        continue;
                    }
                    const id = primer.get(localX, y, localZ);
                    if (id !== this.BEDROCK_ID && this.CARVE_IDS.has(id)) {
                        primer.set(localX, y, localZ, 0);
                    }
                }

            }
        }
    }

    placeRavineSources(primer, heightCache, originChunkX, originChunkZ, slice, topNarrow) {
        const sources = slice.sources;
        if (!sources || sources.length === 0) {
            return;
        }

        const originX = originChunkX * 16;
        const originZ = originChunkZ * 16;
        const isWall = (id) => id === this.BEDROCK_ID || this.CARVE_IDS.has(id);

        for (const source of sources) {
            const frac = Math.max(0, Math.min(1, source.frac));
            const allowed = 1.0 - (1.0 - topNarrow) * Math.pow(frac, 1.8);
            const radial = allowed * source.inner;
            const worldX = Math.floor(slice.x + Math.cos(source.angle) * slice.radiusX * radial);
            const worldZ = Math.floor(slice.z + Math.sin(source.angle) * slice.radiusZ * radial);
            const localX = worldX - originX;
            const localZ = worldZ - originZ;
            if (localX < 0 || localX > 15 || localZ < 0 || localZ > 15) {
                continue;
            }

            const cacheIndex = localX + (localZ << 4);
            let topY = heightCache[cacheIndex];
            if (topY === -1 || topY === undefined) {
                topY = this.getSurfaceY(primer, localX, localZ);
                heightCache[cacheIndex] = topY;
            }
            if (topY <= 1) {
                continue;
            }

            const y = Math.floor(slice.floorY + frac * Math.max(1, topY - slice.floorY));
            if (y < 1 || y >= topY) {
                continue;
            }
            if (primer.get(localX, y, localZ) !== 0) {
                continue;
            }

            const neighbors = [
                [localX - 1, localZ],
                [localX + 1, localZ],
                [localX, localZ - 1],
                [localX, localZ + 1]
            ];
            let placed = false;
            for (const [wx, wz] of neighbors) {
                if (wx < 0 || wx > 15 || wz < 0 || wz > 15) {
                    continue;
                }
                if (isWall(primer.get(wx, y, wz))) {
                    primer.set(wx, y, wz, source.liquidId);
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                continue;
            }
        }
    }

    getSurfaceY(primer, x, z) {
        for (let y = 255; y >= 1; y--) {
            if (primer.get(x, y, z) !== 0) {
                return y;
            }
        }
        return 0;
    }
}
