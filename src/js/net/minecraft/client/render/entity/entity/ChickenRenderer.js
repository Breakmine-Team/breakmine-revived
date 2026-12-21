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

        // The chicken sheet is alpha-cutout: the leg boxes and the wing edges
        // are transparent around the painted strips. Chunk geometry draws
        // front faces only and the unseen texels still write depth, so the
        // legs read as flat paper and each spinning wing vanishes whenever its
        // painted side faces away. Vanilla draws the model double-sided with
        // an alpha test, which keeps both legs and both sides of the wings
        // visible. This tessellator is per renderer, so it only affects
        // chickens.
        for (const material of [this.tessellator.litMaterial, this.tessellator.unlitMaterial]) {
            material.side = THREE.DoubleSide;
            material.alphaTest = 0.5;
        }
    }

    prepareModel(entity) {
        this.model.texture = this.texture;
        this.tessellator.bindTexture(this.texture);

        // The base class detects a stale model and rebuilds the group; without
        // this the model group stays empty and the chicken is invisible.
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
