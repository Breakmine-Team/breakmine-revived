import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import Block from "../Block.js";

// A pixel with no drawn detail: the whole cube is solid white while it has
// bluestone power and solid black while it does not.
export default class BlockPixel extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Pixel";
        this.shiftDescription = "Solid white when powered";
        this.hardness = 0.3;
        this.isBluestoneConsumer = true;
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
    }

    isSolid() { return true; }

    isPowered(world, x, y, z) {
        const neighbors = [
            [x + 1, y, z, EnumBlockFace.WEST],
            [x - 1, y, z, EnumBlockFace.EAST],
            [x, y, z + 1, EnumBlockFace.NORTH],
            [x, y, z - 1, EnumBlockFace.SOUTH],
            [x, y - 1, z, EnumBlockFace.TOP],
            [x, y + 1, z, EnumBlockFace.BOTTOM],
        ];

        for (const [nx, ny, nz, neighborFace] of neighbors) {
            const blockId = world.getBlockAt(nx, ny, nz);
            if (blockId === undefined || blockId === null || blockId === -1) continue;

            const block = Block.getById(blockId);
            if (!block) continue;

            if (typeof block.getPower === 'function') {
                if (block.getPower(world, nx, ny, nz, neighborFace) > 0) return true;
            } else if (block.isPowerSource) {
                return true;
            }
        }

        return false;
    }

    getState(world, x, y, z) {
        return (world.getBlockDataAt(x, y, z) & 1) === 1 ? 1 : 0;
    }

    updateState(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) return;

        const powered = this.isPowered(world, x, y, z) ? 1 : 0;
        const current = this.getState(world, x, y, z);

        if (powered !== current) {
            world.setBlockDataAt(x, y, z, powered);
            world.onBlockChanged(x, y, z);
        }
    }

    getLightValue(world, x, y, z) {
        if (!world || typeof x !== 'number') return 0;
        return this.getState(world, x, y, z) === 1 ? 15 : 0;
    }

    getTextureForFace(face, data, x, y, z, world) {
        const lit = (world && typeof x === 'number')
            ? this.getState(world, x, y, z) === 1
            : (data & 1) === 1;

        return lit ? 'pixel_white' : 'pixel_black';
    }

    onBlockAdded(world, x, y, z) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onNeighborBlockChange(world, x, y, z) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onBlockTick(world, x, y, z) {
        this.updateState(world, x, y, z);
    }
}
