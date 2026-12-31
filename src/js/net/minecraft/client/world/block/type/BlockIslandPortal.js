import BlockPortal from "./BlockPortal.js";

const ISLAND_PORTAL_COLOR = 0xc77dff;

export default class BlockIslandPortal extends BlockPortal {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Island Portal";
    }

    getColor() {
        return ISLAND_PORTAL_COLOR;
    }
}
