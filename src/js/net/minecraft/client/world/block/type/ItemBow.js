import Item from "../Item.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ItemStack from "../../../item/ItemStack.js";
import { BlockRegistry } from "../BlockRegistry.js";
import ArrowEntity from "../../../entity/ArrowEntity.js";
import { getEnchantmentLevel } from "../../../enchanting/EnchantmentRegistry.js";

export default class ItemBow extends Item {

    static COOLDOWN_MS = 450;
    static ARROW_SPEED = 1.6;
    static ARROW_DAMAGE = 5;

    constructor(id, description = "Bow") {
        super(id, 0);
        this.description = description;
        this.inventoryTab = EnumCreativeInventoryTab.COMBAT;
        this.isTool = true;
        this.toolType = 'bow';
        this.durability = 384;
        this.lastUse = new WeakMap();
        ItemStack.setMaxStackSize(id, 1);
    }

    getTextureForFace(face) {
        return 'bow';
    }

    countArrows(inventory, arrowId) {
        let total = 0;
        for (let i = 0; i < 36; i++) {
            const stack = inventory.getItemInSlot(i);
            if (stack && !stack.isEmpty() && stack.getType() === arrowId) {
                total += stack.getCount();
            }
        }
        return total;
    }

    consumeArrow(inventory, arrowId) {
        for (let i = 0; i < 36; i++) {
            const stack = inventory.getItemInSlot(i);
            if (stack && !stack.isEmpty() && stack.getType() === arrowId) {
                inventory.removeItem(arrowId, 1, i);
                return true;
            }
        }
        return false;
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        if (!world || world.isFieldLocalWorld === true) {
            return false;
        }

        const minecraft = world.minecraft;
        const player = minecraft ? minecraft.player : null;
        if (!minecraft || !player || player.isDead) {
            return false;
        }

        const now = performance.now();
        const last = this.lastUse.get(player) || 0;
        if (now - last < ItemBow.COOLDOWN_MS) {
            return false;
        }

        const arrowId = BlockRegistry.ITEM_ARROW.id;
        if (!player.creative) {
            if (!this.consumeArrow(player.inventory, arrowId)) {
                return false;
            }
        }

        this.lastUse.set(player, now);

        const eye = player.getPositionEyes(1.0);
        const look = player.getLook(1.0);
        const speed = ItemBow.ARROW_SPEED;

        const arrow = new ArrowEntity(
            minecraft,
            world,
            eye.x + look.x * 0.5,
            eye.y - 0.1 + look.y * 0.5,
            eye.z + look.z * 0.5,
            look.x * speed,
            look.y * speed,
            look.z * speed,
            player,
            ItemBow.ARROW_DAMAGE + getEnchantmentLevel(itemstack, 'power') * 2
        );
        world.addEntity(arrow);

        if (typeof player.swingArm === 'function') {
            player.swingArm();
        }
        if (minecraft.soundManager && typeof minecraft.soundManager.playSound === 'function') {
            minecraft.soundManager.playSound('random.pop', player.x, player.y, player.z, 10, 1.4);
        }
        this.damageInWorld(world, itemstack, 1);
        return true;
    }
}
