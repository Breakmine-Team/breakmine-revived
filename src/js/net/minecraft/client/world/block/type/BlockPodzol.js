import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import { BlockRegistry } from "../BlockRegistry.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockPodzol extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Podzol";
        this.hardness = 0.5;

        this.sound = Block.sounds.gravel;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
    }

    getPreferredToolType() {
        return 'shovel';
    }

    getParticleTextureFace() {
        return EnumBlockFace.NORTH;
    }

    getTextureForFace(face) {
        switch (face) {
            case EnumBlockFace.TOP:
                return 'podzol_top';
            case EnumBlockFace.BOTTOM:
                return 'dirt';
            default:
                return 'podzol_side';
        }
    }

    getDrop(world, x, y, z) {
        return [BlockRegistry.DIRT.getId(), 1];
    }
}
