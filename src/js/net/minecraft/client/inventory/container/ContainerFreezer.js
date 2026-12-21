import Container from "../Container.js";
import Slot from "../Slot.js";
import ItemStack from "../../item/ItemStack.js";
import InventoryBasic from "../inventory/InventoryBasic.js";
import FreezingRegistry from "../../freezing/FreezingRegistry.js";
import Block from "../../world/block/Block.js";

const STORAGE_SIZE = 27;

// The freezer is cold storage laid out like a chest: whatever freezable food
// sits in it slowly turns into its frozen variant and stays frozen there.
export default class ContainerFreezer extends Container {

    constructor(player, blockPosition = null) {
        super();

        this.minecraft = player.minecraft;
        this.player = player;
        this.blockPosition = blockPosition;
        this.freezerInventory = this.getBlockInventory(player, blockPosition, STORAGE_SIZE, "freezer");
        this.ensureCapacity(player);

        for (let y = 0; y < 3; ++y) {
            for (let x = 0; x < 9; ++x) {
                this.addSlot(new Slot(this.freezerInventory, y * 9 + x, 8 + x * 18, 18 + y * 18));
            }
        }

        let playerInventory = player.inventory;

        for (let y = 0; y < 3; ++y) {
            for (let x = 0; x < 9; ++x) {
                this.addSlot(new Slot(playerInventory, (y * 9 + x) + 9, 8 + x * 18, 85 + y * 18));
            }
        }

        for (let x = 0; x < 9; ++x) {
            this.addSlot(new Slot(playerInventory, x, 8 + x * 18, 143));
        }
    }

    getKey() {
        if (!this.blockPosition) {
            return null;
        }
        return `freezer:${this.blockPosition.x}:${this.blockPosition.y}:${this.blockPosition.z}`;
    }

    // Freezers used to be a two slot input/output machine, so a restored world
    // can still hand us the old small inventory.
    ensureCapacity(player) {
        const inventory = this.freezerInventory;
        if (!inventory || !Array.isArray(inventory.items) || inventory.items.length >= STORAGE_SIZE) {
            return;
        }

        const grown = new InventoryBasic(STORAGE_SIZE);
        for (let i = 0; i < inventory.items.length; i++) {
            grown.setItem(i, inventory.getItemInSlot(i));
        }

        this.freezerInventory = grown;

        const world = player?.minecraft?.world;
        const key = this.getKey();
        if (world?.blockInventories && key) {
            world.blockInventories.set(key, grown);
        }
    }

    tick() {
        const before = this.getSlotsSignature();
        ContainerFreezer.tickFreezer(this.freezerInventory, this.blockPosition, this.minecraft?.world, this.player);

        if (this.getSlotsSignature() !== before) {
            this.dirty = true;
        }
    }

    getSlotsSignature() {
        let signature = "";
        const size = this.freezerInventory.items?.length || STORAGE_SIZE;
        for (let i = 0; i < size; i++) {
            const stack = this.freezerInventory.getItemInSlot(i);
            signature += stack.getType() + ":" + stack.getCount() + ";";
        }
        return signature;
    }

    // Runs once per world tick, whether or not the screen is open, so food
    // keeps freezing in a closed freezer too.
    static tickFreezer(inv, blockPosition, world, player = null) {
        if (!inv) {
            return false;
        }

        if (world) {
            if (inv._freezeTick === world.ticks) {
                return false;
            }
            inv._freezeTick = world.ticks;
        }

        if (world && blockPosition) {
            const block = Block.getById(world.getBlockAt(blockPosition.x, blockPosition.y, blockPosition.z));
            if (!block || typeof block.isFreezer !== "function" || !block.isFreezer()) {
                const key = `freezer:${blockPosition.x}:${blockPosition.y}:${blockPosition.z}`;
                world.blockInventories?.delete(key);
                return false;
            }
        }

        const size = inv.items?.length || 0;
        if (!Array.isArray(inv.freezeProgress) || inv.freezeProgress.length !== size) {
            inv.freezeProgress = new Array(size).fill(0);
        }

        let changed = false;

        for (let i = 0; i < size; i++) {
            const stack = inv.getItemInSlot(i);
            const frozenTypeId = stack.isEmpty() ? 0 : FreezingRegistry.getFrozenResult(stack.getType());

            if (!frozenTypeId) {
                inv.freezeProgress[i] = 0;
                continue;
            }

            inv.freezeProgress[i]++;
            if (inv.freezeProgress[i] >= FreezingRegistry.FREEZE_TICKS) {
                inv.freezeProgress[i] = 0;
                inv.setItem(i, new ItemStack(frozenTypeId, stack.getCount()));
                changed = true;
            }
        }

        if (changed && player) {
            ContainerFreezer.sendInventory(player, blockPosition, inv);
        }

        return changed;
    }

    static sendInventory(player, blockPosition, inventory) {
        if (!blockPosition || !inventory?.toNetworkState) {
            return;
        }

        const networkController = player?.minecraft?.playerController;
        const networkHandler = networkController?.getNetworkHandler?.();
        const networkManager = networkHandler?.getNetworkManager?.();
        if (networkManager?.sendJson) {
            networkManager.sendJson({
                type: 'blockInventory',
                username: player.username,
                key: `freezer:${blockPosition.x}:${blockPosition.y}:${blockPosition.z}`,
                position: blockPosition,
                inventory: inventory.toNetworkState()
            });
        }
    }

    syncInventory() {
        ContainerFreezer.sendInventory(this.player, this.blockPosition, this.freezerInventory);
    }

    onSlotClick(slot, player, mouseButton = 0) {
        super.onSlotClick(slot, player, mouseButton);

        if (slot.inventory === this.freezerInventory) {
            this.syncInventory();
        }

        this.dirty = true;
    }

    swapWithHotbar(slot, inventoryPlayer, hotbarIndex) {
        super.swapWithHotbar(slot, inventoryPlayer, hotbarIndex);

        if (slot.inventory === this.freezerInventory) {
            this.syncInventory();
            this.dirty = true;
        }
    }
}
