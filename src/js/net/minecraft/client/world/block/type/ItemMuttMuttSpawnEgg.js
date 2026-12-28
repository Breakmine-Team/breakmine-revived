import ItemSpawnEgg from "./ItemSpawnEgg.js";
import MuttMuttEntity from "../../../entity/MuttMuttEntity.js";

export default class ItemMuttMuttSpawnEgg extends ItemSpawnEgg {

    constructor(id) {
        super(id, "Mutt Mutt", 0x000000);
    }

    createEntity(minecraft, world, x, y, z) {
        return new MuttMuttEntity(minecraft, world, -2, x, y, z);
    }
}
