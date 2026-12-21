import BlockEntityBluestoneDust from "./BlockEntityBluestoneDust.js";
import BlockEntityRegistry from "./BlockEntityRegistry.js";

// The payload is the same stored power level as a bluestone wire; the separate
// id keeps the two wire types distinguishable in saved worlds.
export default class BlockEntityPurplestoneDust extends BlockEntityBluestoneDust {

    static id = "purplestone_dust";
}

BlockEntityRegistry.register(BlockEntityPurplestoneDust);
