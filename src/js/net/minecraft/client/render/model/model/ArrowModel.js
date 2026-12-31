import ModelRenderer from "../renderer/ModelRenderer.js";
import MathHelper from "../../../../util/MathHelper.js";
import ModelBase from "../ModelBase.js";

export default class ArrowModel extends ModelBase {

    constructor() {
        super();

        this.shaft = new ModelRenderer("shaft", 32, 32)
            .setTextureOffset(0, 0)
            .setRotationPoint(0, 22, 0)
            .addBox(-1, -1, -8, 2, 2, 16);
    }

    rebuild(tessellator, group) {
        super.rebuild(tessellator, group);
        this.shaft.rebuild(tessellator, group);
    }

    render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.shaft.rotateAngleX = MathHelper.toRadians(pitch);
        this.shaft.render();
        super.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
    }
}
