import Block from "./Block.js";
import BlockRenderType from "../../../util/BlockRenderType.js";
import EnumBlockFace from "../../../util/EnumBlockFace.js";
import BoundingBox from "../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../gui/EnumCreativeInventoryTab.js";

export default class Item extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.boundingBox = new BoundingBox(0.0, 0.0, 0.0, 0.0, 1.0, 1.0);
        this.isTool = false;
        this.durability = 0;
        this.inventoryTab = EnumCreativeInventoryTab
    }

    getMaxDurability() {
        const durability = Number(this.durability);
        return Number.isFinite(durability) && durability > 0 ? Math.floor(durability) : 0;
    }

    getStackDamage(stack) {
        const data = stack && typeof stack.getData === 'function' ? stack.getData() : null;
        const damage = Number(data?.damage);
        return Number.isFinite(damage) && damage > 0 ? Math.floor(damage) : 0;
    }

    setStackDamage(stack, damage) {
        if (!stack || typeof stack.setData !== 'function') return;
        const current = stack.getData();
        const data = current && typeof current === 'object' ? { ...current } : {};
        const next = Math.max(0, Math.floor(Number(damage) || 0));
        if (next > 0) {
            data.damage = next;
        } else {
            delete data.damage;
        }
        stack.setData(Object.keys(data).length > 0 ? data : null);
    }

    damageStack(stack, amount = 1) {
        const max = this.getMaxDurability();
        if (max <= 0 || !stack || stack.isEmpty()) return false;
        const step = Math.max(1, Math.floor(Number(amount) || 1));
        const next = this.getStackDamage(stack) + step;
        if (next >= max) {
            this.setStackDamage(stack, max);
            return true;
        }
        this.setStackDamage(stack, next);
        return false;
    }

    getDurabilityBar(stack) {
        const max = this.getMaxDurability();
        if (max <= 0 || !stack || stack.isEmpty()) return null;
        const damage = this.getStackDamage(stack);
        if (damage <= 0) return null;
        const remaining = Math.max(0, max - damage);
        return { remaining, max, ratio: remaining / max };
    }

    getDurabilityText(stack) {
        const max = this.getMaxDurability();
        if (max <= 0 || !stack || stack.isEmpty()) return "";
        const remaining = Math.max(0, max - this.getStackDamage(stack));
        return `§7Durability: ${remaining} / ${max}§r`;
    }

    _syncToolDamage(player, inventory) {
        const now = performance.now();
        const last = player._lastToolDamageSync || 0;
        if (now - last >= 250) {
            player._lastToolDamageSync = now;
            inventory.notifyInventoryChanged?.();
        } else if (!player._toolDamageSyncTimer) {
            player._toolDamageSyncTimer = setTimeout(() => {
                player._toolDamageSyncTimer = null;
                player._lastToolDamageSync = performance.now();
                player.inventory?.notifyInventoryChanged?.();
            }, 250);
        }
    }

    damageInWorld(world, stack, amount = 1) {
        const minecraft = world?.minecraft;
        const player = minecraft?.player;
        if (!stack || stack.isEmpty() || !player || player.creative || player.spectator) return false;
        if (this.getMaxDurability() <= 0) return false;

        const broke = this.damageStack(stack, amount);
        const inventory = player.inventory;
        if (inventory) {
            if (broke) {
                if (inventory.getItemInSelectedSlot?.() === stack) {
                    inventory.setItemInSelectedSlot(null);
                } else {
                    const items = inventory.items || [];
                    for (let i = 0; i < items.length; i++) {
                        if (inventory.getItemInSlot(i) === stack) {
                            inventory.setItem(i, null);
                            break;
                        }
                    }
                }
            } else {
                this._syncToolDamage(player, inventory);
            }
        }

        if (broke && minecraft.soundManager?.playSound) {
            minecraft.soundManager.playSound('random.break', player.x, player.y, player.z, 1.0, 1.0);
        }
        if (broke) {
            minecraft.itemRenderer?.scheduleDirty?.('hotbar');
            minecraft.itemRenderer?.scheduleDirty?.('inventory');
        }
        return broke;
    }
    
    getTextureForFace(face) {
        return 'missing';
    }

    isItem() {
        return true;
    }

    getRenderType() {
        return BlockRenderType.ITEM;
    }
}
