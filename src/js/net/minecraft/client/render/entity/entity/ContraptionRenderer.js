import EntityRenderer from "../EntityRenderer.js";

export default class ContraptionRenderer extends EntityRenderer {

    constructor(worldRenderer) {
        super(null);

        this.worldRenderer = worldRenderer;
    }

    fillMeta(entity, meta) {
    }

    isRebuildRequired(entity) {
        return false;
    }

    rebuild(entity) {
    }

    render(entity, partialTicks) {
    }
}
