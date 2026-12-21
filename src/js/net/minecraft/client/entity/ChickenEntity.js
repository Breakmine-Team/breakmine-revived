import WanderingAnimalEntity from './WanderingAnimalEntity.js';
import { BlockRegistry } from '../world/block/BlockRegistry.js';
import ItemEntity from './ItemEntity.js';

export default class ChickenEntity extends WanderingAnimalEntity {

    static name = 'ChickenEntity';
    static SAVE_TYPE_ID = 3;

    constructor(minecraft, world, id, x, y, z) {
        super(minecraft, world, id, x, y, z, 0.4, 0.7, 4.0);
    }

    getEyeHeight() {
        return 0.6;
    }

    dropLoot() {
        this.world.addEntity(new ItemEntity(
            this.minecraft,
            this.world,
            BlockRegistry.ITEM_CHICKEN.id,
            this.x,
            this.y + 0.2,
            this.z
        ));
    }
}
