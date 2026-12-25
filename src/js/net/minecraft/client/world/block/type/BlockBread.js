import BlockDecorCube from "./BlockDecorCube.js";
import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockEntitySlicedFood from "../entity/BlockEntitySlicedFood.js";
import {
    SLICE_COUNT,
    getSliceBoundingBox,
    getTotalSlices,
    sliceSlicedFood
} from "./SlicedFoodHelper.js";

// A loaf block. Using a knife on it cuts a bread slice item, removes 2 pixels
// from the clicked side, and removes the block after 8 slices.
export default class BlockBread extends BlockDecorCube {

    static SLICE_COUNT = SLICE_COUNT;

    constructor(id, textureSlotId, options = {}) {
        super(id, textureSlotId, {
            description: "Bread Block",
            frontTexture: "bread_front",
            frontBothSides: true,
            sideTexture: "bread_side",
            topTexture: "bread_top",
            bottomTexture: "bread_top",
            sound: Block.sounds.wood,
            inventoryTab: EnumCreativeInventoryTab.FOODSTUFFS,
            ...options
        });
        this.sliceItemId = null;
        this.hasBlockEntityFlag = true;
    }

    hasBlockEntity() {
        return true;
    }

    createBlockEntity(world, x, y, z) {
        return new BlockEntitySlicedFood(world, x, y, z);
    }

    // The block data holds the slice count, so the facing is kept in the
    // block entity instead of the metadata.
    getPlacementMetadata() {
        return 0;
    }

    onBlockPlaced(world, x, y, z, face) {
        super.onBlockPlaced(world, x, y, z, face);
    }

    onBlockAdded(world, x, y, z) {
        if (!world) {
            return;
        }
        const player = world.minecraft?.player;
        const entity = typeof world.getBlockEntity === 'function'
            ? world.getBlockEntity(x, y, z)
            : null;
        if (!player || !entity) {
            return;
        }
        const dirIndex = Math.floor((player.rotationYaw * 4 / 360) + 0.5) & 3;
        entity.facing = [2, 5, 3, 4][dirIndex];
        if (typeof entity.markDirty === 'function') {
            entity.markDirty();
        }
    }

    getTextureForFace(face, data = 0, x, y, z, world) {
        let facing = 2;
        const entity = world && typeof world.getBlockEntity === 'function'
            ? world.getBlockEntity(x, y, z)
            : null;
        if (entity && typeof entity.facing === 'number') {
            facing = entity.facing;
        }
        return super.getTextureForFace(face, facing);
    }

    getBoundingBox(world, x, y, z) {
        return getSliceBoundingBox(world, x, y, z);
    }

    getCollisionBoundingBox(world, x, y, z) {
        return this.getBoundingBox(world, x, y, z);
    }

    getOpacity(world, x, y, z, block) {
        return !world || getTotalSlices(world, x, y, z) === 0 ? 1 : 0;
    }

    isTranslucent() {
        return true;
    }

    shouldRenderFace(world, x, y, z, face) {
        return true;
    }

    onMouseButton(world, x, y, z, button, heldItemId, face, player) {
        if (button !== 2) {
            return false;
        }

        const held = heldItemId !== undefined ? Block.getById(heldItemId) : null;
        if (!held || held.toolType !== 'knife') {
            return false;
        }

        return sliceSlicedFood(this, world, x, y, z, face, {
            itemId: this.sliceItemId,
            sound: 'step.cloth'
        });
    }
}
