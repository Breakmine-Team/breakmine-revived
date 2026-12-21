import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import Item from "../Item.js";

// Spawn eggs all use the one generic egg sprite; each mob tints it with its own
// colour through getColor(), the same multiply tint blocks use. No per-mob egg
// textures are needed.
export default class ItemSpawnEgg extends Item {

    constructor(id, entityName, tint) {
        super(id, "spawn_egg");
        this.entityName = entityName;
        this.tint = tint;
        this.description = entityName + " Spawn Egg";
        this.inventoryTab = EnumCreativeInventoryTab.MISC;
    }

    getTextureForFace(face) {
        return "spawn_egg";
    }

    getColor(world, x, y, z, face) {
        return this.tint;
    }

    // Subclasses return the mob this egg spawns at the given position.
    createEntity(minecraft, world, x, y, z) {
        return null;
    }

    onUse(world, x, y, z, itemstack) {
        if (x === undefined || y === undefined || z === undefined) {
            return;
        }

        const minecraft = world.minecraft;
        if (!minecraft || world.isFieldLocalWorld === true) {
            return;
        }

        let spawnY = y;
        for (let i = 0; i < 3 && this.isBlocked(world, x, spawnY, z); i++) {
            spawnY++;
        }

        const entity = this.createEntity(minecraft, world, x + 0.5, spawnY, z + 0.5);
        if (entity === null) {
            return;
        }

        world.addEntity(entity);

        if (minecraft.player && !minecraft.player.creative) {
            itemstack.shrink(1);
            minecraft.itemRenderer.destroy("inventory");
            minecraft.itemRenderer.scheduleDirty("hotbar");
        }
    }

    isBlocked(world, x, y, z) {
        const block = world.getBlockAt(x, y, z);
        return block !== 0 && block !== null && block !== undefined;
    }
}
