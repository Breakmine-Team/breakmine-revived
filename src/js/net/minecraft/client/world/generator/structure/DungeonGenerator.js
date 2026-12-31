import Random from "../../../../util/Random.js";
import { BlockRegistry } from "../../block/BlockRegistry.js";

const AIR_ID = 0;

export default class DungeonGenerator {

    constructor(world, seed) {
        this.world = world;
        this.random = new Random(seed);

        this.AIR_ID = AIR_ID;
        this.GRASS_ID = BlockRegistry.GRASS.getId();
        this.COBBLE_ID = BlockRegistry.COBBLE_STONE.getId();
        this.MOSSY_ID = BlockRegistry.MOSSY_COBBLESTONE.getId();
        this.CHEST_ID = BlockRegistry.CHEST.getId();
        this.COBWEB_ID = BlockRegistry.COBWEB.getId();
    }

    getTopY(x, z) {
        for (let y = 140; y >= 20; y--) {
            if (this.world.getBlockAt(x, y, z) !== AIR_ID) return y;
        }
        return -1;
    }

    generateAtChunk(chunkX, chunkZ) {
        if (this.random.nextInt(5) !== 0) return false;

        for (let attempt = 0; attempt < 4; attempt++) {
            const x = chunkX * 16 + 3 + this.random.nextInt(10);
            const z = chunkZ * 16 + 3 + this.random.nextInt(10);

            if (Math.hypot(x, z) < 26) continue;

            const top = this.getTopY(x, z);
            if (top < 34 || top > 132) continue;
            if (this.world.getBlockAt(x, top, z) !== this.GRASS_ID) continue;

            const floorY = top - 9;
            const ceilY = top - 3;
            if (this.world.getBlockAt(x, floorY, z) === AIR_ID) continue;
            if (this.world.getBlockAt(x, top - 8, z) === AIR_ID) continue;
            if (this.world.getBlockAt(x, top - 4, z) === AIR_ID) continue;

            this.buildRoom(x, floorY, ceilY, z);
            return true;
        }
        return false;
    }

    buildRoom(cx, floorY, ceilY, cz) {
        const wallId = (dx, dy, dz) => ((dx + dy + dz) & 1) === 0 ? this.COBBLE_ID : this.MOSSY_ID;

        for (let dx = -3; dx <= 3; dx++) {
            for (let dz = -3; dz <= 3; dz++) {
                const x = cx + dx;
                const z = cz + dz;
                const edge = Math.abs(dx) === 3 || Math.abs(dz) === 3;

                this.world.setBlockAt(x, floorY, z, wallId(dx, 0, dz), 0);
                this.world.setBlockAt(x, ceilY, z, wallId(dx, 1, dz), 0);

                for (let y = floorY + 1; y < ceilY; y++) {
                    if (edge) {
                        this.world.setBlockAt(x, y, z, wallId(dx, y, dz), 0);
                    } else {
                        this.world.setBlockAt(x, y, z, AIR_ID, 0);
                    }
                }
            }
        }

        const floor = floorY + 1;
        this.world.setBlockAt(cx - 2, floor, cz - 2, this.CHEST_ID, 2);
        this.world.setBlockAt(cx + 2, floor, cz + 2, this.CHEST_ID, 2);

        const webY = ceilY - 1;
        this.world.setBlockAt(cx - 2, webY, cz + 2, this.COBWEB_ID, 0);
        this.world.setBlockAt(cx + 2, webY, cz - 2, this.COBWEB_ID, 0);
        this.world.setBlockAt(cx - 2, floor, cz + 2, this.COBWEB_ID, 0);
        this.world.setBlockAt(cx + 2, floor, cz - 2, this.COBWEB_ID, 0);
    }
}
