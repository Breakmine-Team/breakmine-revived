import HostileMobEntity from "./HostileMobEntity.js";
import { BlockRegistry } from "../world/block/BlockRegistry.js";
import ItemEntity from "./ItemEntity.js";

export default class SkeletonEntity extends HostileMobEntity {

    static name = 'SkeletonEntity';

    constructor(minecraft, world, id, x, y, z) {
        super(minecraft, world, id, x, y, z, 0.6, 1.99, 20.0, {
            name: "Skeleton",
            ranged: true,
            shootDamage: 2
        });
    }

    dropLoot() {
        if (Math.random() < 0.7) {
            this.world.addEntity(new ItemEntity(
                this.minecraft,
                this.world,
                BlockRegistry.ITEM_BONE.id,
                this.x,
                this.y + 0.2,
                this.z
            ));
        }
        if (Math.random() < 0.6) {
            this.world.addEntity(new ItemEntity(
                this.minecraft,
                this.world,
                BlockRegistry.ITEM_ARROW.id,
                this.x,
                this.y + 0.2,
                this.z
            ));
        }
    }
}
