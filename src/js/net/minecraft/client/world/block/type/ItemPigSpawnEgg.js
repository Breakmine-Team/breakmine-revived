import ItemSpawnEgg from "./ItemSpawnEgg.js";
import PigEntity from "../../../entity/PigEntity.js";

export default class ItemPigSpawnEgg extends ItemSpawnEgg {

    constructor(id) {
        super(id, "Pig", 0xf0a5a2);
    }

    createEntity(minecraft, world, x, y, z) {
        return new PigEntity(minecraft, world, -2, x, y, z);
    }
}
