import Item from "../Item.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

// A paint brush. There is nothing for it to paint yet, so using it does
// nothing; it is here to be held and to have a place to grow into.
export default class ItemPaintBrush extends Item {

    static TEXTURE = 'paint_brush';

    constructor(id, description = "Paint Brush") {
        super(id, 0);
        this.description = description;
        this.inventoryTab = EnumCreativeInventoryTab.TOOLS;
        this.isTool = true;
    }

    getTextureForFace(face) {
        return ItemPaintBrush.TEXTURE;
    }
}
