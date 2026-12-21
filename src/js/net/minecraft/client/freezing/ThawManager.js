import ItemStack from "../item/ItemStack.js";
import FreezingRegistry from "./FreezingRegistry.js";

// Food only stays frozen while it is inside a freezer. Everywhere else - the
// player's inventory, chests, other storage - it warms up: frozen food slowly
// thaws back into what it was frozen from, and raw meat slowly spoils into
// rotten flesh. Freezer inventories are skipped, so their contents are safe.
export default class ThawManager {

    static timers = new WeakMap();

    static reset() {
        this.timers = new WeakMap();
    }

    // Frozen food thaws before it can spoil, so a frozen porkchop becomes a
    // porkchop first and only then starts going bad.
    static getTransform(typeId) {
        const thawedTypeId = FreezingRegistry.getThawResult(typeId);
        if (thawedTypeId) {
            return { typeId: thawedTypeId, ticks: FreezingRegistry.THAW_TICKS };
        }

        const spoiledTypeId = FreezingRegistry.getSpoilResult(typeId);
        if (spoiledTypeId) {
            return { typeId: spoiledTypeId, ticks: FreezingRegistry.SPOIL_TICKS };
        }

        return null;
    }

    static tick(world) {
        if (!world) {
            return;
        }

        const player = world.minecraft?.player;
        if (player?.inventory) {
            ThawManager.tickInventory(player.inventory);
        }

        if (world.blockInventories) {
            for (const [key, inventory] of world.blockInventories) {
                if (key.startsWith("freezer:")) {
                    continue;
                }
                ThawManager.tickInventory(inventory);
            }
        }
    }

    static tickInventory(inventory) {
        const items = inventory?.items;
        if (!Array.isArray(items)) {
            return;
        }

        let timers = ThawManager.timers.get(inventory);
        if (!timers) {
            timers = new Map();
            ThawManager.timers.set(inventory, timers);
        }

        let changed = false;

        for (let i = 0; i < items.length; i++) {
            const stack = inventory.getItemInSlot(i);

            if (!stack || stack.isEmpty()) {
                timers.delete(i);
                continue;
            }

            const transform = ThawManager.getTransform(stack.getType());
            if (!transform) {
                timers.delete(i);
                continue;
            }

            const timer = timers.get(i);
            if (!timer || timer.typeId !== stack.getType() || timer.count !== stack.getCount()
                || timer.target !== transform.typeId) {
                timers.set(i, {
                    typeId: stack.getType(),
                    count: stack.getCount(),
                    target: transform.typeId,
                    ticks: 1
                });
                continue;
            }

            timer.ticks++;
            if (timer.ticks >= transform.ticks) {
                inventory.setItem(i, new ItemStack(transform.typeId, stack.getCount()));
                timers.delete(i);
                changed = true;
            }
        }

        if (changed) {
            inventory.notifyInventoryChanged?.();
        }
    }
}
