import Container from "../Container.js";
import Slot from "../Slot.js";
import Block from "../../world/block/Block.js";
import GuiContainerSurvival from "../../gui/screens/container/GuiContainerSurvival.js";
import ItemStack from "../../item/ItemStack.js";
import CraftingRegistry from "../../crafting/CraftingRegistry.js";

export default class ContainerSurvival extends Container {

    constructor(player) {
        super();

        this.itemList = [];
        this.minecraft = player.minecraft;
        let playerInventory = player.inventory;

        const armorSlot = (index, x, y, armorSlot) => new Slot(playerInventory, index, x, y, stack => {
            const item = Block.getById(stack.getType());
            return !!item && item.armorSlot === armorSlot;
        });
        this.addSlot(armorSlot(36, 8, 8, 'helmet'));
        this.addSlot(armorSlot(37, 8, 26, 'chestplate'));
        this.addSlot(armorSlot(38, 8, 44, 'leggings'));
        this.addSlot(armorSlot(39, 8, 62, 'boots'));
        this.addSlot(new Slot(playerInventory, 40, 77, 62));

        let offset = 46;
        this.addSlot(new Slot(playerInventory, offset + 0, 100 - 12 + 10, 26 - 8)); 
        this.addSlot(new Slot(playerInventory, offset + 1, 100 + 6 + 10, 26 - 8));  
        this.addSlot(new Slot(playerInventory, offset + 2, 100 - 12 + 10, 44 - 8)); 
        this.addSlot(new Slot(playerInventory, offset + 3, 100 + 6 + 10, 44 - 8));  

        this.addSlot(new Slot(playerInventory, offset + 4, 144 + 10, 36 - 8)); 

        for (let y = 0; y < 3; ++y) {
            for (let x = 0; x < 9; ++x) {
                this.addSlot(new Slot(playerInventory, (y * 9 + x) + 9, 8 + x * 18, 84 + y * 18));
            }
        }

        for (let x = 0; x < 9; ++x) {
            this.addSlot(new Slot(playerInventory, x, 8 + x * 18, 142));
        }

        this.initItems();
        this.scrollTo(0);
        this.refreshCraftingResult();
    }

    refreshCraftingResult() {
        const playerInventory = this.minecraft?.player?.inventory;
        if (!playerInventory) {
            return;
        }

        const result = CraftingRegistry.getCraftResult([
            playerInventory.getItemInSlot(46),
            playerInventory.getItemInSlot(47),
            playerInventory.getItemInSlot(48),
            playerInventory.getItemInSlot(49)
        ], 2, 2);

        if (result) {
            playerInventory.setItem(50, result);
        } else {
            playerInventory.setItem(50, new ItemStack(0, 0));
        }
    }

    onSlotClick(slot, player, mouseButton = 0) {
        if (slot.inventory === player.inventory && slot.index === 50) {
            const resultItem = player.inventory.getItemInSlot(50);
            if (!resultItem.isEmpty()) {
                const cursor = player.inventory.itemInCursor;
                if (cursor.isEmpty() || (cursor.isItemEqual(resultItem) && cursor.getCount() + resultItem.getCount() <= cursor.getMaxStackSize())) {
                    if (cursor.isEmpty()) {
                        player.inventory.itemInCursor = resultItem.copy();
                    } else {
                        cursor.grow(resultItem.getCount());
                    }
                    for (let i = 46; i <= 49; i++) {
                        const item = player.inventory.getItemInSlot(i);
                        if (item && !item.isEmpty()) {
                            item.shrink(1);
                        }
                    }
                    player.inventory.setItem(50, new ItemStack(0, 0));
                }
            }
        } else {
            super.onSlotClick(slot, player, mouseButton);
        }

        this.refreshCraftingResult();
        this.dirty = true;
    }

    swapWithHotbar(slot, inventoryPlayer, hotbarIndex) {
        if ([50].includes(slot.index)) return;
        let slotInventory = slot.inventory;
        let slotItem = slotInventory.getItemInSlot(slot.index).copy();

        inventoryPlayer.setItem(hotbarIndex, slotItem);

        this.dirty = true;
    }

    scrollTo(scrollOffset) {
        let xOffset = (this.itemList.length + 9 - 1) / 9 - 5;
        let yOffset = Math.floor((scrollOffset * xOffset) + 0.5);

        if (yOffset < 0) {
            yOffset = 0;
        }

        for (let y = 0; y < 5; ++y) {
            for (let x = 0; x < 9; ++x) {
                let index = x + (y + yOffset) * 9;

                if (index >= 0 && index < this.itemList.length) {
                    GuiContainerSurvival.inventory.setItem(x + y * 9, this.itemList[index]);
                } else {
                    GuiContainerSurvival.inventory.setItem(x + y * 9, null);
                }
            }
        }
    }

    initItems() {
        Block.blocks.forEach((block) => {
            this.itemList.push(block.getId());
        });


    }
}