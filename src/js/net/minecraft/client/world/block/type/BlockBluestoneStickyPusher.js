import Block from "../Block.js";
import BlockBluestonePusher from "./BlockBluestonePusher.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

const PUSHER_HEAD_ID = 171;

export default class BlockBluestoneStickyPusher extends BlockBluestonePusher {

    constructor(id, textureSlotId) {
        super(id, textureSlotId, PUSHER_HEAD_ID);
        this.description = "Sticky Bluestone Pusher";
        this.hardness = 0.3;
        this.isBluestoneConsumer = true;
        this.isPusher = true;
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
    }

    pickedItem() { return this.id; }

    getTextureForFace(face, data, x, y, z, world) {
        const blockData = this.resolveTextureData(data, x, y, z, world);
        const facing = BlockBluestonePusher.getFacingFromData(blockData);
        const frontFace = BlockBluestonePusher.getFacingFace(facing);
        const extended = (blockData & 1) === 1;

        if (face === frontFace) {
            return extended ? 'cobblestone_frame_on' : 'oak_planks_sticky';
        } else if (face === frontFace.opposite()) {
            return 'cobblestone_frame';
        }
        return extended ? 'bluestonePusherOn' : 'bluestoneStickyPusherOff';
    }

    updateState(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) return;

        const data = world.getBlockDataAt(x, y, z) || 0;
        const facing = BlockBluestonePusher.getFacingFromData(data);
        const [dx, dy, dz] = BlockBluestonePusher.getFacingVector(facing);
        const fx = x + dx;
        const fy = y + dy;
        const fz = z + dz;
        const ax = fx + dx;
        const ay = fy + dy;
        const az = fz + dz;
        const isNowPowered = this.isPowered(world, x, y, z);
        const currentState = data & 1;

        if (isNowPowered && currentState === 0) {
            const pushed = this.pushBlockOnFacing(world, x, y, z);
            if (pushed) {
                world.setBlockDataAt(x, y, z, BlockBluestonePusher.getFacingData(facing, true));
                world.setBlockAt(fx, fy, fz, this.headBlockId);
                world.setBlockDataAt(fx, fy, fz, BlockBluestonePusher.getFacingData(facing, true));
                world.onBlockChanged(x, y, z);
                world.onBlockChanged(fx, fy, fz);
            }
        } else if (!isNowPowered && currentState === 1) {
            world.setBlockDataAt(x, y, z, BlockBluestonePusher.getFacingData(facing, false));

            const headPresent = world.getBlockAt(fx, fy, fz) === this.headBlockId;
            if (headPresent) {
                world.setBlockAt(fx, fy, fz, 0);
                world.setBlockDataAt(fx, fy, fz, 0);

                const attachedId = world.getBlockAt(ax, ay, az);
                if (attachedId !== undefined && attachedId !== null && attachedId !== 0 && attachedId !== -1) {
                    const attachedBlock = Block.getById(attachedId);
                    if (attachedBlock && !attachedBlock.unpushable) {
                        const attachedData = world.getBlockDataAt(ax, ay, az) || 0;
                        world.setBlockAt(fx, fy, fz, attachedId);
                        world.setBlockDataAt(fx, fy, fz, attachedData);
                        world.setBlockAt(ax, ay, az, 0);
                        world.setBlockDataAt(ax, ay, az, 0);
                        world.onBlockChanged(ax, ay, az);
                    }
                }
                world.onBlockChanged(fx, fy, fz);
            }

            world.onBlockChanged(x, y, z);
        }
    }
}
