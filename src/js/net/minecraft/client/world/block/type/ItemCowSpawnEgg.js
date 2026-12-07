import ItemSpawnEgg from "./ItemSpawnEgg.js";
import CowEntity from "../../../entity/CowEntity.js";

export default class ItemCowSpawnEgg extends ItemSpawnEgg {

    constructor(id) {
        super(id, "Cow", 0x8a5a3a);
    }

    createEntity(minecraft, world, x, y, z) {
        return new CowEntity(minecraft, world, -2, x, y, z);
    }
}
