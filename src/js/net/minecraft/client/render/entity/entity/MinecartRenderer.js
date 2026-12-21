import EntityRenderer from "../EntityRenderer.js";
import ModelMinecart from "../../model/model/ModelMinecart.js";
import MathHelper from "../../../../util/MathHelper.js";
import * as THREE from "../../../../../../../../libraries/three.module.js";

// The model is measured in texture pixels, so it is drawn at one sixteenth of a
// block per pixel, the same scale vanilla uses.
const MODEL_SCALE = 1 / 16;

// The floor plate hangs five pixels below the model's origin. Lifting the group
// by that much puts the underside of the cart on the entity's feet, which is the
// surface of the rail.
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

        // Entity textures are cut out rather than blended. The walls' undersides
        // are blank pixels and lie flush with the floor plate, so they have to be
        // discarded instead of writing depth, or they fight with the floor.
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
        // The vanilla cart model runs along x rather than z, so it needs a
        // quarter turn on top of the usual entity heading.
        this.group.rotation.y = MathHelper.toRadians(90 - yaw);
        this.group.scale.set(-MODEL_SCALE, -MODEL_SCALE, MODEL_SCALE);

        this.model.render(
            this.group, 0, 0, entity.ticksExisted + partialTicks, 0, 0, partialTicks
        );
    }
}
