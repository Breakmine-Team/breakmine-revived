import BlockEntityBluestoneDust from "./BlockEntityBluestoneDust.js";
import BlockEntityRegistry from "./BlockEntityRegistry.js";

export default class BlockEntityPurplestoneDust extends BlockEntityBluestoneDust {

    static id = "purplestone_dust";
}

BlockEntityRegistry.register(BlockEntityPurplestoneDust);
