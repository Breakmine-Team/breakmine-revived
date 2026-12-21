import ModelRenderer from "../renderer/ModelRenderer.js";
import ModelBase from "../ModelBase.js";

// The minecart sheet is the vanilla 64x32 one, and this model is laid out for
// it: the cart's floor is the plate painted at (0, 10), and all four walls are
// the same sixteen by eight box taken from the (0, 0) region, turned to face
// outwards. Everything else on the sheet (the rust-coloured square at the right,
// which was the dirt layer of the old storage cart) belongs to nothing here.
const TEXTURE_WIDTH = 64;
const TEXTURE_HEIGHT = 32;

// Measurements are in texture pixels, as in the vanilla model: a cart is twenty
// long and sixteen wide, its walls eight tall and two thick, and the floor plate
// lies four pixels below the origin.
const CART_LENGTH = 20;
const CART_WIDTH = 16;
const WALL_HEIGHT = 8;
const WALL_THICKNESS = 2;
const FLOOR_Y = 4;

export default class ModelMinecart extends ModelBase {

    constructor() {
        super();

        // Laid flat by the quarter turn about x. Of the plate's two big faces
        // the dark one ends up facing up, which is the cart's interior, and the
        // scratched metal ends up as the underside.
        this.floor = new ModelRenderer("floor", TEXTURE_WIDTH, TEXTURE_HEIGHT)
            .setTextureOffset(0, 10)
            .addBox(-CART_LENGTH / 2, -CART_WIDTH / 2, -1.0, CART_LENGTH, CART_WIDTH, WALL_THICKNESS)
            .setRotationPoint(0.0, FLOOR_Y, 0.0)
            .setRotationAngle(Math.PI / 2, 0.0, 0.0);

        // One wall per edge, each the same box turned outwards and standing on
        // the floor's rim: the box reaches from nine pixels above the origin
        // down to one above it, and its outer face is the perforated panel.
        this.northWall = this.createWall("northWall", 0.0, -7.0, Math.PI);
        this.southWall = this.createWall("southWall", 0.0, 7.0, 0.0);
        this.westWall = this.createWall("westWall", -9.0, 0.0, Math.PI * 1.5);
        this.eastWall = this.createWall("eastWall", 9.0, 0.0, Math.PI * 0.5);

        this.parts = [
            this.floor,
            this.northWall,
            this.southWall,
            this.westWall,
            this.eastWall
        ];
    }

    createWall(name, x, z, yaw) {
        return new ModelRenderer(name, TEXTURE_WIDTH, TEXTURE_HEIGHT)
            .setTextureOffset(0, 0)
            .addBox(-(CART_LENGTH - 4) / 2, -WALL_HEIGHT - 1, -1.0, CART_LENGTH - 4, WALL_HEIGHT, WALL_THICKNESS)
            .setRotationPoint(x, FLOOR_Y, z)
            .setRotationAngle(0.0, yaw, 0.0);
    }

    rebuild(tessellator, group) {
        super.rebuild(tessellator, group);

        for (const part of this.parts) {
            part.rebuild(tessellator, group);
        }
    }

    render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks) {
        for (const part of this.parts) {
            part.render();
        }

        super.render(stack, limbSwing, limbSwingStrength, timeAlive, yaw, pitch, partialTicks);
    }
}
