import ModelPlayer from '../../model/model/ModelPlayer.js';
import EntityRenderer from '../EntityRenderer.js';
import * as THREE from '../../../../../../../../libraries/three.module.js';

export default class SkeletonRenderer extends EntityRenderer {
    constructor(worldRenderer) {
        super(new ModelPlayer());

        this.worldRenderer = worldRenderer;

        this.model.setSkinLayout(false, false, 1);

        this.texture = worldRenderer.minecraft.getThreeTexture('terrain/pack/minecraft/textures/entity/skeleton/skeleton.png');
        this.texture.magFilter = THREE.NearestFilter;
        this.texture.minFilter = THREE.NearestFilter;
    }

    prepareModel(entity) {
        this.model.texture = this.texture;
        this.tessellator.bindTexture(this.texture);
        super.prepareModel(entity);
    }

    render(entity, partialTicks) {
        this.prepareModel(entity);

        this.model.swingProgress = -9991;
        this.model.hasItemInHand = false;
        this.model.isSneaking = false;
        this.model.isSitting = false;
        this.model.isBlocking = false;
        this.model.isSleeping = false;
        this.model.armPose = 'skeleton';

        super.render(entity, partialTicks);
    }

    fillMeta(entity, meta) {
        super.fillMeta(entity, meta);
        meta.shadowSize = 0.5;
        meta.skeleton = true;
    }
}
