import BlockFlower from "./BlockFlower.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class BlockGrassPlant extends BlockFlower {

    constructor(id, textureSlotId, textureName, name) {
        super(id, textureSlotId, textureName, name);
    }

    getDrop(world, x, y, z) {
        const roll = Math.random();
        if (roll < 0.3) {
            return [BlockRegistry.ITEM_WHEAT_SEEDS.getId(), 1];
        }
        if (roll < 0.4) {
            return [BlockRegistry.ITEM_BEETROOT_SEEDS.getId(), 1];
        }
        return [this.id, 1];
    }

    getColor(world, x, y, z, face) {
        if (world === null) {
            return 0x7cbd6b;
        }

        if (typeof world.getGrassColorAt === 'function') {
            return world.getGrassColorAt(x, y, z);
        }

        let temperature = world.getTemperature(x, y, z);
        let humidity = world.getHumidity(x, y, z);
        return world.minecraft.grassColorizer.getColor(temperature, humidity);
    }
}
