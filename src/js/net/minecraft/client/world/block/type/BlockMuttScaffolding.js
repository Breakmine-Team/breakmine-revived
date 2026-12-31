import BlockScaffolding from "./BlockScaffolding.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class BlockMuttScaffolding extends BlockScaffolding {
    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Scaffolding";
        this.hardness = 0.4;
        this.inventoryTab = EnumCreativeInventoryTab.NOTLISTED;
    }

    getDrop(world, x, y, z) {
        return [];
    }

    pickedItem() {
        return BlockRegistry.SCAFFOLDING.getId();
    }
}
