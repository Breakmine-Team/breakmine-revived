import ItemBluestoneDustPlacer from "./ItemBluestoneDustPlacer.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class ItemPurplestoneDustPlacer extends ItemBluestoneDustPlacer {

    getTextureForFace(face) {
        return 'purplestone';
    }

    getPlacedBlock() {
        return BlockRegistry.PURPLESTONE_DUST;
    }
}
