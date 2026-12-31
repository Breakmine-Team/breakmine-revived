import BlockFence from "./BlockFence.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockHellBrickFence extends BlockFence {

    constructor(id, textureSlotId, brickId) {
        super(id, textureSlotId, "hell_brick", brickId);
        this.description = "Hell Brick Fence";
        this.hardness = 2.0;
        this.inventoryTab = EnumCreativeInventoryTab.BUILDING_BLOCKS;
    }

    getPreferredToolType() {
        return "pickaxe";
    }

    getTextureForFace() {
        return "nether_bricks";
    }
}
