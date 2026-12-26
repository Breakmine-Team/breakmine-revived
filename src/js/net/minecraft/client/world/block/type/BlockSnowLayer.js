import Block from "../Block.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

// Vanilla snow layer: metadata 0 to 7 means 1 to 8 layers.
// Each layer is 1/8 of a block high. One layer is walk-through and can be
// replaced by a placed block; two or more layers have a collision box.
export default class BlockSnowLayer extends Block {

    constructor(id, textureSlotId = 0, textureName = "snow", name = "Snow Layer") {
        super(id, textureSlotId);
        this.textureName = textureName;
        this.description = name;
        this.hardness = 0.1;
        this.sound = Block.sounds.grass;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
        this.isSnowLayer = true;
    }

    getLayers(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : 0;
        return (data & 7) + 1;
    }

    getTextureForFace() {
        return this.textureName;
    }

    getBoundingBox(world, x, y, z) {
        const layers = this.getLayers(world, x, y, z);
        return new BoundingBox(0, 0, 0, 1, layers / 8, 1);
    }

    getCollisionBoundingBox(world, x, y, z) {
        const data = world ? (world.getBlockDataAt(x, y, z) & 7) : 0;
        if (data === 0) {
            return null;
        }
        return new BoundingBox(0, 0, 0, 1, data / 8, 1);
    }

    isSolid() {
        return false;
    }

    isReplaceable(world, x, y, z) {
        return world ? (world.getBlockDataAt(x, y, z) & 7) === 0 : false;
    }

    getOpacity() {
        return 0.0;
    }

    getAmbientOcclusion() {
        return true;
    }

    canCastAmbientOcclusion() {
        return true;
    }

    // Neighbors above the snow layer must still show their side faces, but a
    // block below it can cull its top face: every layer covers the full 1x1
    // footprint. Only a full eight-layer stack covers a neighbor's side face.
    occludesNeighborFace(world, x, y, z, neighborFace) {
        if (neighborFace === EnumBlockFace.TOP) {
            return true;
        }
        if (neighborFace === EnumBlockFace.BOTTOM) {
            return false;
        }
        return this.getLayers(world, x, y, z) >= 8;
    }

    getPreferredToolType() {
        return 'shovel';
    }

    shouldRenderFace(world, x, y, z, face, prefetchedTypeId) {
        if (face !== EnumBlockFace.TOP && face !== EnumBlockFace.BOTTOM) {
            const neighborId = prefetchedTypeId !== undefined
                ? prefetchedTypeId
                : world.getBlockAtFace(x, y, z, face);
            if (neighborId === this.id) {
                const neighborLayers = this.getLayers(world, x + face.x, y + face.y, z + face.z);
                return neighborLayers < this.getLayers(world, x, y, z);
            }
        }
        return super.shouldRenderFace(world, x, y, z, face, prefetchedTypeId);
    }

    getDrop() {
        return [this.id, 1];
    }
}
