import ModelRenderer from "../renderer/ModelRenderer.js";
import MathHelper from "../../../../util/MathHelper.js";
import ModelBase from "../ModelBase.js";

export default class MuttMuttModel extends ModelBase {

    constructor() {
        super();

        let width = 32;
        let height = 32;

        // Head Definition
        this.head = new ModelRenderer("head", width, height)
            .setTextureOffset(0, 0)
            .setRotationPoint(0.0, 24.0, 0.0)
            .addBox(-4.0, -13.0, -4.0, 8, 8, 8);

        // Legs Group (Container)
        this.legs = new ModelRenderer("legs", width, height)
            .setRotationPoint(0.0, 16.2, 0.0);

        // Right Leg
        this.rightLeg = new ModelRenderer("right_leg", width, height)
            .setTextureOffset(8, 16)
            .setRotationPoint(0.0, 0.0, 0.0)
            .addBox(-1.0, 0.0, -1.0, 2, 8, 2);
        this.rightLeg.rotateAngleZ = 0.4189;

        // Left Leg
        this.leftLeg = new ModelRenderer("left_leg", width, height)
            .setTextureOffset(0, 16)
            .setRotationPoint(0.0, 0.0, 0.0)
            .addBox(-1.0, 0.0, -1.0, 2, 8, 2);
        this.leftLeg.rotateAngleZ = -0.4189;

        // FIX: Add legs to the parent group
        this.legs.addChild(this.rightLeg);
        this.legs.addChild(this.leftLeg);
    }

    rebuild(tessellator, group) {
        super.rebuild(tessellator, group);
        this.head.rebuild(tessellator, group);
        // Only rebuild the parent; children are handled automatically
        this.legs.rebuild(tessellator, group);
    }

    render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        this.setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);

        this.head.render();
        // Only render the parent group
        this.legs.render();

        super.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
    }

    setRotationAngles(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        // Head look movement
        this.head.rotateAngleY = MathHelper.toRadians(yaw);
        this.head.rotateAngleX = MathHelper.toRadians(pitch);

        // Walking animation
        let swing = Math.cos(limbSwing * 0.6662) * 1.4 * limbSwingStrength;
        
        this.rightLeg.rotateAngleX = swing;
        this.leftLeg.rotateAngleX = -swing;

        // Maintain the outward slant defined in constructor
        this.rightLeg.rotateAngleZ = 0.4189;
        this.leftLeg.rotateAngleZ = -0.4189;
    }
}