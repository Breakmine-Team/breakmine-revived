import Container from "../Container.js";
import Slot from "../Slot.js";
import ItemStack from "../../item/ItemStack.js";
import InventoryBasic from "../inventory/InventoryBasic.js";
import { BlockRegistry } from "../../world/block/BlockRegistry.js";
import { createDungeonLoot } from "../../world/generator/DungeonLoot.js";

const SINGLE_CHEST_SIZE = 27;
const DOUBLE_CHEST_SIZE = 54;

export default class ContainerChest extends Container {

    constructor(player, blockPosition = null, partnerPosition = null) {
        super();

        this.minecraft = player.minecraft;
        this.blockPosition = blockPosition;
        this.partnerPosition = partnerPosition || null;
        this.doubleChest = this.partnerPosition !== null;
        this.inventoryPosition = this.getInventoryPosition();

        const size = this.doubleChest ? DOUBLE_CHEST_SIZE : SINGLE_CHEST_SIZE;

        const world = player?.minecraft?.world;
        const key = this.getKey();
        const pos = this.inventoryPosition;
        const isIslandChest = world && pos
            && ((world.dimension ?? 0) === 3 || world.worldType === "islands")
            && typeof world.getBlockAt === "function"
            && world.getBlockAt(pos.x, pos.y, pos.z) === BlockRegistry.CHEST.id;
        if (isIslandChest && key) {
            if (!world.blockInventories) world.blockInventories = new Map();
            if (!world.blockInventories.has(key)) {
                world.blockInventories.set(key, createDungeonLoot(pos.x, pos.y, pos.z));
            }
        }

        this.chestInventory = this.getBlockInventory(player, blockPosition, size, "chest", this.inventoryPosition);
        this.ensureCapacity(player, size);

        if (this.doubleChest) {
            this.mergePartnerInventory(player);
        }

        let playerInventory = player.inventory;

        const chestRows = this.doubleChest ? 6 : 3;
        for (let y = 0; y < chestRows; ++y) {
            for (let x = 0; x < 9; ++x) {
                this.addSlot(new Slot(this.chestInventory, y * 9 + x, 8 + x * 18, 18 + y * 18));
            }
        }

        const inventoryY = this.doubleChest ? 139 : 85;
        for (let y = 0; y < 3; ++y) {
            for (let x = 0; x < 9; ++x) {
                this.addSlot(new Slot(playerInventory,  (y * 9 + x) + 9, 8 + x * 18, inventoryY + y * 18));
            }
        }

        const hotbarY = this.doubleChest ? 197 : 143;
        for (let x = 0; x < 9; ++x) {
            this.addSlot(new Slot(playerInventory, x, 8 + x * 18, hotbarY));
        }
    }

    getInventoryPosition() {
        if (!this.doubleChest || !this.blockPosition) {
            return this.blockPosition;
        }

        const a = this.blockPosition;
        const b = this.partnerPosition;
        if (b.x !== a.x) {
            return b.x < a.x ? b : a;
        }
        return b.z < a.z ? b : a;
    }

    getKey() {
        if (!this.inventoryPosition) {
            return null;
        }
        return `chest:${this.inventoryPosition.x}:${this.inventoryPosition.y}:${this.inventoryPosition.z}`;
    }

    ensureCapacity(player, size) {
        const inventory = this.chestInventory;
        if (!inventory || !Array.isArray(inventory.items) || inventory.items.length >= size) {
            return;
        }

        const grown = new InventoryBasic(size);
        for (let i = 0; i < inventory.items.length; i++) {
            grown.setItem(i, inventory.getItemInSlot(i));
        }

        this.chestInventory = grown;

        const world = player?.minecraft?.world;
        const key = this.getKey();
        if (world?.blockInventories && key) {
            world.blockInventories.set(key, grown);
        }
    }

    mergePartnerInventory(player) {
        const world = player?.minecraft?.world;
        const partner = this.partnerPosition;
        if (!world?.blockInventories || !partner) {
            return;
        }

        const partnerKey = `chest:${partner.x}:${partner.y}:${partner.z}`;
        const partnerInventory = world.blockInventories.get(partnerKey);
        if (!partnerInventory || partnerInventory === this.chestInventory || !Array.isArray(partnerInventory.items)) {
            return;
        }

        for (const stack of partnerInventory.items) {
            if (stack && !stack.isEmpty()) {
                this.insertStack(stack);
            }
        }

        world.blockInventories.delete(partnerKey);
        this.dirty = true;

        this.sendInventory(player, partnerKey, new InventoryBasic(partnerInventory.items.length));
        this.sendInventory(player, this.getKey(), this.chestInventory);
    }

    sendInventory(player, key, inventory) {
        if (!key || !inventory?.toNetworkState) {
            return;
        }

        const networkController = player?.minecraft?.playerController;
        const networkHandler = networkController?.getNetworkHandler?.();
        const networkManager = networkHandler?.getNetworkManager?.();
        if (networkManager?.sendJson) {
            networkManager.sendJson({
                type: 'blockInventory',
                username: player.username,
                key: key,
                inventory: inventory.toNetworkState()
            });
        }
    }

    insertStack(stack) {
        const maxStackSize = stack.getMaxStackSize();
        const slots = this.chestInventory.items;
        let remaining = stack.getCount();

        for (let i = 0; i < slots.length && remaining > 0; i++) {
            const slot = this.chestInventory.getItemInSlot(i);
            if (!slot.isEmpty() && slot.getType() === stack.getType()) {
                const amount = Math.min(maxStackSize - slot.getCount(), remaining);
                if (amount > 0) {
                    slot.grow(amount);
                    remaining -= amount;
                }
            }
        }

        for (let i = 0; i < slots.length && remaining > 0; i++) {
            if (this.chestInventory.getItemInSlot(i).isEmpty()) {
                const amount = Math.min(maxStackSize, remaining);
                this.chestInventory.setItem(i, new ItemStack(stack.getType(), amount));
                remaining -= amount;
            }
        }
    }

    onSlotClick(slot, player, mouseButton = 0) {
        super.onSlotClick(slot, player, mouseButton);
        this.dirty = true;

        if (slot.inventory === this.chestInventory) {
            this.sendInventory(player, this.getKey(), this.chestInventory);
        }
    }
}
