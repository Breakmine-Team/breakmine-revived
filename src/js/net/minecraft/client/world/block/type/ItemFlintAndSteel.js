import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import Item from "../Item.js";
import Block from "../Block.js";
import { BlockRegistry } from "../BlockRegistry.js";
import BlockPosition from "../../../../util/BlockPosition.js";
import ItemStack from "../../../item/ItemStack.js";

export default class ItemFlint extends Item {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Flint and Steel";
        this.isTool = false;
        this.durability = 64;
        this.inventoryTab = EnumCreativeInventoryTab.TOOLS;
        ItemStack.setMaxStackSize(id, 1);
    }

    getTextureForFace(face) {
        return 'flint_and_steel';
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        if (!world || x === undefined || y === undefined || z === undefined || !hitFace) {
            return;
        }
        if (world.isFieldLocalWorld) {
            return;
        }

        const minecraft = world.minecraft;
        if (!minecraft) {
            return;
        }

        const controller = minecraft.playerController;
        const canNotifyServer = !!controller && typeof controller.sendBlockPlacementPacket === 'function';

        const clickedX = x - hitFace.x;
        const clickedY = y - hitFace.y;
        const clickedZ = z - hitFace.z;

        if (minecraft.player) {
            minecraft.player.swingArm();
        }

        const faceValue = typeof minecraft.getFaceValue === 'function'
            ? minecraft.getFaceValue(hitFace)
            : 0;

        const clickedBlock = Block.getById(world.getBlockAt(clickedX, clickedY, clickedZ));
        if (clickedBlock && typeof clickedBlock.ignite === "function") {
            clickedBlock.ignite(world, clickedX, clickedY, clickedZ);
        } else if (!canNotifyServer) {
            this.placeFire(world, x, y, z);
        }

        if (canNotifyServer) {
            controller.sendBlockPlacementPacket(
                new BlockPosition(clickedX, clickedY, clickedZ),
                255,
                { id: this.id },
                faceValue
            );
        }

        this.damageInWorld(world, itemstack, 1);
    }

    placeFire(world, x, y, z) {
        const fire = BlockRegistry.FIRE;
        if (!fire || !this.canPlaceFireAt(world, x, y, z)) {
            return false;
        }

        world.setBlockAt(x, y, z, fire.getId(), 0);
        return true;
    }

    canPlaceFireAt(world, x, y, z) {
        const existingId = world.getBlockAt(x, y, z);
        if (existingId !== 0) {
            const existing = Block.getById(existingId);
            if (!existing || typeof existing.isReplaceable !== 'function' || !existing.isReplaceable(world, x, y, z)) {
                return false;
            }
        }

        const fire = BlockRegistry.FIRE;
        return !!fire && (typeof fire.canPlaceAt !== 'function' || fire.canPlaceAt(world, x, y, z));
    }
}
