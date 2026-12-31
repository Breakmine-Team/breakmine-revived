import EntityRenderer from '../EntityRenderer.js';
import ModelBase from '../../model/ModelBase.js';
import ModelRenderer from '../../model/renderer/ModelRenderer.js';
import * as THREE from '../../../../../../../../libraries/three.module.js';

class ModelCustomBox extends ModelBase {
    constructor() {
        super();
        this.body = new ModelRenderer('body', 16, 16)
            .setTextureOffset(0, 0)
            .setRotationPoint(0.0, 8.0, 0.0)
            .addBox(-4.0, -4.0, -4.0, 8, 8, 8);
    }

    rebuild(tessellator, group) {
        super.rebuild(tessellator, group);
        this.body.rebuild(tessellator, group);
    }

    render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
        this.body.render();
        super.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
    }
}

export default class CustomEntityRenderer extends EntityRenderer {
    constructor(worldRenderer) {
        super(new ModelCustomBox());
        this.worldRenderer = worldRenderer;
        this.texture = null;
        try {
            const minecraft = worldRenderer?.minecraft;
            if (minecraft) {
                this.texture = minecraft.getThreeTexture('terrain/pack/minecraft/textures/entity/pig/pig.png') || null;
            }
        } catch (err) {
            this.texture = null;
        }
        if (this.texture) {
            this.texture.magFilter = THREE.NearestFilter;
            this.texture.minFilter = THREE.NearestFilter;
        }
    }

    prepareModel(entity) {
        if (this.texture) {
            this.model.texture = this.texture;
            this.tessellator.bindTexture(this.texture);
        }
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
