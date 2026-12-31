import Tessellator from "../Tessellator.js";
import MathHelper from "../../../util/MathHelper.js";
import * as THREE from "../../../../../../../libraries/three.module.js";

export default class EntityRenderer {

    constructor(model) {
        this.model = model;
        this.tessellator = new Tessellator();
        this.group = new THREE.Object3D();
        this.hurtTimestamp = 0;
        this.appliedHurt = false;
        this.hurtOverlayDirty = true;
    }

    rebuild(entity) {
        let meta = {};
        this.fillMeta(entity, meta);
        this.group.buildMeta = meta;

        this.group.clear();

        let brightness = this.group.buildMeta.brightness;
        this.tessellator.setColor(brightness, brightness, brightness);
        this.model.rebuild(this.tessellator, this.group);
        this.hurtOverlayDirty = true;
    }

    fillMeta(entity, meta) {
        meta.brightness = entity.getEntityBrightness();
        meta.lit = this.tessellator.getLit();
    }

    isRebuildRequired(entity) {
        if (typeof this.group.buildMeta === "undefined") {
            return true;
        }

        let currentMeta = {};
        this.fillMeta(entity, currentMeta);
        let previousMeta = this.group.buildMeta;

        for (let key in currentMeta) {
            if (currentMeta[key] !== previousMeta[key]) {
                return true;
            }
        }
        return false;
    }

    render(entity, partialTicks) {
        this.prepareModel(entity);

        const prevBodyYaw = Number.isFinite(entity.prevRenderYawOffset) ? entity.prevRenderYawOffset : (Number.isFinite(entity.prevRotationYaw) ? entity.prevRotationYaw : (entity.rotationYaw ?? 0));
        const bodyYaw = Number.isFinite(entity.renderYawOffset) ? entity.renderYawOffset : (entity.rotationYaw ?? 0);
        const prevHeadYaw = Number.isFinite(entity.prevRotationYawHead) ? entity.prevRotationYawHead : prevBodyYaw;
        const headYaw = Number.isFinite(entity.rotationYawHead) ? entity.rotationYawHead : bodyYaw;
        let rotationBody = this.interpolateRotation(prevBodyYaw, bodyYaw, partialTicks);
        let rotationHead = this.interpolateRotation(prevHeadYaw, headYaw, partialTicks);

        const prevSwingStrength = Number.isFinite(entity.prevLimbSwingStrength) ? entity.prevLimbSwingStrength : 0;
        const swingStrength = Number.isFinite(entity.limbSwingStrength) ? entity.limbSwingStrength : 0;
        const swingProgress = Number.isFinite(entity.limbSwingProgress) ? entity.limbSwingProgress : 0;
        let limbSwingStrength = prevSwingStrength + (swingStrength - prevSwingStrength) * partialTicks;
        let limbSwing = swingProgress - swingStrength * (1.0 - partialTicks);

        let yaw = rotationHead - rotationBody;
        const prevPitch = Number.isFinite(entity.prevRotationPitch) ? entity.prevRotationPitch : (entity.rotationPitch ?? 0);
        const pitchValue = Number.isFinite(entity.rotationPitch) ? entity.rotationPitch : prevPitch;
        let pitch = prevPitch + (pitchValue - prevPitch) * partialTicks;

        let interpolatedX = entity.prevX + (entity.x - entity.prevX) * partialTicks;
        let interpolatedY = entity.prevY + (entity.y - entity.prevY) * partialTicks;
        let interpolatedZ = entity.prevZ + (entity.z - entity.prevZ) * partialTicks;

        this.group.position.setX(interpolatedX);
        this.group.position.setY(interpolatedY + 1.4);
        this.group.position.setZ(interpolatedZ);

        let scale = 7.0 / 120.0;
        this.group.scale.set(-scale, -scale, scale);

        this.group.rotation.x = 0;
        this.group.rotation.z = 0;
        this.group.rotation.y = MathHelper.toRadians(-rotationBody + 180);

        let timeAlive = entity.ticksExisted + partialTicks;
        let stack = entity.renderer.group;
        this.model.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);

        const hurt = performance.now() - this.hurtTimestamp < 300;
        if (hurt !== this.appliedHurt || this.hurtOverlayDirty) {
            this.appliedHurt = hurt;
            this.hurtOverlayDirty = false;
            this.group.traverse(child => {
                if (!child.isMesh || !child.material) return;
                if (child.userData && child.userData.skipHurtOverlay) return;
                const baseColor = Number.isFinite(child.material.userData?.baseColor)
                    ? child.material.userData.baseColor
                    : 0xffffff;
                child.material.color.setHex(hurt ? 0xffaaaa : baseColor);
                child.material.vertexColors = hurt
                    ? false
                    : Boolean(child.geometry?.getAttribute?.('color'));
            });
        }
    }

    interpolateRotation(prevValue, value, partialTicks) {
        let factor;
        for (factor = value - prevValue; factor < -180.0; factor += 360.0) {
        }
        while (factor >= 180.0) {
            factor -= 360.0;
        }
        return prevValue + partialTicks * factor;
    }

    prepareModel(entity) {
        if (this.isRebuildRequired(entity)) {
            this.rebuild(entity);
        }
    }

}
