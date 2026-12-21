import ModelCow from '../../model/model/ModelCow.js';
import EntityRenderer from '../EntityRenderer.js';
import * as THREE from '../../../../../../../../libraries/three.module.js';

export default class CowRenderer extends EntityRenderer {
    constructor(worldRenderer) {
        super(new ModelCow());

        this.worldRenderer = worldRenderer;

        this.texture = worldRenderer.minecraft.getThreeTexture('terrain/pack/minecraft/textures/entity/cow/cow.png');
        this.texture.magFilter = THREE.NearestFilter;
        this.texture.minFilter = THREE.NearestFilter;
    }

    prepareModel(entity) {
        this.model.texture = this.texture;
        this.tessellator.bindTexture(this.texture);

        // The base class detects a stale model and rebuilds the group; without
        // this the model group stays empty and the cow is invisible.
        super.prepareModel(entity);
    }

    render(entity, partialTicks) {
        this.prepareModel(entity);
        super.render(entity, partialTicks);
    }

    fillMeta(entity, meta) {
        super.fillMeta(entity, meta);
        meta.shadowSize = 0.7;
    }
}
