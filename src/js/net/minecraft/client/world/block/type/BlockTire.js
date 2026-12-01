import Block from "../Block.js";
import BlockShaftPart from "./BlockShaftPart.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ShaftRenderer from "../../../render/ShaftRenderer.js";
import { TIRE_DROP_Y, getTireTexture } from "../../../render/model/TireModel.js";

// A Tire is a rubber wheel for physics contraptions. On its own it is just a
// block, but an Assembler glues it in like any other part and the contraption
// body treats its cells as suspension: a hard landing is cushioned and pushed
// back out instead of stopping the hull dead, and the tread grips the ground
// harder than an ordinary block does.
//
// A machine built on tires drives on land. A Boat Core in the hull turns the
// helm into a wheel drive, and every tire then turns about its axle at the
// speed its tread rolls along the ground.
//
// The wheel hangs on a shaft: the cell is part of the shaft network, so a Motor
// or another shaft mounted on the axle turns the wheel on its own and pulls the
// machine along, with no helm involved. The axle leaves the cell through both
// sides of the wheel, as half a shaft on either face, so the tire joins the line
// of shafts it is mounted in the way a motor does.
export default class BlockTire extends BlockShaftPart {

    // Radius of the fitted wheel in blocks. The wheel's roll is distance over
    // radius, so this is what turns the ground the machine covers into an
    // angle the tread has turned through.
    static RADIUS = 0.473;

    // How far the wheel hangs below the middle of its cell. The axle stays in
    // the middle, so the tire is mounted low on its shaft.
    static WHEEL_DROP = TIRE_DROP_Y;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);

        this.description = "Tire";
        this.shiftDescription = "Assemble it into a machine: tires cushion landings and grip the ground";
        this.hardness = 0.8;
        this.sound = Block.sounds.cloth;

        // The axle points the way the player faced when placing it, like a
        // furnace's front.
        this.rotationType = Block.ROTATION_HORIZONTAL;
        this.inventoryTab = EnumCreativeInventoryTab.MACHINES;

        // Rubber is light, so a set of tires does not make a hull bottom heavy.
        this.mass = 0.8;

        // Read by contraption physics: every cell made of this block is a
        // spring between the hull and the ground.
        this.isSuspension = true;

        // Tires are the drive the helm uses to move a machine on land.
        this.isTire = true;

        // A wheel is drawn as its own mesh so it can spin, which it has to take
        // the animated path for from the moment it is built, not only once it
        // has rolled somewhere.
        this.alwaysAnimated = true;

        // The tire is not cut from the block atlas like the other shaft parts:
        // its tread is a model of its own, drawn whole by renderTire.
        this.multipart = false;

        this.noFaceCull = true;
    }

    onRender(world, x, y, z, blockRenderer) {
        blockRenderer.renderTire(world, x, y, z);
        return true;
    }

    // The tire is drawn with its own texture instead of a slice of the block
    // atlas, so the mesh built for its spin has to bind that texture.
    getRotatingTexture() {
        return getTireTexture();
    }

    // Half a shaft on either side of the wheel, along the axle: the axle is cut
    // from the block atlas like every other shaft in the game, so it cannot
    // share a mesh with the wheel's own model. The wheel covers the middle of
    // the two halves, where they meet.
    /*getAxleParts(world, x, y, z) {
        const data = world === null || world === undefined ? 0 : world.getBlockDataAt(x, y, z);
        const axis = this.getAxis(data);
        const texture = this.getShaftTexture();

        return [
            ...ShaftRenderer.getParts(ShaftRenderer.PART.HALF_SHAFT, axis, {
                texture: texture,
                negative: true
            }),
            ...ShaftRenderer.getParts(ShaftRenderer.PART.HALF_SHAFT, axis, {
                texture: texture,
                negative: false
            })
        ];
    }*/

    // The wheel and its axle turn together but are drawn apart: one group is the
    // wheel's model, the other the shaft halves sticking out of its sides.
    getRotatingGroups(world, x, y, z) {
        return [
            {parts: null},
            //{parts: this.getAxleParts(world, x, y, z)}
        ];
    }

    // The wheel brings its own texture, the axle is cut from the atlas.
    getGroupTexture(index) {
        return index === 0 ? getTireTexture() : null;
    }

    // The wheel hangs below the middle of the cell while the axle stays in the
    // middle, so its group turns about its own hub: turned about the cell it
    // would swing around the shaft as it rolled. The shaft halves turn about the
    // cell, where their axle is.
    getGroupOffset(index) {
        return index === 0
            ? {x: 0.0, y: -BlockTire.WHEEL_DROP, z: 0.0}
            : {x: 0.0, y: 0.0, z: 0.0};
    }

    // The axle the wheel turns about, read by the shaft network and by the
    // spin. A tire facing east or west was placed across the machine with its
    // axle on X; one facing north or south has it on Z. The data is the facing
    // the tire was placed with and not a shaft's axis code, so it is read the
    // same way the model and the collision box read it.
    getAxis(data) {
        const facing = (Number(data) || 0) & 7;

        return facing === 4 || facing === 5
            ? ShaftRenderer.AXIS.X
            : ShaftRenderer.AXIS.Z;
    }

    // Placing a tire turns it the way the player faces: it is mounted across the
    // hull rather than along it. The shaft network asks for the axle axis
    // instead, which getAxis reads out of the same data.
    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        const dirIndex = Math.floor((yaw * 4 / 360) + 0.5) & 3;

        return [2, 5, 3, 4][dirIndex];
    }

    // Two motors fighting over one shaft assembly snap that assembly apart so it
    // cannot drive itself in circles. A wheel is a load and not a source, so it
    // stays bolted where it is and simply is not turned.
    onBlockTick(world, x, y, z) {
    }

    // How far this wheel has rolled, in degrees about its axle. A tire in a
    // contraption has a field behind it, and the body advances that field's
    // angle with the ground the machine covers; the wheel is drawn as its own
    // mesh so the angle can be applied every frame. One standing in the world
    // has no field and never rolls.
    getRenderRotation(world, x, y, z, data, tick) {
        const field = world && world.isFieldLocalWorld === true ? world.cellField : null;
        const angle = field === null || field === undefined || typeof field.wheelAngleAt !== "function"
            ? 0.0
            : field.wheelAngleAt(x, y, z);

        return ShaftRenderer.getRotationForAxis(this.getAxis(data), angle);
    }

    // A player or a mob can only be stopped by an axis aligned box, so the wheel
    // hands over the box its cylinder fits in: one block across and one tall,
    // but only half a block deep along the axle. The corners a wheel does not
    // have are then not solid either. A tire facing east or west has its axle
    // along X, any other along Z.
    getCollisionBoundingBox(world, x, y, z) {
        const facing = (world ? world.getBlockDataAt(x, y, z) : 0) & 7;

        return facing === 4 || facing === 5
            ? new BoundingBox(0.25, 0.0, 0.0, 0.75, 1.0, 1.0)
            : new BoundingBox(0.0, 0.0, 0.25, 1.0, 1.0, 0.75);
    }

    shouldRenderFace(world, x, y, z, face) {
        return true;
    }

    // A wheel only fills part of its cell, so it must not hide the faces of
    // the blocks beside it: a shaft, gear or clutch mounted against a tire
    // used to lose the side of its casing that touches the wheel.
    occludesNeighborFaces() {
        return false;
    }

    canCastAmbientOcclusion() {
        return false;
    }

    getOpacity() {
        return 0;
    }

    getTextureForFace(face) {
        return 'black_concrete';
    }
}
