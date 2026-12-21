import ModelRenderer from "../renderer/ModelRenderer.js";
import ModelBase from "../ModelBase.js";

export default class ModelPig extends ModelBase {

    constructor() {
        super();

        let width = 64;
        let height = 32;

        this.head = new ModelRenderer("head", width, height)
            .setTextureOffset(0, 0)
            .setRotationPoint(0.0, 12.0, -6.0)
            .addBox(-4.0, -4.0, -8.0, 8, 8, 8);

        // The snout is a second box on the head, with its own patch of the
        // texture (vanilla ModelPig adds it at texOffs(16, 16)).
        this.snout = new ModelRenderer("snout", width, height)
            .setTextureOffset(16, 16)
            .setRotationPoint(0.0, 12.0, -6.0)
            .addBox(-2.0, 0.0, -9.0, 4, 3, 1);

        this.body = new ModelRenderer("body", width, height)
            .setTextureOffset(28, 8)
            .setRotationPoint(0.0, 11.0, 2.0)
            .addBox(-5.0, -10.0, -7.0, 10, 16, 8);

        this.leg1 = new ModelRenderer("leg1", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(-3.0, 18.0, 7.0)
            .addBox(-2.0, 0.0, -2.0, 4, 6, 4);

        this.leg2 = new ModelRenderer("leg2", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(3.0, 18.0, 7.0)
            .addBox(-2.0, 0.0, -2.0, 4, 6, 4);

        this.leg3 = new ModelRenderer("leg3", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(-3.0, 18.0, -5.0)
            .addBox(-2.0, 0.0, -2.0, 4, 6, 4);

        this.leg4 = new ModelRenderer("leg4", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(3.0, 18.0, -5.0)
            .addBox(-2.0, 0.0, -2.0, 4, 6, 4);
    }

    rebuild(tessellator, group) {
        super.rebuild(tessellator, group);

        this.head.rebuild(tessellator, group);
        this.snout.rebuild(tessellator, group);
        this.body.rebuild(tessellator, group);
        this.leg1.rebuild(tessellator, group);
        this.leg2.rebuild(tessellator, group);
        this.leg3.rebuild(tessellator, group);
        this.leg4.rebuild(tessellator, group);
    }

    render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);

        this.head.render();
        this.snout.render();
        this.body.render();
        this.leg1.render();
        this.leg2.render();
        this.leg3.render();
        this.leg4.render();

        super.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
    }

    setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.head.rotateAngleY = yaw / 57.295776;
        this.head.rotateAngleX = pitch / 57.295776;

        this.snout.rotateAngleY = this.head.rotateAngleY;
        this.snout.rotateAngleX = this.head.rotateAngleX;

        // The body box is modelled upright; laying it over makes the barrel.
        this.body.rotateAngleX = Math.PI / 2;

        this.leg1.rotateAngleX = Math.cos(limbSwing * 0.6662) * 1.4 * limbSwingStrength;
        this.leg2.rotateAngleX = Math.cos(limbSwing * 0.6662 + Math.PI) * 1.4 * limbSwingStrength;
        this.leg3.rotateAngleX = Math.cos(limbSwing * 0.6662 + Math.PI) * 1.4 * limbSwingStrength;
        this.leg4.rotateAngleX = Math.cos(limbSwing * 0.6662) * 1.4 * limbSwingStrength;
    }
}
