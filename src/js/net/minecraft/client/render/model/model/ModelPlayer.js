import ModelRenderer from "../renderer/ModelRenderer.js";
import MathHelper from "../../../../util/MathHelper.js";
import ModelBase from "../ModelBase.js";

const HEAD_OVERLAY_INFLATE = 0.5;
const LAYER_INFLATE = 0.25;

export default class ModelPlayer extends ModelBase {

    static SEATED_LIFT = 0.55;

    constructor(slim = false) {
        super();

        this.swingProgress = 0;
        this.hasItemInHand = false;
        this.isSneaking = false;
        this.isSitting = false;
        this.isBlocking = false;
        this.isSleeping = false;
        this.armPose = null;

        this.width = 64;
        this.height = 32;

        this.slim = null;
        this.modern = null;
        this.skinScale = 1;

        this.head = new ModelRenderer("head", 64, 32);
        this.body = new ModelRenderer("body", 64, 32);

        this.leftArm = new ModelRenderer("left_arm", 64, 32)
            .setRotationPoint(5.0, 2.0, 0.0);

        this.rightArm = new ModelRenderer("right_arm", 64, 32)
            .setRotationPoint(-5.0, 2.0, 0.0);

        this.rightLeg = new ModelRenderer("right_leg", 64, 32)
            .setRotationPoint(-2.0, 12.0, 0.0);

        this.leftLeg = new ModelRenderer("left_leg", 64, 32)
            .setRotationPoint(2.0, 12.0, 0.0);

        this.setSkinLayout(false, slim, 1);
    }

    // modern: true for the 64x64 layout (separate left/right limbs and skin
    // layers), false for the legacy 64x32 layout. scale is the whole-number
    // resolution multiplier for HD skins (128x64, 128x128, 256x256, ...).
    setSkinLayout(modern = false, slim = false, scale = 1) {
        modern = Boolean(modern);
        slim = Boolean(slim);
        scale = Math.max(1, Math.trunc(Number(scale)) || 1);

        if (modern === this.modern && slim === this.slim && scale === this.skinScale) {
            return this;
        }

        this.modern = modern;
        this.slim = slim;
        this.skinScale = scale;

        const textureWidth = 64 * scale;
        const textureHeight = (modern ? 64 : 32) * scale;
        this.width = textureWidth;
        this.height = textureHeight;

        const armWidth = slim ? 3 : 4;
        const parts = [this.head, this.body, this.leftArm, this.rightArm, this.leftLeg, this.rightLeg];
        for (const part of parts) {
            part.setTextureSize(textureWidth, textureHeight);
            part.setTextureScale(scale);
            part.cubes = [];
            part.overlayCubes = [];
        }

        // Legacy 64x32 layout.
        this.head
            .setTextureOffset(0, 0)
            .addBox(-4.0, -8.0, -4.0, 8, 8, 8);

        this.body
            .setTextureOffset(16 * scale, 16 * scale)
            .addBox(-4.0, 0.0, -2.0, 8, 12, 4);

        this.rightArm
            .setTextureOffset(40 * scale, 16 * scale)
            .addBox(1.0 - armWidth, -2.0, -2.0, armWidth, 12, 4);

        this.rightLeg
            .setTextureOffset(0, 16 * scale)
            .addBox(-2.0, 0.0, -2.0, 4, 12, 4);

        if (!modern) {
            // Left limbs mirror the right limb on a shared texture region.
            this.leftArm
                .setTextureOffset(40 * scale, 16 * scale)
                .addBox(-1.0, -2.0, -2.0, armWidth, 12, 4, 0, true);

            this.leftLeg
                .setTextureOffset(0, 16 * scale)
                .addBox(-2.0, 0.0, -2.0, 4, 12, 4, 0, true);

            return this;
        }

        // Modern 64x64 layout: left limbs have their own texture regions and
        // every part has a second, slightly larger overlay layer for skin
        // layers (hat, jacket, sleeves, pants).
        this.leftArm
            .setTextureOffset(32 * scale, 48 * scale)
            .addBox(-1.0, -2.0, -2.0, armWidth, 12, 4);

        this.leftLeg
            .setTextureOffset(16 * scale, 48 * scale)
            .addBox(-2.0, 0.0, -2.0, 4, 12, 4);

        this.head
            .setTextureOffset(32 * scale, 0)
            .addOverlayBox(-4.0, -8.0, -4.0, 8, 8, 8, HEAD_OVERLAY_INFLATE);

        this.body
            .setTextureOffset(16 * scale, 32 * scale)
            .addOverlayBox(-4.0, 0.0, -2.0, 8, 12, 4, LAYER_INFLATE);

        this.rightArm
            .setTextureOffset(40 * scale, 32 * scale)
            .addOverlayBox(1.0 - armWidth, -2.0, -2.0, armWidth, 12, 4, LAYER_INFLATE);

        this.leftArm
            .setTextureOffset(48 * scale, 48 * scale)
            .addOverlayBox(-1.0, -2.0, -2.0, armWidth, 12, 4, LAYER_INFLATE);

        this.rightLeg
            .setTextureOffset(0, 32 * scale)
            .addOverlayBox(-2.0, 0.0, -2.0, 4, 12, 4, LAYER_INFLATE);

        this.leftLeg
            .setTextureOffset(0, 48 * scale)
            .addOverlayBox(-2.0, 0.0, -2.0, 4, 12, 4, LAYER_INFLATE);

        return this;
    }

    setSlim(slim) {
        return this.setSkinLayout(this.modern === true, slim, this.skinScale);
    }

    rebuild(tessellator, group) {
        super.rebuild(tessellator, group);

        this.head.rebuild(tessellator, group);
        this.body.rebuild(tessellator, group);
        this.leftArm.rebuild(tessellator, group);
        this.rightArm.rebuild(tessellator, group);
        this.leftLeg.rebuild(tessellator, group);
        this.rightLeg.rebuild(tessellator, group);
    }

    render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);

        this.head.render();
        this.body.render();
        this.rightArm.render();
        this.leftArm.render();
        this.rightLeg.render();
        this.leftLeg.render();

        super.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
    }

    setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.head.rotateAngleY = MathHelper.toRadians(yaw);
        this.head.rotateAngleX = MathHelper.toRadians(pitch);

        this.rightArm.rotateAngleX = Math.cos(limbSwing * 0.6662 + Math.PI) * 2.0 * limbSwingStrength * 0.5;
        this.leftArm.rotateAngleX = Math.cos(limbSwing * 0.6662) * 2.0 * limbSwingStrength * 0.5;
        this.rightArm.rotateAngleZ = 0.0;
        this.leftArm.rotateAngleZ = 0.0;
        this.rightLeg.rotateAngleX = Math.cos(limbSwing * 0.6662) * 1.4 * limbSwingStrength;
        this.leftLeg.rotateAngleX = Math.cos(limbSwing * 0.6662 + Math.PI) * 1.4 * limbSwingStrength;
        this.rightLeg.rotateAngleY = 0.0;
        this.leftLeg.rotateAngleY = 0.0;

        this.rightArm.rotateAngleY = 0.0;
        this.rightArm.rotateAngleZ = 0.0;
        this.leftArm.rotateAngleY = 0.0;

        if (this.hasItemInHand) {
            this.rightArm.rotateAngleX = this.rightArm.rotateAngleX * 0.5 - (Math.PI / 10);
        }

        if (this.isBlocking) {
            this.rightArm.rotateAngleX = -1.35;
            this.rightArm.rotateAngleY = 0.55;
            this.rightArm.rotateAngleZ = -0.35;
            this.leftArm.rotateAngleX = -0.95;
            this.leftArm.rotateAngleY = -0.35;
            this.leftArm.rotateAngleZ = 0.25;
        }

        if (this.swingProgress > -9990.0) {
            let swingProgress = this.swingProgress;

            this.body.rotateAngleY = Math.sin(Math.sqrt(swingProgress) * Math.PI * 2.0) * 0.2;

            this.rightArm.rotationPointZ = Math.sin(this.body.rotateAngleY) * 5.0;
            this.rightArm.rotationPointX = -Math.cos(this.body.rotateAngleY) * 5.0;
            this.leftArm.rotationPointZ = -Math.sin(this.body.rotateAngleY) * 5.0;
            this.leftArm.rotationPointX = Math.cos(this.body.rotateAngleY) * 5.0;

            this.rightArm.rotateAngleY += this.body.rotateAngleY;
            this.leftArm.rotateAngleY += this.body.rotateAngleY;
            this.leftArm.rotateAngleX += this.body.rotateAngleY;

            swingProgress = 1.0 - swingProgress;
            swingProgress = swingProgress * swingProgress;
            swingProgress = swingProgress * swingProgress;
            swingProgress = 1.0 - swingProgress;

            let value1 = Math.sin(swingProgress * Math.PI);
            let value2 = Math.sin(swingProgress * Math.PI) * -(this.head.rotateAngleX - 0.7) * 0.75;

            this.rightArm.rotateAngleX = (this.rightArm.rotateAngleX - (value1 * 1.2 + value2));
            this.rightArm.rotateAngleY += this.body.rotateAngleY * 2.0;
            this.rightArm.rotateAngleZ += Math.sin(swingProgress * Math.PI) * -0.4;
        }

        if (this.isSneaking) {
            this.body.rotateAngleX = 0.5;
            this.rightArm.rotateAngleX += 0.4;
            this.leftArm.rotateAngleX += 0.4;
            this.rightLeg.rotationPointZ = 4.0;
            this.leftLeg.rotationPointZ = 4.0;
            this.rightLeg.rotationPointY = 9.0;
            this.leftLeg.rotationPointY = 9.0;
            this.head.rotationPointY = 1.0;

            stack.translateY(-0.2);
        } else {
            this.body.rotateAngleX = 0.0;
            this.rightLeg.rotationPointZ = 0.1;
            this.leftLeg.rotationPointZ = 0.1;
            this.rightLeg.rotationPointY = 12.0;
            this.leftLeg.rotationPointY = 12.0;
            this.head.rotationPointY = 0.0;
        }

        if (this.isSitting) {
            this.rightLeg.rotateAngleX = -Math.PI / 2;
            this.leftLeg.rotateAngleX = -Math.PI / 2;
            this.rightLeg.rotateAngleY = 0.15;
            this.leftLeg.rotateAngleY = -0.15;
            this.rightLeg.rotateAngleZ = 0.0;
            this.leftLeg.rotateAngleZ = 0.0;

            this.rightArm.rotateAngleX = -0.35;
            this.leftArm.rotateAngleX = -0.35;
            this.body.rotateAngleX = 0.1;

            stack.translateY(-ModelPlayer.SEATED_LIFT);
        }

        if (this.isSleeping) {
            this.rightLeg.rotateAngleX = 0.0;
            this.leftLeg.rotateAngleX = 0.0;
            this.rightLeg.rotateAngleY = 0.0;
            this.leftLeg.rotateAngleY = 0.0;
            this.rightArm.rotateAngleX = 0.0;
            this.leftArm.rotateAngleX = 0.0;
            this.rightArm.rotateAngleZ = 0.0;
            this.leftArm.rotateAngleZ = 0.0;
            this.body.rotateAngleX = 0.0;
            stack.rotateX(-Math.PI / 2);
        }

        this.rightArm.rotateAngleZ += Math.cos(timeAlive * 0.09) * 0.05 + 0.05;
        this.leftArm.rotateAngleZ -= Math.cos(timeAlive * 0.09) * 0.05 + 0.05;
        this.rightArm.rotateAngleX += Math.sin(timeAlive * 0.067) * 0.05;
        this.leftArm.rotateAngleX -= Math.sin(timeAlive * 0.067) * 0.05;

        if (this.armPose === 'zombie') {
            this.rightArm.rotateAngleX = -1.45 + Math.sin(timeAlive * 0.09) * 0.05;
            this.leftArm.rotateAngleX = -1.45 - Math.sin(timeAlive * 0.09) * 0.05;
            this.rightArm.rotateAngleY = 0.0;
            this.leftArm.rotateAngleY = 0.0;
            this.rightArm.rotateAngleZ = 0.0;
            this.leftArm.rotateAngleZ = 0.0;
        } else if (this.armPose === 'skeleton') {
            this.rightArm.rotateAngleX = -1.25 + Math.sin(timeAlive * 0.09) * 0.05;
            this.leftArm.rotateAngleX = -1.25 - Math.sin(timeAlive * 0.09) * 0.05;
            this.rightArm.rotateAngleY = 0.0;
            this.leftArm.rotateAngleY = 0.0;
            this.rightArm.rotateAngleZ = -0.12;
            this.leftArm.rotateAngleZ = 0.12;
        }
    }

}
