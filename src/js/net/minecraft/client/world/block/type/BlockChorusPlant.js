import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class BlockChorusPlant extends Block {

    constructor(id, textureSlotId, textureName, name) {
        super(id, textureSlotId);
        this.description = name;
        this.shiftDescription = "Drops a chorus fruit";
        this.textureName = textureName;
        this.hardness = 0.4;
        this.sound = Block.sounds.wood;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
    }

    getTextureForFace(face) {
        return this.textureName;
    }

    getDrop(world, x, y, z) {
        return [BlockRegistry.ITEM_CHORUS_FRUIT.getId(), 1];
    }
}
