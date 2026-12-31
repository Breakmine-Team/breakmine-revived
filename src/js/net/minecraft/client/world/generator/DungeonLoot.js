import InventoryBasic from "../../inventory/inventory/InventoryBasic.js";
import ItemStack from "../../item/ItemStack.js";
import { BlockRegistry } from "../block/BlockRegistry.js";
import { createEnchantedBook } from "../../enchanting/EnchantmentRegistry.js";

function hashSeed(x, y, z) {
    const text = `${x},${y},${z}`;
    let h = 2166136261 >>> 0;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function makeRandom(seed) {
    let state = (seed || 1) >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function createDungeonLoot(x, y, z) {
    const inventory = new InventoryBasic(27);
    const rand = makeRandom(hashSeed(x, y, z));
    const slots = [];
    for (let i = 0; i < 27; i++) slots.push(i);
    for (let i = slots.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = slots[i];
        slots[i] = slots[j];
        slots[j] = tmp;
    }

    const place = (stack) => {
        if (!stack || stack.isEmpty() || slots.length === 0) return;
        const slot = slots.pop();
        inventory.setItem(slot, stack);
    };

    const B = BlockRegistry;
    const orbs1 = () => new ItemStack(B.ITEM_STAGE1_ORB.id, 1);
    const orbs2 = () => new ItemStack(B.ITEM_STAGE2_ORB.id, 1);

    if (rand() < 0.8) place(orbs1());
    if (rand() < 0.5) place(orbs1());
    if (rand() < 0.25) place(new ItemStack(B.ITEM_STAGE1_ORB.id, 2));
    if (rand() < 0.32) place(orbs2());
    if (rand() < 0.12) place(orbs2());

    if (rand() < 0.6) place(createEnchantedBook(rand));
    if (rand() < 0.35) place(createEnchantedBook(rand));

    if (rand() < 0.65) place(new ItemStack(B.ITEM_STRING.id, 1 + Math.floor(rand() * 4)));
    if (rand() < 0.55) place(new ItemStack(B.ITEM_ARROW.id, 2 + Math.floor(rand() * 7)));
    if (rand() < 0.4) place(new ItemStack(B.ITEM_IRON.id, 1 + Math.floor(rand() * 3)));
    if (rand() < 0.35) place(new ItemStack(B.ITEM_BREAD.id, 1 + Math.floor(rand() * 2)));
    if (rand() < 0.35) place(new ItemStack(B.COBWEB.id, 1 + Math.floor(rand() * 3)));

    return inventory;
}
