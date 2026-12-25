import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ItemEdible from "../ItemEdible.js";

export default class ItemGrilledCheese extends ItemEdible {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Grilled Cheese";
        this.healAmount = 6;
        this.inventoryTab = EnumCreativeInventoryTab.FOODSTUFFS;
    }

    getTextureForFace(face) {
        return 'grilled_cheese';
    }
}
