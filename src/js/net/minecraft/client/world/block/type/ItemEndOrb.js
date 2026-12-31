import ItemGeneric from "./ItemGeneric.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiCreditsScroll from "../../../gui/screens/GuiCreditsScroll.js";

export default class ItemEndOrb extends ItemGeneric {

    constructor(id, textureName = "orb_end", description = "The End Orb") {
        super(id, textureName, description);
        this.inventoryTab = EnumCreativeInventoryTab.MISC;
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        const minecraft = world?.minecraft;
        if (!minecraft || world.isFieldLocalWorld === true) {
            return false;
        }
        minecraft.displayScreen(new GuiCreditsScroll());
        return true;
    }
}
