import HostileMobEntity from "./HostileMobEntity.js";
import { BlockRegistry } from "../world/block/BlockRegistry.js";
import ItemEntity from "./ItemEntity.js";

export default class ZombieEntity extends HostileMobEntity {

    static name = 'ZombieEntity';

    constructor(minecraft, world, id, x, y, z) {
        super(minecraft, world, id, x, y, z, 0.6, 1.95, 20.0, {
            name: "Zombie",
            attackDamage: 2
        });
    }

    dropLoot() {
        const roll = Math.random();
        if (roll < 0.6) {
            this.world.addEntity(new ItemEntity(
                this.minecraft,
                this.world,
                BlockRegistry.ITEM_ROTTEN_FLESH.id,
                this.x,
                this.y + 0.2,
                this.z
            ));
        }
    }
}
