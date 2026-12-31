import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockEntitySlicedFood from "../entity/BlockEntitySlicedFood.js";
import {
    SLICE_COUNT,
    getSliceBoundingBox,
    getTotalSlices,
    sliceSlicedFood
} from "./SlicedFoodHelper.js";

export default class BlockCheese extends Block {

    static SLICE_COUNT = SLICE_COUNT;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Cheese";
        this.textureName = "cheese";
        this.hardness = 0.5;
        this.sound = Block.sounds.cloth;
        this.inventoryTab = EnumCreativeInventoryTab.FOODSTUFFS;
        this.sliceItemId = null;
        this.hasBlockEntityFlag = true;
    }

    hasBlockEntity() {
        return true;
    }

    createBlockEntity(world, x, y, z) {
        return new BlockEntitySlicedFood(world, x, y, z);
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

    onMouseButton(world, x, y, z, button, heldItemId, face, player) {
        if (button !== 2) {
            return false;
        }

        const held = heldItemId !== undefined ? Block.getById(heldItemId) : null;
        if (held && held.toolType === 'knife') {
            return sliceSlicedFood(this, world, x, y, z, face, {
                itemId: this.sliceItemId,
                sound: 'step.cloth'
            });
        }

        if (!sliceSlicedFood(this, world, x, y, z, face, {
            itemId: null,
            sound: 'random.eat'
        })) {
            return false;
        }

        const playerEntity = world.minecraft?.player;
        if (playerEntity) {
            playerEntity.health = Math.min(20, playerEntity.health + 8);
            playerEntity.sendHealthUpdate();
        }
        return true;
    }

    getTextureForFace(face) {
        return this.textureName;
    }

    isTranslucent() {
        return true;
    }

    shouldRenderFace(world, x, y, z, face) {
        return true;
    }

}
