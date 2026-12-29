import BlockStoneLike from "./BlockStoneLike.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockHellBricks extends BlockStoneLike {

    constructor(id, textureSlotId) {
        super(id, textureSlotId, "nether_bricks", "Hell Bricks", 2.0, [id, 1], "pickaxe");
        this.inventoryTab = EnumCreativeInventoryTab.BUILDING_BLOCKS;
    }
}
