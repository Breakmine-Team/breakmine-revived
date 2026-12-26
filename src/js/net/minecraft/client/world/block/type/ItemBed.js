import ItemGeneric from "./ItemGeneric.js";
import Block from "../Block.js";
import { BlockRegistry } from "../BlockRegistry.js";
import BlockBed from "./BlockBed.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockPosition from "../../../../util/BlockPosition.js";

export default class ItemBed extends ItemGeneric {

    constructor(id, textureSlotId = 0, description = "Red Bed") {
        super(id, textureSlotId, description);
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
        this.itemTexture = "bed";
    }

    getTextureForFace(face) {
        return this.itemTexture;
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        if (!world || x === undefined || y === undefined || z === undefined || !itemstack) {
            return false;
        }

        const bed = BlockRegistry.BED;
        const head = BlockRegistry.BED_HEAD;
        const targetTypeId = world.getBlockAt(x, y, z);
        const targetBlock = Block.getById(targetTypeId);
        const canPlace = targetTypeId === 0 || (targetBlock && targetBlock.isReplaceable(world, x, y, z));
        if (!canPlace) {
            return false;
        }

        const minecraft = world.minecraft;
        const player = minecraft ? minecraft.player : null;
        const facing = BlockBed.getFacingFromYaw(player ? player.rotationYaw : 0);
        const [dx, dz] = BlockBed.OFFSETS[facing];
        const headX = x + dx;
        const headZ = z + dz;
        const headId = world.getBlockAt(headX, y, headZ);

        if (headId !== 0) {
            const headBlock = Block.getById(headId);
            if (!headBlock || !headBlock.isReplaceable(world, headX, y, headZ)) {
                return false;
            }
        }

        world.setBlockAt(x, y, z, bed.getId(), facing);
        if (world.getBlockAt(headX, y, headZ) !== head.getId()) {
            world.setBlockAt(headX, y, headZ, head.getId(), facing);
        }

        if (player) {
            if (!player.creative) {
                itemstack.shrink(1);
            }
            player.swingArm();
        }

        this.notifyServerPlacement(world, x, y, z, hitFace, bed.getId());
        return true;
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
