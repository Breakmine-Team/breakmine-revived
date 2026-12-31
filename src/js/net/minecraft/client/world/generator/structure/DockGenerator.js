import {BlockRegistry} from "../../block/BlockRegistry.js";
import Generator from "../Generator.js";

const AIR_ID = 0;

const DIRECTIONS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
];

export default class DockGenerator extends Generator {

    static LENGTH = 6;             
    static MAX_WATER_DEPTH = 6;    
    static ATTEMPTS = 10;          

    constructor(world, seed, seaLevel = 120) {
        super(world, seed);

        this.seaLevel = seaLevel;

        this.LOG_ID = BlockRegistry.LOG.getId();
        this.PLANK_ID = BlockRegistry.WOOD.getId();
        this.WATER_ID = BlockRegistry.WATER.getId();
    }

    generateAtChunk(chunkX, chunkZ) {
        if (this.random.nextInt(4) !== 0) {
            return false;
        }

        for (let attempt = 0; attempt < DockGenerator.ATTEMPTS; attempt++) {
            const x = chunkX * 16 + this.random.nextInt(16);
            const z = chunkZ * 16 + this.random.nextInt(16);

            const start = this.random.nextInt(DIRECTIONS.length);
            for (let i = 0; i < DIRECTIONS.length; i++) {
                const [dx, dz] = DIRECTIONS[(start + i) % DIRECTIONS.length];
                if (this.buildDock(x, z, dx, dz)) {
                    return true;
                }
            }
        }

        return false;
    }

    buildDock(x, z, dx, dz) {
        const sea = this.seaLevel;
        const length = DockGenerator.LENGTH;

        const px = -dz;
        const pz = dx;

        const deckY = sea - 1;

        const logData = dx !== 0 ? 1 : 2;

        const anchorId = this.getBlock(x, deckY, z);
        if (anchorId === AIR_ID || anchorId === this.WATER_ID) {
            return false;
        }
        if (this.getBlock(x, sea, z) !== AIR_ID) {
            return false;
        }

        const floors = [];
        for (let t = 1; t < length; t++) {
            const wx = x + dx * t;
            const wz = z + dz * t;

            if (this.getBlock(wx, deckY, wz) !== this.WATER_ID) {
                return false;
            }
            if (this.getBlock(wx, sea, wz) !== AIR_ID) {
                return false;
            }

            const floorY = this.getFloorY(wx, wz);
            if (floorY < deckY - DockGenerator.MAX_WATER_DEPTH) {
                return false;
            }
            floors.push(floorY);
        }

        for (let t = 0; t < length; t++) {
            for (let p = -1; p <= 2; p++) {
                const colX = x + dx * t + px * p;
                const colZ = z + dz * t + pz * p;

                if (t !== 0) {
                    const id = this.getBlock(colX, deckY, colZ);
                    if (id !== AIR_ID && id !== this.WATER_ID) {
                        return false;
                    }
                }
                if (this.getBlock(colX, sea, colZ) !== AIR_ID) {
                    return false;
                }
            }
        }

        for (let t = 0; t < length; t++) {
            const rowX = x + dx * t;
            const rowZ = z + dz * t;

            for (let p = 0; p <= 1; p++) {
                this.place(rowX + px * p, deckY, rowZ + pz * p, this.PLANK_ID);
            }
            for (const p of [-1, 2]) {
                this.place(rowX + px * p, deckY, rowZ + pz * p, this.LOG_ID, logData);
            }
        }

        for (let t = 1; t < length; t++) {
            const rowX = x + dx * t;
            const rowZ = z + dz * t;
            const topY = t === length - 1 ? sea : deckY - 1;

            for (const p of [-1, 2]) {
                const colX = rowX + px * p;
                const colZ = rowZ + pz * p;

                for (let y = floors[t - 1] + 1; y <= topY; y++) {
                    const id = this.getBlock(colX, y, colZ);
                    if (id === AIR_ID || id === this.WATER_ID) {
                        this.place(colX, y, colZ, this.LOG_ID);
                    }
                }
            }
        }

        return true;
    }

    getFloorY(x, z) {
        for (let y = this.seaLevel - 1; y >= 0; y--) {
            const id = this.getBlock(x, y, z);
            if (id !== AIR_ID && id !== this.WATER_ID) {
                return y;
            }
        }
        return 0;
    }

    getBlock(x, y, z) {
        return this.world.getBlockAt(x, y, z);
    }

    place(x, y, z, typeId, data = 0) {
        this.world.setBlockAt(x, y, z, typeId, data);
    }
}
