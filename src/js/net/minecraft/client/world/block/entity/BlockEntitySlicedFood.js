import BlockEntity from "../BlockEntity.js";
import TagInt from "../../../../nbt/tag/builtin/IntTag.js";
import BlockEntityRegistry from "./BlockEntityRegistry.js";

// Remembers how many slices were cut from each side of a bread or cheese
// block, plus the bread block's front facing. The block data keeps the total
// cut count so the server and other players can still limit it to 8.
export default class BlockEntitySlicedFood extends BlockEntity {

    static id = "sliced_food";

    constructor(world, x, y, z) {
        super(world, x, y, z);
        this.cuts = [0, 0, 0, 0, 0, 0];
        this.facing = 2;
    }

    writeToNBT(tag) {
        super.writeToNBT(tag);
        for (let i = 0; i < 6; i++) {
            tag.put(new TagInt("cut" + i, this.cuts[i] | 0));
        }
        tag.put(new TagInt("facing", this.facing | 0));
    }

    readFromNBT(tag) {
        super.readFromNBT(tag);
        for (let i = 0; i < 6; i++) {
            this.cuts[i] = Math.max(0, tag.getValue("cut" + i, 0) | 0);
        }
        this.facing = tag.getValue("facing", 2) | 0;
    }
}

BlockEntityRegistry.register(BlockEntitySlicedFood);
