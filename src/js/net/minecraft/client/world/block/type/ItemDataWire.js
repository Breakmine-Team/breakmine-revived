import ItemBluestoneDustPlacer from "./ItemBluestoneDustPlacer.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class ItemDataWire extends ItemBluestoneDustPlacer {

    getTextureForFace(face) {
        return 'datawire';
    }

    getPlacedBlock() {
        return BlockRegistry.DATA_WIRE;
    }
}
