import ItemGeneric from "./ItemGeneric.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ItemStack from "../../../item/ItemStack.js";

export default class ItemEnchantedBook extends ItemGeneric {

    constructor(id, description = "Enchanted Book") {
        super(id, "enchanted_book", description);
        this.inventoryTab = EnumCreativeInventoryTab.MISC;
        ItemStack.setMaxStackSize(id, 1);
    }
}
