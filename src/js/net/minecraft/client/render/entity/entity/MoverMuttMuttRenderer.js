import MuttMuttRenderer from './MuttMuttRenderer.js';
import Block from '../../../world/block/Block.js';

/**
 * Renders the Mover Mutt Mutt and the block it carries above its head.
 */
export default class MoverMuttMuttRenderer extends MuttMuttRenderer {

    constructor(worldRenderer) {
        super(worldRenderer);

        this.carriedMesh = null;
        this.carriedBlockId = 0;
        this.carriedBlockData = 0;
    }

    render(entity, partialTicks) {
        this.updateCarriedBlock(entity);
        super.render(entity, partialTicks);
    }

    rebuild(entity) {
        // Keep the carried block mesh when the mutt model is rebuilt,
        // otherwise it disappears for one frame and flickers.
        const carried = this.carriedMesh;
        if (carried !== null && carried.parent === this.group) {
            this.group.remove(carried);
        }
        super.rebuild(entity);
        if (carried !== null) {
            this.group.add(carried);
        }
    }

    updateCarriedBlock(entity) {
        const blockId = entity.carriedBlockId || 0;
        const blockData = entity.carriedBlockData || 0;

        const unchanged = blockId === this.carriedBlockId
            && blockData === this.carriedBlockData
            && this.carriedMesh !== null
            && this.carriedMesh.parent === this.group;

        if (unchanged) {
            return;
        }

        this.clearCarriedBlock();

        this.carriedBlockId = blockId;
        this.carriedBlockData = blockData;

        if (blockId === 0) {
            return;
        }

        const block = Block.getById(blockId);
        if (block === null || block === undefined) {
            return;
        }

        const blockRenderer = this.worldRenderer.blockRenderer;
        if (!blockRenderer || typeof blockRenderer.renderBlockInNullWorld !== 'function') {
            return;
        }

        let brightness = 1.0;
        if (typeof entity.getEntityBrightness === 'function') {
            const value = entity.getEntityBrightness();
            if (Number.isFinite(value)) {
                brightness = value;
            }
        }

        const mesh = blockRenderer.renderBlockInNullWorld(this.group, block, brightness);
        if (mesh === null) {
            return;
        }

        // The entity group is scaled by -7/120 on X and Y and 7/120 on Z.
        // Counter that scale so the carried block has the full world size of 1 block.
        const groupScale = 7.0 / 120.0;
        const blockScale = 1.0 / groupScale;
        mesh.scale.set(-blockScale, -blockScale, blockScale);
        // Put the block center 0.5 above the top of the head (model y = 11 px).
        mesh.position.set(0, 2.4286, 0);
        // Do not tint the carried block with the hurt overlay.
        mesh.userData.skipHurtOverlay = true;

        this.carriedMesh = mesh;
    }

    clearCarriedBlock() {
        if (this.carriedMesh !== null) {
            if (this.carriedMesh.parent === this.group) {
                this.group.remove(this.carriedMesh);
            }
            if (this.carriedMesh.geometry) {
                this.carriedMesh.geometry.dispose();
            }
            this.carriedMesh = null;
        }
    }
}
