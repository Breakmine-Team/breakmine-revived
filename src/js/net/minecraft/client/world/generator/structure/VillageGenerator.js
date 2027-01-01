import {BlockRegistry} from "../../block/BlockRegistry.js";
import Generator from "../Generator.js";

const AIR_ID = 0;

export default class VillageGenerator extends Generator {

    static FLAT_TOLERANCE = 4;
    static CHANCE = 16;

    constructor(world, seed, seaLevel = 120, regions = null) {
        super(world, seed);

        this.seaLevel = seaLevel;
        this.regions = regions;

        this.PATH_ID = BlockRegistry.GRASS_PATH.getId();
        this.COBBLESTONE_ID = BlockRegistry.COBBLE_STONE.getId();
        this.WOOD_ID = BlockRegistry.WOOD.getId();
        this.LOG_ID = BlockRegistry.LOG.getId();
        this.GLASS_ID = BlockRegistry.GLASS.getId();
        this.DIRT_ID = BlockRegistry.DIRT.getId();
        this.GRASS_ID = BlockRegistry.GRASS.getId();
        this.PODZOL_ID = BlockRegistry.PODZOL.getId();
        this.WATER_ID = BlockRegistry.WATER.getId();
        this.DOOR_ID = BlockRegistry.OAK_DOOR.getId();
        this.DOOR_TOP_ID = BlockRegistry.OAK_DOOR_TOP.getId();
        this.TORCH_ID = BlockRegistry.TORCH.getId();
        this.CHEST_ID = BlockRegistry.CHEST.getId();
        this.FURNACE_ID = BlockRegistry.FURNACE.getId();
        this.BED_ID = BlockRegistry.BED.getId();
        this.BED_HEAD_ID = BlockRegistry.BED_HEAD.getId();
        this.FENCE_ID = BlockRegistry.FENCE.getId();

        this.groundIds = new Set([this.DIRT_ID, this.GRASS_ID, this.PODZOL_ID]);
    }

    static contains(region, x, z) {
        const dx = x - region.x;
        const dz = z - region.z;
        const dist = Math.hypot(dx, dz);
        if (dist > region.maxR) {
            return false;
        }
        if (dist < 0.001) {
            return true;
        }
        const theta = Math.atan2(dz, dx);
        const radius = region.baseR * (1
            + region.a1 * Math.sin(2 * theta + region.p1)
            + region.a2 * Math.sin(3 * theta + region.p2));
        return dist <= radius;
    }

    generateAtChunk(chunkX, chunkZ) {
        if (this.random.nextInt(VillageGenerator.CHANCE) !== 0) {
            return false;
        }

        for (let attempt = 0; attempt < 3; attempt++) {
            const centerX = chunkX * 16 + this.random.nextInt(16);
            const centerZ = chunkZ * 16 + this.random.nextInt(16);

            if (this.buildVillage(centerX, centerZ)) {
                return true;
            }
        }

        return false;
    }

    createShape(centerX, centerZ) {
        const baseR = 10 + this.random.nextInt(4);
        const a1 = 0.18 + this.random.nextFloat() * 0.14;
        const a2 = 0.08 + this.random.nextFloat() * 0.12;
        const p1 = this.random.nextFloat() * Math.PI * 2;
        const p2 = this.random.nextFloat() * Math.PI * 2;
        const maxR = baseR * (1 + a1 + a2);

        return {x: centerX, z: centerZ, baseR, a1, p1, a2, p2, maxR};
    }

    buildVillage(centerX, centerZ) {
        const shape = this.createShape(centerX, centerZ);
        const bound = Math.ceil(shape.maxR);

        if (typeof this.world.chunkExists === "function") {
            for (let dx = -bound; dx <= bound; dx += bound * 2) {
                for (let dz = -bound; dz <= bound; dz += bound * 2) {
                    if (!this.world.chunkExists((centerX + dx) >> 4, (centerZ + dz) >> 4)) {
                        return false;
                    }
                }
            }
        }

        let minGround = Infinity;
        let maxGround = -Infinity;

        for (let dx = -bound; dx <= bound; dx++) {
            for (let dz = -bound; dz <= bound; dz++) {
                if (!VillageGenerator.contains(shape, centerX + dx, centerZ + dz)) {
                    continue;
                }

                const groundY = this.findGroundY(centerX + dx, centerZ + dz);
                if (groundY < 1) {
                    return false;
                }

                minGround = Math.min(minGround, groundY);
                maxGround = Math.max(maxGround, groundY);
                if (maxGround - minGround > VillageGenerator.FLAT_TOLERANCE) {
                    return false;
                }
            }
        }

        const surfaceY = maxGround + 1;

        for (let dx = -bound; dx <= bound; dx++) {
            for (let dz = -bound; dz <= bound; dz++) {
                const x = centerX + dx;
                const z = centerZ + dz;

                if (!VillageGenerator.contains(shape, x, z)) {
                    continue;
                }

                for (let y = surfaceY; y <= surfaceY + 10 && y < 256; y++) {
                    this.place(x, y, z, AIR_ID);
                }

                for (let y = surfaceY - 3; y < surfaceY - 1; y++) {
                    if (y < 0) continue;
                    const id = this.getBlock(x, y, z);
                    if (id === AIR_ID || id === this.WATER_ID) {
                        this.place(x, y, z, this.DIRT_ID);
                    }
                }

                this.place(x, surfaceY - 1, z, this.GRASS_ID);
            }
        }

        if (this.regions !== null) {
            this.regions.push(shape);
        }

        const houses = this.placeHouses(shape, centerX, centerZ, surfaceY);
        this.buildPaths(centerX, centerZ, surfaceY, houses);
        this.buildWell(centerX, centerZ, surfaceY);

        return true;
    }

    houseFits(shape, centerX, centerZ, hx, hz, half, houses) {
        if (Math.hypot(hx - centerX, hz - centerZ) < half + 4) {
            return false;
        }

        const margin = half + 1;
        const corners = [
            [hx - margin, hz - margin],
            [hx + margin, hz - margin],
            [hx - margin, hz + margin],
            [hx + margin, hz + margin]
        ];
        for (const [cx, cz] of corners) {
            if (!VillageGenerator.contains(shape, cx, cz)) {
                return false;
            }
        }

        for (const house of houses) {
            if (Math.abs(hx - house.x) <= half + house.half + 2
                && Math.abs(hz - house.z) <= half + house.half + 2) {
                return false;
            }
        }

        return true;
    }

    placeHouses(shape, centerX, centerZ, surfaceY) {
        const houses = [];
        const count = 3 + this.random.nextInt(3);
        const angleOffset = this.random.nextFloat() * Math.PI * 2;

        for (let i = 0; i < count; i++) {
            for (let attempt = 0; attempt < 24; attempt++) {
                const angle = angleOffset + (i / count) * Math.PI * 2
                    + (this.random.nextFloat() - 0.5) * 0.6;
                const half = 2 + this.random.nextInt(3);
                const dist = shape.baseR * (0.35 + this.random.nextFloat() * 0.3) + half;
                const hx = centerX + Math.round(Math.cos(angle) * dist);
                const hz = centerZ + Math.round(Math.sin(angle) * dist);

                if (!this.houseFits(shape, centerX, centerZ, hx, hz, half, houses)) {
                    continue;
                }

                const toCenterX = centerX - hx;
                const toCenterZ = centerZ - hz;
                let ux = 0;
                let uz = 0;
                if (Math.abs(toCenterX) >= Math.abs(toCenterZ)) {
                    ux = toCenterX >= 0 ? 1 : -1;
                } else {
                    uz = toCenterZ >= 0 ? 1 : -1;
                }

                const vx = -uz;
                const vz = ux;

                this.buildHouse(hx, hz, surfaceY, half, ux, uz, vx, vz);
                houses.push({x: hx, z: hz, half});
                break;
            }
        }

        return houses;
    }

    buildPaths(centerX, centerZ, surfaceY, houses) {
        const floorY = surfaceY - 1;
        const isHouseCell = (x, z) => {
            for (const house of houses) {
                if (Math.abs(x - house.x) <= house.half && Math.abs(z - house.z) <= house.half) {
                    return true;
                }
            }
            return false;
        };
        const placePath = (x, z) => {
            if (isHouseCell(x, z)) {
                return;
            }
            this.place(x, floorY, z, this.PATH_ID);
        };

        for (const house of houses) {
            const toCenterX = centerX - house.x;
            const toCenterZ = centerZ - house.z;
            const alongX = Math.abs(toCenterX) >= Math.abs(toCenterZ);

            if (alongX) {
                const ux = toCenterX >= 0 ? 1 : -1;
                const doorX = house.x + ux * house.half;
                const doorZ = house.z;
                for (let x = doorX + ux; ux > 0 ? x <= centerX : x >= centerX; x += ux) {
                    placePath(x, doorZ);
                }
                const stepZ = doorZ <= centerZ ? 1 : -1;
                for (let z = doorZ; stepZ > 0 ? z <= centerZ : z >= centerZ; z += stepZ) {
                    placePath(centerX, z);
                }
            } else {
                const uz = toCenterZ >= 0 ? 1 : -1;
                const doorX = house.x;
                const doorZ = house.z + uz * house.half;
                for (let z = doorZ + uz; uz > 0 ? z <= centerZ : z >= centerZ; z += uz) {
                    placePath(doorX, z);
                }
                const stepX = doorX <= centerX ? 1 : -1;
                for (let x = doorX; stepX > 0 ? x <= centerX : x >= centerX; x += stepX) {
                    placePath(x, centerZ);
                }
            }
        }
    }

    findGroundY(x, z) {
        const height = this.world.getHeightAt(x, z);
        const startY = Math.min(height + 4, 254);
        const endY = Math.max(0, height - 24);

        for (let y = startY; y >= endY; y--) {
            const id = this.getBlock(x, y, z);
            if (id === this.WATER_ID) {
                return -1;
            }
            if (this.groundIds.has(id)) {
                return y;
            }
        }

        return -1;
    }

    static faceData(dx, dz) {
        if (dx === 1) return 5;
        if (dx === -1) return 4;
        if (dz === 1) return 3;
        return 2;
    }

    static torchData(dx, dz) {
        if (dx === 1) return 2;
        if (dx === -1) return 1;
        if (dz === 1) return 4;
        return 3;
    }

    buildHouse(centerX, centerZ, surfaceY, half, ux, uz, vx, vz) {
        const floorY = surfaceY - 1;
        const roofY = surfaceY + 3;
        const inner = half - 1;

        for (let dx = -half; dx <= half; dx++) {
            for (let dz = -half; dz <= half; dz++) {
                const x = centerX + dx;
                const z = centerZ + dz;

                this.place(x, floorY, z, this.COBBLESTONE_ID);

                for (let y = surfaceY; y <= surfaceY + 2; y++) {
                    this.place(x, y, z, AIR_ID);
                }
            }
        }

        for (let dx = -half; dx <= half; dx++) {
            for (let dz = -half; dz <= half; dz++) {
                const edgeX = Math.abs(dx) === half;
                const edgeZ = Math.abs(dz) === half;

                if (!edgeX && !edgeZ) {
                    continue;
                }

                const u = dx * ux + dz * uz;
                const v = dx * vx + dz * vz;
                const corner = edgeX && edgeZ;
                const frontWall = Math.abs(u) === half && u === half;
                let windowColumn = false;

                if (!frontWall) {
                    if (Math.abs(u) === half) {
                        windowColumn = Math.abs(v) <= 1;
                    } else {
                        windowColumn = Math.abs(u) >= 1 && Math.abs(u) <= half - 1;
                    }
                }

                const x = centerX + dx;
                const z = centerZ + dz;

                for (let y = surfaceY; y <= surfaceY + 2; y++) {
                    let id;

                    if (corner) {
                        id = this.LOG_ID;
                    } else if (y === surfaceY) {
                        id = this.COBBLESTONE_ID;
                    } else if (y === surfaceY + 1 && windowColumn) {
                        id = this.GLASS_ID;
                    } else {
                        id = this.WOOD_ID;
                    }

                    this.place(x, y, z, id);
                }
            }
        }

        for (let dx = -half; dx <= half; dx++) {
            for (let dz = -half; dz <= half; dz++) {
                this.place(centerX + dx, roofY, centerZ + dz, this.WOOD_ID);
            }
        }

        const doorX = centerX + ux * half;
        const doorZ = centerZ + uz * half;
        const doorData = ux !== 0 ? 4 : 2;

        this.place(doorX, surfaceY, doorZ, this.DOOR_ID, doorData);
        this.place(doorX, surfaceY + 1, doorZ, this.DOOR_TOP_ID, doorData);
        this.place(doorX, floorY, doorZ, this.PATH_ID);

        const at = (u, v) => [
            centerX + ux * u + vx * v,
            centerZ + uz * u + vz * v
        ];

        let bedData;
        if (vx === 1) bedData = 3;
        else if (vx === -1) bedData = 1;
        else if (vz === 1) bedData = 0;
        else bedData = 2;

        const [footX, footZ] = at(-inner, -1);
        const [headX, headZ] = at(-inner, 0);
        this.place(footX, surfaceY, footZ, this.BED_ID, bedData);
        this.place(headX, surfaceY, headZ, this.BED_HEAD_ID, bedData);

        const facingData = VillageGenerator.faceData(ux, uz);

        const [chestX, chestZ] = at(-inner, inner);
        this.place(chestX, surfaceY, chestZ, this.CHEST_ID, facingData);

        const [furnaceX, furnaceZ] = at(inner, -inner);
        this.place(furnaceX, surfaceY, furnaceZ, this.FURNACE_ID, facingData);

        const [torchAX, torchAZ] = at(0, inner);
        this.place(torchAX, surfaceY + 1, torchAZ, this.TORCH_ID,
            VillageGenerator.torchData(vx, vz));

        const [torchBX, torchBZ] = at(0, -inner);
        this.place(torchBX, surfaceY + 1, torchBZ, this.TORCH_ID,
            VillageGenerator.torchData(-vx, -vz));
    }

    buildWell(centerX, centerZ, surfaceY) {
        const floorY = surfaceY - 1;

        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                const x = centerX + dx;
                const z = centerZ + dz;

                if (dx === 0 && dz === 0) {
                    this.place(x, floorY, z, this.WATER_ID);
                    this.place(x, floorY - 1, z, this.WATER_ID);
                    this.place(x, surfaceY, z, AIR_ID);
                    continue;
                }

                this.place(x, floorY, z, this.COBBLESTONE_ID);
                this.place(x, surfaceY, z, this.COBBLESTONE_ID);

                if (Math.abs(dx) === 1 && Math.abs(dz) === 1) {
                    this.place(x, surfaceY + 1, z, this.FENCE_ID);
                }
            }
        }

        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                this.place(centerX + dx, surfaceY + 2, centerZ + dz, this.COBBLESTONE_ID);
            }
        }
    }

    getBlock(x, y, z) {
        return this.world.getBlockAt(x, y, z);
    }

    place(x, y, z, typeId, data = 0) {
        if (y < 0 || y >= 256) {
            return;
        }
        this.world.setBlockAt(x, y, z, typeId, data);
    }
}
