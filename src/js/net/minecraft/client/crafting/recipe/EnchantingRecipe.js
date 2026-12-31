import CraftingRecipe from "./CraftingRecipe.js";
import { BlockRegistry } from "../../world/block/BlockRegistry.js";
import {
    canEnchant,
    getBookEnchantment,
    applyEnchantment
} from "../../enchanting/EnchantmentRegistry.js";

export default class EnchantingRecipe extends CraftingRecipe {

    constructor() {
        super(BlockRegistry.ITEM_ENCHANTED_BOOK.id, 1);
        this.result = null;
    }

    matches(gridItems) {
        this.result = null;
        const bookId = BlockRegistry.ITEM_ENCHANTED_BOOK.id;
        const nonEmpty = (gridItems || []).filter(item => {
            if (!item) return false;
            if (typeof item.isEmpty === "function") return !item.isEmpty();
            if (typeof item === "number") return item !== 0;
            return (item.typeId || 0) !== 0;
        });
        if (nonEmpty.length !== 2) return false;

        let book = null;
        let target = null;
        for (const item of nonEmpty) {
            if (item.getType && item.getType() === bookId) {
                book = item;
            } else if (item.getType) {
                target = item;
            }
        }
        if (!book || !target) return false;

        const enchantment = getBookEnchantment(book);
        if (!enchantment) return false;
        if (!canEnchant(target, enchantment.id)) return false;

        const result = target.copy();
        result.setCount(1);
        applyEnchantment(result, enchantment.id, enchantment.level);
        this.result = result;
        return true;
    }

    getResult() {
        return this.result ? this.result.copy() : null;
    }
}
