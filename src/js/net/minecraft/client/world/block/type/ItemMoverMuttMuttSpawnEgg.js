import ItemSpawnEgg from "./ItemSpawnEgg.js";
import MoverMuttMuttEntity from "../../../entity/MoverMuttMuttEntity.js";

export default class ItemMoverMuttMuttSpawnEgg extends ItemSpawnEgg {

    constructor(id) {
        super(id, "Mover Mutt Mutt", 0xf2c14e);
    }

    createEntity(minecraft, world, x, y, z) {
        return new MoverMuttMuttEntity(minecraft, world, -2, x, y, z);
    }
}
