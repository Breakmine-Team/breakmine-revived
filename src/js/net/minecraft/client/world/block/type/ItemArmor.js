import ItemGeneric from "./ItemGeneric.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ItemStack from "../../../item/ItemStack.js";

// Armor sits in the four armor slots of the player inventory. Right clicking
// with it in hand puts it on the matching slot.
export default class ItemArmor extends ItemGeneric {

    static SLOTS = {
        helmet: 36,
        chestplate: 37,
        leggings: 38,
        boots: 39
    };

    constructor(id, textureName, name, material, armorSlot, armorPoints) {
        super(id, 0, name);
        this.tex = textureName;
        this.material = material;
        this.armorSlot = armorSlot;
        this.armorPoints = armorPoints;
        this.inventoryTab = EnumCreativeInventoryTab.COMBAT;
    }

    getTextureForFace(face) {
        return this.tex;
    }

    // Leather armour items use grayscale icons and take a tint, the same as
    // the armour on the player. Other materials stay untinted.
    getColor() {
        return this.material === "leather" ? 0xa06540 : 0xffffff;
    }

    getDescription() {
        return `${this.description}\n§7Armor: ${this.armorPoints}§r`;
    }

    onUse(world, x, y, z, itemstack) {
        const player = world?.minecraft?.player;
        if (!player || !itemstack || itemstack.isEmpty()) {
            return;
        }

        const inventory = player.inventory;
        const target = ItemArmor.SLOTS[this.armorSlot];
        if (target === undefined) {
            return;
        }

        const previous = inventory.getItemInSlot(target).copy();
        inventory.setItem(target, itemstack.copy());
        inventory.setItem(inventory.selectedSlotIndex, previous.isEmpty() ? new ItemStack(0, 0) : previous);

        player.swingArm();
    }
}
