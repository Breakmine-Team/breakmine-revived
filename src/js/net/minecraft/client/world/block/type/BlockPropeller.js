import Block from "../Block.js";
import BlockShaftPart from "./BlockShaftPart.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ShaftRenderer from "../../../render/ShaftRenderer.js";

const BLADE_TEXTURE = 'iron_block';
const HUB_TEXTURE = 'stone';

const PIVOT = Object.freeze({x: 0.5, y: 0.5, z: 0.5});

// Three blades around the axle, turned a third of a turn apart. The blade box is
// laid out for an axle on Z and the shaft renderer maps it onto whichever axis
// the propeller was placed on, the same way every other shaft part is drawn.
const BLADE_ANGLES = [0, 120, 240];
const BLADE_BOX = {u: [7, 9], v: [8, 15], w: [6.75, 9.25]};
const HUB_BOX = {u: [5, 11], v: [5, 11], w: [6, 10]};

// A Propeller is a shaft mounted fan blade. Its cell joins the shaft network, so
// a Motor on the same axle turns the blades and drives the hull through the
// water; on its own the blades are turned by the water a moving boat pushes
// through them, and a freewheeling prop adds no thrust of its own.
export default class BlockPropeller extends BlockShaftPart {

    static BLADE_TEXTURE = BLADE_TEXTURE;
    static HUB_TEXTURE = HUB_TEXTURE;

    // Radius of the blade disc in blocks. A boat carrying the propeller through
    // the water turns it by the distance it covers over this radius, so a faster
    // hull spins it faster.
    static RADIUS = 0.45;

    // A driven propeller bites the water: each revolution per minute of its
    // shaft adds this much speed along the axle every tick. Water drag turns a
    // steady push into a top speed, so a fast motor settles around
    // MAX_DRIVE_SPEED instead of running away.
    static THRUST_PER_RPM = 0.0025;
    static MAX_DRIVE_SPEED = 0.45;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);

        this.description = "Propeller";
        this.shiftDescription = "Driven by a Motor it pushes the hull through the water; on its own it spins with the boat's motion";
        this.sound = Block.sounds.stone;

        this.inventoryTab = EnumCreativeInventoryTab.MACHINES;

        this.isPropeller = true;

        // The blades are their own spinning mesh, so the cell has to be built as
        // an animated block from the start or they would be baked in place.
        this.alwaysAnimated = true;

        // The blades and the axle are drawn by hand, and the shaft through the
        // hub should be seen from every side.
        this.noFaceCull = true;
    }

    getAmbientOcclusion() {
        return false;
    }

    canCastAmbientOcclusion() {
        return false;
    }

    // The prop is a solid cell of the hull; the blades alone are too thin to
    // stand on or bump into.
    usesMultipartShape() {
        return false;
    }

    static getBladeParts(axis) {
        return BLADE_ANGLES.map((angle) => {
            const data = {
                texture: BLADE_TEXTURE,
                bbox: ShaftRenderer.toBox(BLADE_BOX, axis)
            };

            if (angle !== 0) {
                data.rotation = ShaftRenderer.getRotationForAxis(axis, angle);
                data.pivot = PIVOT;
            }

            return ['texture', BLADE_TEXTURE, data];
        });
    }

    // The sleeve around the axle is the one part that does not turn: it is the
    // mount the spinning axle runs in, so it is baked into the static mesh.
    static getSleeveParts(axis) {
        return [
            ['texture', HUB_TEXTURE, {
                texture: HUB_TEXTURE,
                bbox: ShaftRenderer.toBox(HUB_BOX, axis)
            }]
        ];
    }

    // The axle and the blades are one piece, so the shaft spins with the prop
    // instead of standing still inside it.
    static getSpinnerParts(axis) {
        return [
            ...ShaftRenderer.getParts(ShaftRenderer.PART.SHAFT, axis, {
                texture: HUB_TEXTURE
            }),
            ...BlockPropeller.getBladeParts(axis)
        ];
    }

    getAxisForData(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : 0;
        return this.getAxis(data);
    }

    getMultipart(world, x, y, z) {
        const axis = this.getAxisForData(world, x, y, z);

        return [
            ...BlockPropeller.getSleeveParts(axis),
            ...BlockPropeller.getSpinnerParts(axis)
        ];
    }

    getStaticMultipart(world, x, y, z) {
        return BlockPropeller.getSleeveParts(this.getAxisForData(world, x, y, z));
    }

    getRotatingMultipart(world, x, y, z) {
        return BlockPropeller.getSpinnerParts(this.getAxisForData(world, x, y, z));
    }

    // In a contraption the body keeps the blade angle with the water it has
    // passed, so the renderer reads that instead of the shaft speed directly. A
    // propeller standing in the world has no body behind it and simply turns at
    // the speed of its own shaft.
    getRenderRotation(world, x, y, z, data, tick) {
        const axis = this.getAxis(data);
        const field = world && world.isFieldLocalWorld === true ? world.cellField : null;

        const angle = field === null || field === undefined || typeof field.wheelAngleAt !== "function"
            ? null
            : field.wheelAngleAt(x, y, z);

        if (angle !== null) {
            return ShaftRenderer.getRotationForAxis(axis, angle);
        }

        return ShaftRenderer.getRotation(
            axis,
            this.getShaftRpm(world, x, y, z, tick),
            this.getShaftDirection(world, x, y, z, tick),
            tick
        );
    }

    getTextureForFace(face) {
        return BLADE_TEXTURE;
    }

    getPreferredToolType() {
        return 'pickaxe';
    }
}
