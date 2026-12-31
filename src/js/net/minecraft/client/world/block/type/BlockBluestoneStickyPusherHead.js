import BlockBluestonePusherHead from "./BlockBluestonePusherHead.js";
import { BlockRegistry } from "../BlockRegistry.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockBluestoneStickyPusherHead extends BlockBluestonePusherHead {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Sticky Bluestone Pusher Head";
        this.hardness = 0.3;
        this.inventoryTab = EnumCreativeInventoryTab.NOTLISTED;
        this.unpushable = true;
        this.multipart = true;
    }

    pickedItem() { return BlockRegistry.BLUESTONE_STICKY_PUSHER.id; }

    getMultipart(world, x, y, z) {
        const facing = BlockBluestonePusherHead.getFacing(world, x, y, z);
        const { plate, shaft } = BlockBluestonePusherHead.getHeadBoxes(facing);
        return [
            ["texture", null, { texture: 'oak_planks_sticky', bbox: plate }],
            ["block", BlockRegistry.COBBLE_STONE.id, shaft]
        ];
    }
}
