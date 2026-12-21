import ModelRenderer from "../renderer/ModelRenderer.js";
import ModelBase from "../ModelBase.js";

// Vanilla ModelChicken: a small upright body, a six-unit head that carries the
// bill and chin on their own texture patch, and two wings that flap around
// their Z axis. The vanilla layout already treats model y = 24 as the ground
// (the legs run from 19 down to 24), which is the same convention this
// renderer uses, so the numbers carry over unchanged.
export default class ModelChicken extends ModelBase {

    constructor() {
        super();

        let width = 64;
        let height = 32;

        // Head, bill and chin share one pivot, so turning the head turns the
        // whole beak with it.
        this.head = new ModelRenderer("head", width, height)
            .setTextureOffset(0, 0)
            .setRotationPoint(0.0, 15.0, -4.0)
            .addBox(-2.0, -6.0, -2.0, 4, 6, 3);

        this.bill = new ModelRenderer("bill", width, height)
            .setTextureOffset(14, 0)
            .setRotationPoint(0.0, 15.0, -4.0)
            .addBox(-2.0, -4.0, -4.0, 4, 2, 2);

        this.chin = new ModelRenderer("chin", width, height)
            .setTextureOffset(14, 4)
            .setRotationPoint(0.0, 15.0, -4.0)
            .addBox(-1.0, -2.0, -3.0, 2, 2, 2);

        this.body = new ModelRenderer("body", width, height)
            .setTextureOffset(0, 9)
            .setRotationPoint(0.0, 16.0, 0.0)
            .addBox(-3.0, -4.0, -3.0, 6, 8, 6);

        this.rightLeg = new ModelRenderer("rightLeg", width, height)
            .setTextureOffset(26, 0)
            .setRotationPoint(-2.0, 19.0, 1.0)
            .addBox(-1.0, 0.0, -3.0, 3, 5, 3);

        this.leftLeg = new ModelRenderer("leftLeg", width, height)
            .setTextureOffset(26, 0)
            .setRotationPoint(1.0, 19.0, 1.0)
            .addBox(-1.0, 0.0, -3.0, 3, 5, 3);

        // The wings hinge along their top edge where it meets the body, so the
        // panel stays glued to the flank and swings outwards instead of sweeping
        // through the body.
        this.rightWing = new ModelRenderer("rightWing", width, height)
            .setTextureOffset(24, 13)
            .setRotationPoint(-3.0, 13.0, 0.0)
            .addBox(-1.0, 0.0, -3.0, 1, 4, 6);

        this.leftWing = new ModelRenderer("leftWing", width, height)
            .setTextureOffset(24, 13)
            .setRotationPoint(3.0, 13.0, 0.0)
            .addBox(0.0, 0.0, -3.0, 1, 4, 6);
    }

    rebuild(tessellator, group) {
        super.rebuild(tessellator, group);

        this.head.rebuild(tessellator, group);
        this.bill.rebuild(tessellator, group);
        this.chin.rebuild(tessellator, group);
        this.body.rebuild(tessellator, group);
        this.rightLeg.rebuild(tessellator, group);
        this.leftLeg.rebuild(tessellator, group);
        this.rightWing.rebuild(tessellator, group);
        this.leftWing.rebuild(tessellator, group);
    }

    render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);

        this.head.render();
        this.bill.render();
        this.chin.render();
        this.body.render();
        this.rightLeg.render();
        this.leftLeg.render();
        this.rightWing.render();
        this.leftWing.render();

        super.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
    }

    setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.head.rotateAngleX = pitch / 57.295776;
        this.head.rotateAngleY = yaw / 57.295776;

        this.bill.rotateAngleX = this.head.rotateAngleX;
        this.bill.rotateAngleY = this.head.rotateAngleY;

        this.chin.rotateAngleX = this.head.rotateAngleX;
        this.chin.rotateAngleY = this.head.rotateAngleY;

        // The body is modelled upright; laying it over makes the barrel.
        this.body.rotateAngleX = Math.PI / 2;

        this.rightLeg.rotateAngleX = Math.cos(limbSwing * 0.6662) * 1.4 * limbSwingStrength;
        this.leftLeg.rotateAngleX = Math.cos(limbSwing * 0.6662 + Math.PI) * 1.4 * limbSwingStrength;

        // Chickens flap, they do not spin: the wings beat outwards away from the
        // body and come back to the folded position. Taking the absolute value
        // keeps the beat on one side only, so a wing never rotates into the
        // body it is attached to.
        let flap = Math.abs(Math.sin(timeAlive * 0.6)) * 0.6;
        this.rightWing.rotateAngleZ = flap;
        this.leftWing.rotateAngleZ = -flap;
    }
}
