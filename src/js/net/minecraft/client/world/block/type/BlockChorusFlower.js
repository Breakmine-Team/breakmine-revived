import BlockChorusPlant from "./BlockChorusPlant.js";

export default class BlockChorusFlower extends BlockChorusPlant {

    constructor(id, textureSlotId, textureName, name) {
        super(id, textureSlotId, textureName, name);
        this.shiftDescription = "Drops a chorus fruit";
    }
}
