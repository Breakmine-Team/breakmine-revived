import Block from "../world/block/Block.js";
import { BlockRegistry } from "../world/block/BlockRegistry.js";
import ItemStack from "../item/ItemStack.js";
import ItemBow from "../world/block/type/ItemBow.js";

export const ENCHANTMENTS = {
    sharpness: { name: "Sharpness", maxLevel: 3 },
    protection: { name: "Protection", maxLevel: 3 },
    power: { name: "Power", maxLevel: 3 },
    efficiency: { name: "Efficiency", maxLevel: 3 }
};

const ROMAN = ["", "I", "II", "III", "IV", "V"];

export function getBookEnchantment(stack) {
    const data = stack && typeof stack.getData === "function" ? stack.getData() : null;
    const ench = data?.enchantment;
    if (!ench || !ENCHANTMENTS[ench.id]) return null;
    return { id: ench.id, level: Math.max(1, Math.min(ENCHANTMENTS[ench.id].maxLevel, Number(ench.level) || 1)) };
}

export function getStackEnchantments(stack) {
    const data = stack && typeof stack.getData === "function" ? stack.getData() : null;
    const ench = data?.enchantments;
    if (!ench || typeof ench !== "object") return {};
    return ench;
}

export function getEnchantmentLevel(stack, id) {
    const ench = getStackEnchantments(stack);
    const level = Number(ench[id]) || 0;
    return level > 0 ? level : 0;
}

export function getEnchantmentName(id, level) {
    const def = ENCHANTMENTS[id];
    if (!def) return "";
    return `${def.name} ${ROMAN[level] || level}`;
}

export function canEnchant(stack, enchantmentId) {
    if (!stack || typeof stack.isEmpty === "function" && stack.isEmpty()) return false;
    if (!ENCHANTMENTS[enchantmentId]) return false;
    const item = Block.getById(stack.getType());
    if (!item) return false;

    switch (enchantmentId) {
        case "sharpness":
            return item.isTool === true && (item.toolType === "sword" || item.toolType === "axe");
        case "efficiency":
            return item.isTool === true && (item.toolType === "pickaxe" || item.toolType === "shovel"
                || item.toolType === "axe" || item.toolType === "hoe");
        case "power":
            return item instanceof ItemBow || item.toolType === "bow";
        case "protection":
            return !!item.armorSlot;
        default:
            return false;
    }
}

export function applyEnchantment(stack, enchantmentId, level) {
    const data = stack.getData() ? { ...stack.getData() } : {};
    const ench = data.enchantments && typeof data.enchantments === "object" ? { ...data.enchantments } : {};
    const maxLevel = ENCHANTMENTS[enchantmentId]?.maxLevel || 1;
    const clamped = Math.max(1, Math.min(maxLevel, Number(level) || 1));
    ench[enchantmentId] = Math.max(ench[enchantmentId] || 0, clamped);
    data.enchantments = ench;
    stack.setData(data);
    return stack;
}

export function describeStack(stack) {
    if (!stack || stack.isEmpty()) return "";
    const typeId = stack.getType();
    if (typeId === BlockRegistry.ITEM_ENCHANTED_BOOK?.id) {
        const book = getBookEnchantment(stack);
        return book ? `§d${getEnchantmentName(book.id, book.level)}` : "";
    }
    const ench = getStackEnchantments(stack);
    const lines = [];
    for (const id of Object.keys(ench)) {
        if (!ENCHANTMENTS[id]) continue;
        const level = Number(ench[id]) || 0;
        if (level > 0) lines.push(`§d${getEnchantmentName(id, level)}`);
    }
    return lines.join("\n");
}

export function createEnchantedBook(rand, forcedId = null) {
    const ids = Object.keys(ENCHANTMENTS);
    const id = forcedId && ENCHANTMENTS[forcedId] ? forcedId : ids[Math.floor(rand() * ids.length) % ids.length];
    const maxLevel = ENCHANTMENTS[id].maxLevel;
    const level = 1 + Math.floor(rand() * maxLevel) % maxLevel;
    return new ItemStack(BlockRegistry.ITEM_ENCHANTED_BOOK.id, 1, null, {
        enchantment: { id, level }
    });
}
