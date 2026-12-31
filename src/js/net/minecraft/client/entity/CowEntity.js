import WanderingAnimalEntity from './WanderingAnimalEntity.js';
import { BlockRegistry } from '../world/block/BlockRegistry.js';
import ItemEntity from './ItemEntity.js';

export default class CowEntity extends WanderingAnimalEntity {

    static name = 'CowEntity';
    static SAVE_TYPE_ID = 1;

    constructor(minecraft, world, id, x, y, z) {
        super(minecraft, world, id, x, y, z, 0.9, 1.4, 10.0);
    }

    getEyeHeight() {
        return 1.3;
    }

    dropLoot() {
        const count = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
            this.world.addEntity(new ItemEntity(
                this.minecraft,
                this.world,
                BlockRegistry.ITEM_BEEF.id,
                this.x,
                this.y + 0.2,
                this.z
            ));
        }
        const leatherCount = Math.floor(Math.random() * 3);
        for (let i = 0; i < leatherCount; i++) {
            this.world.addEntity(new ItemEntity(
                this.minecraft,
                this.world,
                BlockRegistry.ITEM_LEATHER.id,
                this.x,
                this.y + 0.2,
                this.z
            ));
        }
    }
}
