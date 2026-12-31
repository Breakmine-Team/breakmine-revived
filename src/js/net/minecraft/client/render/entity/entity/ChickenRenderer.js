import ModelChicken from '../../model/model/ModelChicken.js';
import EntityRenderer from '../EntityRenderer.js';
import * as THREE from '../../../../../../../../libraries/three.module.js';

export default class ChickenRenderer extends EntityRenderer {
    constructor(worldRenderer) {
        super(new ModelChicken());

        this.worldRenderer = worldRenderer;

        this.texture = worldRenderer.minecraft.getThreeTexture('terrain/pack/minecraft/textures/entity/chicken.png');
        this.texture.magFilter = THREE.NearestFilter;
        this.texture.minFilter = THREE.NearestFilter;

        for (const material of [this.tessellator.litMaterial, this.tessellator.unlitMaterial]) {
            material.side = THREE.DoubleSide;
            material.alphaTest = 0.5;
        }
    }

    prepareModel(entity) {
        this.model.texture = this.texture;
        this.tessellator.bindTexture(this.texture);

        super.prepareModel(entity);
    }

    render(entity, partialTicks) {
        this.prepareModel(entity);
        super.render(entity, partialTicks);
    }

    fillMeta(entity, meta) {
        super.fillMeta(entity, meta);
        meta.shadowSize = 0.3;
    }
}
