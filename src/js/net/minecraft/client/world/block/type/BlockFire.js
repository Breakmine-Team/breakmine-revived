import Block from "../Block.js";
import BlockRenderType from "../../../../util/BlockRenderType.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class BlockFire extends Block {

    static FACE_OFFSETS = [
        [0, -1, 0],
        [0, 1, 0],
        [0, 0, -1],
        [0, 0, 1],
        [-1, 0, 0],
        [1, 0, 0]
    ];

    static WOOD_KEY = /^(OAK|SPRUCE|BIRCH|JUNGLE|ACACIA|DARK_OAK)_(PLANKS|STAIRS|SLAB|VERTICAL_SLAB|FENCE|TABLE|CHAIR|BENCH|LOG|LOG_BARK|DOOR|DOOR_TOP)$/;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Fire";
        this.hardness = 0.0;
        this.sound = Block.sounds.cloth;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
        this.tickRate = 30;
        this._fireInfo = null;
    }

    getRenderType() {
        return BlockRenderType.DECORATION;
    }

    getTextureForFace(face, data = 0, x = 0, y = 0, z = 0, world = null) {
        return ((((x | 0) + (y | 0) + (z | 0)) & 1) === 1) ? 'fire_1' : 'fire_0';
    }

    getLightValue() {
        return 15;
    }

    isSolid() {
        return false;
    }

    isTranslucent() {
        return true;
    }

    getOpacity() {
        return 0.0;
    }

    canInteract() {
        return false;
    }

    isReplaceable() {
        return true;
    }

    getCollisionBoundingBox() {
        return null;
    }

    getDrop() {
        return [];
    }

    buildFireInfo() {
        this._fireInfo = new Map();
        const wood = [5, 20];
        const woodLog = [5, 5];
        const leaves = [30, 60];
        const plant = [60, 100];
        const wool = [30, 60];

        for (const [key, block] of Object.entries(BlockRegistry)) {
            if (!block || typeof block !== 'object' || block.id === undefined) continue;
            const upper = key.toUpperCase();

            if (upper === 'TNT') {
                this._fireInfo.set(block.id, [15, 100]);
            } else if (upper === 'BOOKSHELF') {
                this._fireInfo.set(block.id, [30, 20]);
            } else if (upper === 'LEAVE' || upper.endsWith('_LEAVES')) {
                this._fireInfo.set(block.id, leaves);
            } else if (upper.startsWith('FLOWER_') || upper === 'BUSH' || upper === 'GRASS_PLANT' || upper.endsWith('_CROP')) {
                this._fireInfo.set(block.id, plant);
            } else if (upper.endsWith('_WOOL')) {
                this._fireInfo.set(block.id, wool);
            } else if (upper.includes('LOG')) {
                this._fireInfo.set(block.id, woodLog);
            } else if (BlockFire.WOOD_KEY.test(upper)
                || upper === 'WOOD' || upper === 'WOOD_PANEL' || upper === 'WOOD_SLAB'
                || upper === 'WOOD_VERTICAL_SLAB' || upper === 'FENCE'
                || upper === 'WOODEN_PRESSURE_PLATE') {
                this._fireInfo.set(block.id, wood);
            }
        }
        this._fireInfo.set(this.id, [0, 0]);
    }

    getFireInfo(blockId) {
        if (this._fireInfo === null) {
            this.buildFireInfo();
        }
        return this._fireInfo.get(blockId) || null;
    }

    getEncouragement(blockId) {
        const info = this.getFireInfo(blockId);
        return info ? info[0] : 0;
    }

    getFlammability(blockId) {
        const info = this.getFireInfo(blockId);
        return info ? info[1] : 0;
    }

    canNeighborCatchFire(world, x, y, z) {
        for (const [dx, dy, dz] of BlockFire.FACE_OFFSETS) {
            if (this.getEncouragement(world.getBlockAt(x + dx, y + dy, z + dz)) > 0) {
                return true;
            }
        }
        return false;
    }

    getNeighborEncouragement(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== 0) {
            return 0;
        }
        let best = 0;
        for (const [dx, dy, dz] of BlockFire.FACE_OFFSETS) {
            best = Math.max(best, this.getEncouragement(world.getBlockAt(x + dx, y + dy, z + dz)));
        }
        return best;
    }

    canPlaceAt(world, x, y, z, face) {
        if (!world || y <= 0 || y >= 256) {
            return false;
        }

        const below = Block.getById(world.getBlockAt(x, y - 1, z));
        if (below && below.isSolid() && !below.isLiquid()) {
            return true;
        }

        return this.canNeighborCatchFire(world, x, y, z);
    }

    onBlockAdded(world, x, y, z) {
        if (!world) {
            return;
        }

        if (!this.canPlaceAt(world, x, y, z)) {
            world.setBlockAt(x, y, z, 0, 0);
            return;
        }

        if (typeof world.scheduleBlockTick === 'function') {
            world.scheduleBlockTick(x, y, z, this.tickRate + Math.floor(Math.random() * 10));
        }
    }

    onBlockTick(world, x, y, z) {
        if (!world || world.getBlockAt(x, y, z) !== this.id) {
            return;
        }

        if (!this.canPlaceAt(world, x, y, z)) {
            world.setBlockAt(x, y, z, 0, 0);
            return;
        }

        const belowId = world.getBlockAt(x, y - 1, z);
        const eternal = belowId === (BlockRegistry.HELLSTONE ? BlockRegistry.HELLSTONE.id : -1);
        const oldAge = world.getBlockDataAt(x, y, z) & 15;
        let age = oldAge;

        if (!eternal) {
            if (age < 15) {
                age = Math.min(15, age + Math.floor(Math.random() * 3 / 2));
                if (age !== oldAge) {
                    world.setBlockDataAt(x, y, z, age);
                }
            }

            if (!this.canNeighborCatchFire(world, x, y, z)) {
                const below = Block.getById(belowId);
                const supported = below && below.isSolid() && !below.isLiquid();
                if (!supported || oldAge > 3) {
                    world.setBlockAt(x, y, z, 0, 0);
                    return;
                }
            }
        }

        this.spread(world, x, y, z, age);

        if (typeof world.scheduleBlockTick === 'function') {
            world.scheduleBlockTick(x, y, z, this.tickRate + Math.floor(Math.random() * 10));
        }
    }

    spread(world, x, y, z, age) {
        for (const [dx, dy, dz] of BlockFire.FACE_OFFSETS) {
            const chance = dy === 0 ? 300 : 250;
            this.catchOnFire(world, x + dx, y + dy, z + dz, chance, age);
        }

        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                for (let dy = -1; dy <= 4; dy++) {
                    if (dx === 0 && dy === 0 && dz === 0) continue;

                    const tx = x + dx;
                    const ty = y + dy;
                    const tz = z + dz;
                    if (ty <= 0 || ty >= 256) continue;
                    if (world.getBlockAt(tx, ty, tz) !== 0) continue;
                    if (typeof world.chunkExists === 'function' && !world.chunkExists(tx >> 4, tz >> 4)) continue;

                    const encouragement = this.getNeighborEncouragement(world, tx, ty, tz);
                    if (encouragement <= 0) continue;

                    let chance = 100;
                    if (dy > 1) {
                        chance += (dy - 1) * 100;
                    }
                    const level = Math.floor((encouragement + 40) / (age + 30));
                    if (level > 0 && Math.random() * chance < level) {
                        const newAge = Math.min(15, age + Math.floor(Math.random() * 5 / 4));
                        world.setBlockAt(tx, ty, tz, this.id, newAge);
                        if (typeof world.scheduleBlockTick === 'function') {
                            world.scheduleBlockTick(tx, ty, tz, this.tickRate + Math.floor(Math.random() * 10));
                        }
                    }
                }
            }
        }
    }

    catchOnFire(world, x, y, z, chance, age) {
        const id = world.getBlockAt(x, y, z);
        const flammability = this.getFlammability(id);
        if (flammability <= 0) {
            return;
        }
        if (Math.random() * chance >= flammability) {
            return;
        }

        const block = Block.getById(id);
        if (block && BlockRegistry.TNT && id === BlockRegistry.TNT.id
            && typeof block.ignite === 'function') {
            block.ignite(world, x, y, z);
            return;
        }

        if (Math.random() * (age + 10) < 5) {
            const newAge = Math.min(15, age + Math.floor(Math.random() * 5 / 4));
            world.setBlockAt(x, y, z, this.id, newAge);
            if (typeof world.scheduleBlockTick === 'function') {
                world.scheduleBlockTick(x, y, z, this.tickRate + Math.floor(Math.random() * 10));
            }
        } else {
            world.setBlockAt(x, y, z, 0, 0);
        }
    }
}
