import ItemGeneric from "./ItemGeneric.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ItemStack from "../../../item/ItemStack.js";

export default class ItemArmor extends ItemGeneric {

    static SLOTS = {
        helmet: 36,
        chestplate: 37,
        leggings: 38,
        boots: 39
    };

    static PIECE_DURABILITY = {
        helmet: 11,
        chestplate: 16,
        leggings: 15,
        boots: 13
    };

    static MATERIAL_MULTIPLIER = {
        leather: 5,
        chainmail: 15,
        iron: 15,
        gold: 7,
        diamond: 33,
        turtle: 25
    };

    constructor(id, textureName, name, material, armorSlot, armorPoints) {
        super(id, 0, name);
        this.tex = textureName;
        this.material = material;
        this.armorSlot = armorSlot;
        this.armorPoints = armorPoints;
        this.durability = (ItemArmor.PIECE_DURABILITY[armorSlot] || 1)
            * (ItemArmor.MATERIAL_MULTIPLIER[material] || 5);
        this.inventoryTab = EnumCreativeInventoryTab.COMBAT;
        ItemStack.setMaxStackSize(id, 1);
    }

    getTextureForFace(face) {
        return this.tex;
    }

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
