import ModelRenderer from "../renderer/ModelRenderer.js";
import ModelBase from "../ModelBase.js";

export default class ModelCow extends ModelBase {

    constructor() {
        super();

        let width = 64;
        let height = 32;

        this.head = new ModelRenderer("head", width, height)
            .setTextureOffset(0, 0)
            .setRotationPoint(0.0, 4.0, -8.0)
            .addBox(-4.0, -4.0, -6.0, 8, 8, 6);

        this.horns = new ModelRenderer("horns", width, height)
            .setTextureOffset(22, 0)
            .setRotationPoint(0.0, 4.0, -8.0)
            .addBox(-5.0, -5.0, -4.0, 1, 3, 1)
            .addBox(4.0, -5.0, -4.0, 1, 3, 1);

        this.body = new ModelRenderer("body", width, height)
            .setTextureOffset(18, 4)
            .setRotationPoint(0.0, 5.0, 2.0)
            .addBox(-6.0, -10.0, -7.0, 12, 18, 10);

        this.udder = new ModelRenderer("udder", width, height)
            .setTextureOffset(52, 0)
            .setRotationPoint(0.0, 5.0, 2.0)
            .addBox(-2.0, 2.0, -8.0, 4, 6, 1);

        this.leg1 = new ModelRenderer("leg1", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(-4.0, 12.0, 7.0)
            .addBox(-2.0, 0.0, -2.0, 4, 12, 4);

        this.leg2 = new ModelRenderer("leg2", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(4.0, 12.0, 7.0)
            .addBox(-2.0, 0.0, -2.0, 4, 12, 4);

        this.leg3 = new ModelRenderer("leg3", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(-4.0, 12.0, -6.0)
            .addBox(-2.0, 0.0, -2.0, 4, 12, 4);

        this.leg4 = new ModelRenderer("leg4", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(4.0, 12.0, -6.0)
            .addBox(-2.0, 0.0, -2.0, 4, 12, 4);
    }

    rebuild(tessellator, group) {
        super.rebuild(tessellator, group);

        this.head.rebuild(tessellator, group);
        this.horns.rebuild(tessellator, group);
        this.body.rebuild(tessellator, group);
        this.udder.rebuild(tessellator, group);
        this.leg1.rebuild(tessellator, group);
        this.leg2.rebuild(tessellator, group);
        this.leg3.rebuild(tessellator, group);
        this.leg4.rebuild(tessellator, group);
    }

    render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);

        this.head.render();
        this.horns.render();
        this.body.render();
        this.udder.render();
        this.leg1.render();
        this.leg2.render();
        this.leg3.render();
        this.leg4.render();

        super.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
    }

    setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.head.rotateAngleY = yaw / 57.295776;
        this.head.rotateAngleX = pitch / 57.295776;

        this.horns.rotateAngleY = this.head.rotateAngleY;
        this.horns.rotateAngleX = this.head.rotateAngleX;

        this.body.rotateAngleX = Math.PI / 2;
        this.udder.rotateAngleX = Math.PI / 2;

        this.leg1.rotateAngleX = Math.cos(limbSwing * 0.6662) * 1.4 * limbSwingStrength;
        this.leg2.rotateAngleX = Math.cos(limbSwing * 0.6662 + Math.PI) * 1.4 * limbSwingStrength;
        this.leg3.rotateAngleX = Math.cos(limbSwing * 0.6662 + Math.PI) * 1.4 * limbSwingStrength;
        this.leg4.rotateAngleX = Math.cos(limbSwing * 0.6662) * 1.4 * limbSwingStrength;
    }
}
