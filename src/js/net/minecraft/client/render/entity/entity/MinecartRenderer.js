import EntityRenderer from "../EntityRenderer.js";
import ModelMinecart from "../../model/model/ModelMinecart.js";
import MathHelper from "../../../../util/MathHelper.js";
import * as THREE from "../../../../../../../../libraries/three.module.js";

const MODEL_SCALE = 1 / 16;

const CART_LIFT = 5 * MODEL_SCALE;

export default class MinecartRenderer extends EntityRenderer {

    constructor(worldRenderer) {
        super(new ModelMinecart());

        this.worldRenderer = worldRenderer;

        this.texture = worldRenderer.minecraft.getThreeTexture(
            "terrain/pack/minecraft/textures/entity/minecart.png"
        );
        this.texture.magFilter = THREE.NearestFilter;
        this.texture.minFilter = THREE.NearestFilter;

        this.tessellator.litMaterial.alphaTest = 0.5;
        this.tessellator.unlitMaterial.alphaTest = 0.5;
    }

    prepareModel(entity) {
        this.tessellator.bindTexture(this.texture);
        super.prepareModel(entity);
    }

    render(entity, partialTicks) {
        if (entity.isDead) {
            this.group.visible = false;
            return;
        }

        this.prepareModel(entity);

        const x = entity.prevX + (entity.x - entity.prevX) * partialTicks;
        const y = entity.prevY + (entity.y - entity.prevY) * partialTicks;
        const z = entity.prevZ + (entity.z - entity.prevZ) * partialTicks;

        let yaw = entity.rotationYaw;
        let deltaYaw = yaw - entity.prevRotationYaw;
        while (deltaYaw < -180) deltaYaw += 360;
        while (deltaYaw >= 180) deltaYaw -= 360;
        yaw = entity.prevRotationYaw + deltaYaw * partialTicks;

        this.group.visible = true;
        this.group.position.set(x, y + CART_LIFT, z);
        this.group.rotation.y = MathHelper.toRadians(90 - yaw);
        this.group.scale.set(-MODEL_SCALE, -MODEL_SCALE, MODEL_SCALE);

        this.model.render(
            this.group, 0, 0, entity.ticksExisted + partialTicks, 0, 0, partialTicks
        );
    }
}
