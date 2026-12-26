import Block from "../Block.js";
import BlockRenderType from "../../../../util/BlockRenderType.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import RagdollEntity from "../../../entity/RagdollEntity.js";

export default class BlockRagdoll extends Block {

    constructor(id, textureSlotId, textureName, name) {
        super(id, textureSlotId);
        this.description = name;
        this.textureName = textureName;
        this.hardness = 0.4;
        this.sound = Block.sounds.cloth;
        this.inventoryTab = EnumCreativeInventoryTab.MISC;
    }

    getRenderType() {
        return BlockRenderType.ITEM;
    }

    getTextureForFace(face) {
        return this.textureName;
    }

    spawnRagdoll(world, x, y, z) {
        if (!world || typeof world.getBlockAt !== "function" || world.getBlockAt(x, y, z) !== this.id) {
            return;
        }

        if (world.isPreview === true) {
            return;
        }

        world.setBlockAt(x, y, z, 0);

        if (!world.minecraft || typeof world.addEntity !== "function") {
            return;
        }

        const ragdoll = new RagdollEntity(world.minecraft, world, x + 0.5, y, z + 0.5);
        world.addEntity(ragdoll);
    }

    onBlockPlaced(world, x, y, z, face) {
        this.spawnRagdoll(world, x, y, z);
    }

    onBlockAdded(world, x, y, z) {
        this.spawnRagdoll(world, x, y, z);
    }
}
