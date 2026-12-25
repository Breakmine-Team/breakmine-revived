import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockSandstone extends Block {

    constructor(id, textureSlotId, options = {}) {
        super(id, textureSlotId);
        this.description = options.name ?? "Sandstone";
        this.sideTexture = options.sideTexture ?? "sandstone_normal";
        this.topTexture = options.topTexture ?? "sandstone_top";
        this.bottomTexture = options.bottomTexture ?? "sandstone_bottom";
        this.hardness = options.hardness ?? 0.8;

        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.BUILDING_BLOCKS;
    }

    getPreferredToolType() {
        return 'pickaxe';
    }

    getTextureForFace(face) {
        if (face === EnumBlockFace.TOP) {
            return this.topTexture;
        }
        if (face === EnumBlockFace.BOTTOM) {
            return this.bottomTexture;
        }
        return this.sideTexture;
    }
}
