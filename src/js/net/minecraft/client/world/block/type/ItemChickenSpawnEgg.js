import ItemSpawnEgg from "./ItemSpawnEgg.js";
import ChickenEntity from "../../../entity/ChickenEntity.js";

export default class ItemChickenSpawnEgg extends ItemSpawnEgg {

    constructor(id) {
        super(id, "Chicken", 0xa03e2f);
    }

    createEntity(minecraft, world, x, y, z) {
        return new ChickenEntity(minecraft, world, -2, x, y, z);
    }
}
