import Block from "../Block.js";
import BlockShaftPart from "./BlockShaftPart.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ShaftRenderer from "../../../render/ShaftRenderer.js";

const BLADE_TEXTURE = 'iron_block';
const HUB_TEXTURE = 'stone';

const PIVOT = Object.freeze({x: 0.5, y: 0.5, z: 0.5});

const BLADE_ANGLES = [0, 120, 240];
const BLADE_BOX = {u: [7, 9], v: [8, 15], w: [6.75, 9.25]};
const HUB_BOX = {u: [5, 11], v: [5, 11], w: [6, 10]};

export default class BlockPropeller extends BlockShaftPart {

    static BLADE_TEXTURE = BLADE_TEXTURE;
    static HUB_TEXTURE = HUB_TEXTURE;

    static RADIUS = 0.45;

    static THRUST_PER_RPM = 0.0025;
    static MAX_DRIVE_SPEED = 0.45;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);

        this.description = "Propeller";
        this.shiftDescription = "Driven by a Motor it pushes the hull through the water; on its own it spins with the boat's motion";
        this.sound = Block.sounds.stone;

        this.inventoryTab = EnumCreativeInventoryTab.MACHINES;

        this.isPropeller = true;

        this.alwaysAnimated = true;

        this.noFaceCull = true;
    }

    getAmbientOcclusion() {
        return false;
    }

    canCastAmbientOcclusion() {
        return false;
    }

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

    static getSleeveParts(axis) {
        return [
            ['texture', HUB_TEXTURE, {
                texture: HUB_TEXTURE,
                bbox: ShaftRenderer.toBox(HUB_BOX, axis)
            }]
        ];
    }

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
