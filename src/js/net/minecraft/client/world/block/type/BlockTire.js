import Block from "../Block.js";
import BlockShaftPart from "./BlockShaftPart.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ShaftRenderer from "../../../render/ShaftRenderer.js";
import { TIRE_DROP_Y, getTireTexture } from "../../../render/model/TireModel.js";

export default class BlockTire extends BlockShaftPart {

    static RADIUS = 0.473;

    static WHEEL_DROP = TIRE_DROP_Y;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);

        this.description = "Tire";
        this.shiftDescription = "Assemble it into a machine: tires cushion landings and grip the ground";
        this.hardness = 0.8;
        this.sound = Block.sounds.cloth;

        this.rotationType = Block.ROTATION_HORIZONTAL;
        this.inventoryTab = EnumCreativeInventoryTab.MACHINES;

        this.mass = 0.8;

        this.isSuspension = true;

        this.isTire = true;

        this.alwaysAnimated = true;

        this.multipart = false;

        this.noFaceCull = true;
    }

    onRender(world, x, y, z, blockRenderer) {
        blockRenderer.renderTire(world, x, y, z);
        return true;
    }

    getRotatingTexture() {
        return getTireTexture();
    }

    getRotatingGroups(world, x, y, z) {
        return [
            {parts: null},
        ];
    }

    getGroupTexture(index) {
        return index === 0 ? getTireTexture() : null;
    }

    getGroupOffset(index) {
        return index === 0
            ? {x: 0.0, y: -BlockTire.WHEEL_DROP, z: 0.0}
            : {x: 0.0, y: 0.0, z: 0.0};
    }

    getAxis(data) {
        const facing = (Number(data) || 0) & 7;

        return facing === 4 || facing === 5
            ? ShaftRenderer.AXIS.X
            : ShaftRenderer.AXIS.Z;
    }

    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        const dirIndex = Math.floor((yaw * 4 / 360) + 0.5) & 3;

        return [2, 5, 3, 4][dirIndex];
    }

    onBlockTick(world, x, y, z) {
    }

    getRenderRotation(world, x, y, z, data, tick) {
        const field = world && world.isFieldLocalWorld === true ? world.cellField : null;
        const angle = field === null || field === undefined || typeof field.wheelAngleAt !== "function"
            ? 0.0
            : field.wheelAngleAt(x, y, z);

        return ShaftRenderer.getRotationForAxis(this.getAxis(data), angle);
    }

    getCollisionBoundingBox(world, x, y, z) {
        const facing = (world ? world.getBlockDataAt(x, y, z) : 0) & 7;

        return facing === 4 || facing === 5
            ? new BoundingBox(0.25, 0.0, 0.0, 0.75, 1.0, 1.0)
            : new BoundingBox(0.0, 0.0, 0.25, 1.0, 1.0, 0.75);
    }

    shouldRenderFace(world, x, y, z, face) {
        return true;
    }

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
