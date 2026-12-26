import BoundingBox from "../../../../util/BoundingBox.js";
import Block from "../Block.js";
import { BlockRegistry } from "../BlockRegistry.js";
import BlockBluestonePusher from "./BlockBluestonePusher.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockEntityBluestonePusherHead from "../entity/BlockEntityBluestonePusherHead.js";

export default class BlockBluestonePusherHead extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Bluestone Pusher Head";
        this.hardness = 0.3;
        this.inventoryTab = EnumCreativeInventoryTab.NOTLISTED;
        this.unpushable = true;
        this.multipart = true;
    }

    // Heads are not placeable, so middle-click hands out the pusher itself.
    pickedItem() { return BlockRegistry.BLUESTONE_PUSHER.id; }

    isSolid() { return true; }

    hasBlockEntity() { return true; }

    createBlockEntity(world, x, y, z) {
        return new BlockEntityBluestonePusherHead(world, x, y, z);
    }

    static getFacing(world, x, y, z) {
        const data = world && typeof world.getBlockDataAt === "function"
            ? (world.getBlockDataAt(x, y, z) || 0)
            : 0;
        return BlockBluestonePusher.getFacingFromData(data);
    }

    // The plate sits at the outer end of the head cell (in the facing
    // direction) and the shaft fills the rest of the cell toward the pusher.
    static getHeadBoxes(facing) {
        const [dx, dy, dz] = BlockBluestonePusher.getFacingVector(facing);
        let plate;
        let shaft;

        if (dx !== 0) {
            const plateX = dx > 0 ? 0.75 : 0;
            const shaftMinX = dx > 0 ? 0 : 0.25;
            plate = new BoundingBox(plateX, 0, 0, dx > 0 ? 1 : 0.25, 1, 1);
            shaft = new BoundingBox(shaftMinX, 0.375, 0.375, dx > 0 ? 0.75 : 1, 0.625, 0.625);
        } else if (dy !== 0) {
            const plateY = dy > 0 ? 0.75 : 0;
            const shaftMinY = dy > 0 ? 0 : 0.25;
            plate = new BoundingBox(0, plateY, 0, 1, dy > 0 ? 1 : 0.25, 1);
            shaft = new BoundingBox(0.375, shaftMinY, 0.375, 0.625, dy > 0 ? 0.75 : 1, 0.625);
        } else {
            const plateZ = dz > 0 ? 0.75 : 0;
            const shaftMinZ = dz > 0 ? 0 : 0.25;
            plate = new BoundingBox(0, 0, plateZ, 1, 1, dz > 0 ? 1 : 0.25);
            shaft = new BoundingBox(0.375, 0.375, shaftMinZ, 0.625, 0.625, dz > 0 ? 0.75 : 1);
        }

        return { plate, shaft };
    }

    getMultipart(world, x, y, z) {
        const facing = BlockBluestonePusherHead.getFacing(world, x, y, z);
        const { plate, shaft } = BlockBluestonePusherHead.getHeadBoxes(facing);
        return [
            ["block", BlockRegistry.WOOD.id, plate],
            ["block", BlockRegistry.COBBLE_STONE.id, shaft]
        ];
    }

    onBlockRemoved(world, x, y, z) {
        const facing = BlockBluestonePusherHead.getFacing(world, x, y, z);
        const [dx, dy, dz] = BlockBluestonePusher.getFacingVector(facing);
        const bx = x - dx;
        const by = y - dy;
        const bz = z - dz;
        const baseId = world.getBlockAt(bx, by, bz);
        if (baseId) {
            const baseBlock = Block.getById(baseId);
            if (baseBlock && baseBlock.isPusher) {
                if ((world.getBlockDataAt(bx, by, bz) & 1) === 1) {
                    world.setBlockAt(bx, by, bz, 0);
                    world.setBlockDataAt(bx, by, bz, 0);
                } else {
                    world.scheduleBlockTick(bx, by, bz, 1);
                }
            }
        }
    }
}
