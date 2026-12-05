import ModelPig from '../../model/model/ModelPig.js';
import EntityRenderer from '../EntityRenderer.js';
import * as THREE from '../../../../../../../../libraries/three.module.js';

export default class PigRenderer extends EntityRenderer {
    constructor(worldRenderer) {
        super(new ModelPig());

        this.worldRenderer = worldRenderer;

        this.texture = worldRenderer.minecraft.getThreeTexture('terrain/pack/minecraft/textures/entity/pig/pig.png');
        this.texture.magFilter = THREE.NearestFilter;
        this.texture.minFilter = THREE.NearestFilter;
    }

    prepareModel(entity) {
        this.model.texture = this.texture;
        this.tessellator.bindTexture(this.texture);

        // The base class is what detects a stale model and rebuilds the group;
        // without this the model group stays empty and the pig is invisible.
        super.prepareModel(entity);
    }

    render(entity, partialTicks) {
        this.prepareModel(entity);
        super.render(entity, partialTicks);
    }

    fillMeta(entity, meta) {
        super.fillMeta(entity, meta);
        meta.shadowSize = 0.5;
    }
}
