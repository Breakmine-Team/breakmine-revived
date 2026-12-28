import MuttMuttModel from '../../model/model/ModelMuttMutt.js';
import EntityRenderer from '../EntityRenderer.js';
import * as THREE from '../../../../../../../../libraries/three.module.js';

/**
 * Renderer for the MuttMutt entity.
 */
export default class MuttMuttRenderer extends EntityRenderer {
    constructor(worldRenderer) {
        // Initialize with the Mutt Mutt model
        super(new MuttMuttModel());

        this.worldRenderer = worldRenderer;
        this.textures = new Map();
        this.currentTexname = null;

        // Load the standard mutt mutt texture once
        this.texture = this.getTexture('');
        if (this.texture) {
            this.model.texture = this.texture;
        }
    }

    getTexture(texname) {
        if (this.textures.has(texname)) {
            return this.textures.get(texname);
        }

        const texture = this.worldRenderer.minecraft.getThreeTexture(
            `terrain/pack/minecraft/textures/entity/muttmutt/muttmutt${texname}.png`
        );
        if (texture) {
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
        }
        this.textures.set(texname, texture || null);
        return texture || null;
    }

    prepareModel(entity) {
        const texname = entity.texname ?? '';
        if (this.currentTexname !== texname) {
            const texture = this.getTexture(texname);
            if (texture) {
                this.currentTexname = texname;
                this.texture = texture;
                this.model.texture = texture;
                this.tessellator.bindTexture(texture);
            }
        }
        super.prepareModel(entity);
    }

    fillMeta(entity, meta) {
        super.fillMeta(entity, meta);
        meta.shadowSize = 0.5; 
    }
}