import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockBalancer extends Block {

    static TEXTURE = 'balancer';

    static RIGHTING = 0.04;

    static TILT_DAMPING = 0.9;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);

        this.description = "Balancer";
        this.shiftDescription = "Keeps the contraption it is part of level: it rights the hull and stops it rocking, so a boat does not capsize";
        this.hardness = 1.5;

        this.textureName = BlockBalancer.TEXTURE;
        this.inventoryTab = EnumCreativeInventoryTab.MACHINES;

        this.isBalancer = true;
    }

    getTextureForFace() {
        return BlockBalancer.TEXTURE;
    }
}
