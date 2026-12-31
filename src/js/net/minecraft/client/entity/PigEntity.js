import WanderingAnimalEntity from './WanderingAnimalEntity.js';
import { BlockRegistry } from '../world/block/BlockRegistry.js';
import ItemEntity from './ItemEntity.js';

export default class PigEntity extends WanderingAnimalEntity {

    static name = 'PigEntity';
    static SAVE_TYPE_ID = 2;

    constructor(minecraft, world, id, x, y, z) {
        super(minecraft, world, id, x, y, z, 0.9, 0.9, 10.0);
    }

    dropLoot() {
        const count = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
            this.world.addEntity(new ItemEntity(
                this.minecraft,
                this.world,
                BlockRegistry.ITEM_PORKCHOP.id,
                this.x,
                this.y + 0.2,
                this.z
            ));
        }
    }
}
