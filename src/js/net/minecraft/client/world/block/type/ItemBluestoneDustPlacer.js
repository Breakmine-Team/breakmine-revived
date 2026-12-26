import ItemGeneric from "./ItemGeneric.js";
import { BlockRegistry } from "../BlockRegistry.js";
import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockPosition from "../../../../util/BlockPosition.js";

export default class ItemBluestoneDustPlacer extends ItemGeneric {

    constructor(id, textureSlotId, description) {
        super(id, textureSlotId, description);
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
    }

    getTextureForFace(face) {
        return 'bluestone';
    }

    // Which wire this item places. Subclasses override it.
    getPlacedBlock() {
        return BlockRegistry.BLUESTONE_DUST;
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        if (!world || x === undefined || y === undefined || z === undefined || !itemstack) {
            return;
        }

        const targetTypeId = world.getBlockAt(x, y, z);
        const targetBlock = Block.getById(targetTypeId);
        const canPlace = targetTypeId === 0 || (targetBlock && targetBlock.isReplaceable(world, x, y, z));

        if (!canPlace) {
            return;
        }

        const placedBlock = this.getPlacedBlock();
        if (placedBlock.isBluestoneDust === true && hitFace && hitFace.y === 1
            && world.getBlockAt(x, y - 1, z) === placedBlock.getId()) {
            return;
        }

        world.setBlockAt(x, y, z, placedBlock.getId());
        placedBlock.onBlockPlaced(world, x, y, z, hitFace);
        if (world && !world.minecraft.player.creative) itemstack.shrink(1);
        world.minecraft.player.swingArm();
        this.notifyServerPlacement(world, x, y, z, hitFace, placedBlock.getId());
    }

    notifyServerPlacement(world, x, y, z, hitFace, blockId) {
        if (world && world.isFieldLocalWorld) {
            return;
        }
        const minecraft = world.minecraft;
        if (!minecraft || !hitFace || !minecraft.playerController ||
            typeof minecraft.playerController.sendBlockPlacementPacket !== 'function') {
            return;
        }
        minecraft.playerController.sendBlockPlacementPacket(
            new BlockPosition(x - hitFace.x, y - hitFace.y, z - hitFace.z),
            minecraft.getFaceValue(hitFace),
            { id: blockId }
        );
    }
}
