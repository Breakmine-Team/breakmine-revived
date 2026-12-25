import CraftingRecipe from "./CraftingRecipe.js";
import Block from "../../world/block/Block.js";

// One piece of leather armor plus one dye makes a dyed copy of the armor.
// The dye mapping is handed in by CraftingRegistry so the colors stay there.
export default class LeatherDyeRecipe extends CraftingRecipe {
    constructor(dyeColors) {
        super(0, 1);
        this.dyeColors = dyeColors;
        this.result = null;
    }

    matches(gridItems) {
        this.result = null;
        const items = (gridItems || []).filter((item) => this.getItemTypeId(item) !== 0);
        if (items.length !== 2) {
            return false;
        }

        let armor = null;
        let dyeColor = null;
        for (const item of items) {
            const id = this.getItemTypeId(item);
            if (this.dyeColors.has(id)) {
                if (dyeColor !== null) return false;
                dyeColor = this.dyeColors.get(id);
                continue;
            }
            const block = Block.getById(id);
            if (block && block.material === 'leather' && block.armorSlot) {
                if (armor !== null) return false;
                armor = item;
                continue;
            }
            return false;
        }

        if (!armor || dyeColor === null) {
            return false;
        }

        const stack = typeof armor.copy === 'function' ? armor.copy() : null;
        if (!stack) {
            return false;
        }
        stack.setCount(1);
        stack.setColor(dyeColor);
        this.result = stack;
        return true;
    }

    getResult() {
        return this.result ? this.result.copy() : null;
    }

    getItemTypeId(item) {
        if (!item) return 0;
        if (typeof item === 'number') return item;
        if (typeof item === 'object') {
            if (typeof item.isEmpty === 'function' && item.isEmpty()) return 0;
            if (typeof item.getType === 'function') return item.getType();
            if (item.typeId !== undefined) return item.typeId;
        }
        return 0;
    }
}
