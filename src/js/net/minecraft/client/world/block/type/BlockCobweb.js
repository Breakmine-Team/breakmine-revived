import Block from "../Block.js";
import { BlockRegistry } from "../BlockRegistry.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockRenderType from "../../../../util/BlockRenderType.js";

export default class BlockCobweb extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Cobweb";
        this.hardness = 0.4;
        this.sound = Block.sounds.cloth;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
        this.noFaceCull = true;
    }

    getRenderType() {
        return BlockRenderType.DECORATION;
    }

    getTextureForFace() {
        return "cobweb";
    }

    isSolid() {
        return false;
    }

    isTranslucent() {
        return true;
    }

    getOpacity() {
        return 0;
    }

    getCollisionBoundingBox() {
        return null;
    }

    getDrop() {
        return [BlockRegistry.ITEM_STRING.id, 1];
    }

    shouldRenderFace() {
        return true;
    }
}
