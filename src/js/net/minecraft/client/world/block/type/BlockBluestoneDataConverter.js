import BoundingBox from "../../../../util/BoundingBox.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import Block from "../Block.js";

const MAX_POWER = 15;
const TICK_DELAY = 1;

// As tall as the bluestone diode: a board laid flat on the floor.
const PLATE_HEIGHT = 0.1875;

// A flat board with two ports. The one drawn at the bottom of the texture takes
// data in, the one on the left sends bluestone out. It is placed so the texture
// reads upright to the player who put it down, which puts the data port against
// them and the bluestone port on their left.
export default class BlockBluestoneDataConverter extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Bluestone-Data Converter";
        this.shiftDescription = "Data in, bluestone out";
        this.hardness = 0.3;
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
        this.noFaceCull = true;

        this.isBluestoneDataConverter = true;
    }

    getAmbientOcclusion() { return false; }

    canCastAmbientOcclusion() { return false; }

    getOpacity() { return 0; }

    isSolid() { return false; }

    getBoundingBox(world, x, y, z) {
        return new BoundingBox(0, 0, 0, 1, PLATE_HEIGHT, 1);
    }

    getCollisionBoundingBox(world, x, y, z) {
        return this.getBoundingBox(world, x, y, z);
    }

    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        const dirIndex = Math.floor((yaw * 4 / 360) + 0.5) & 3;
        return dirIndex << 1;
    }

    onBlockPlaced(world, x, y, z, face) {
        const player = world.minecraft?.player;

        if (player) {
            const dirIndex = Math.floor((player.rotationYaw * 4 / 360) + 0.5) & 3;
            const currentPower = world.getBlockDataAt(x, y, z) & 1;

            world.setBlockDataAt(x, y, z, (dirIndex << 1) | currentPower);
        }

        this.updateState(world, x, y, z);
    }

    // direction 0 is the way the player faced when placing, so the data port
    // (texture bottom) looks back at them and the bluestone port (texture left)
    // ends up on their left.
    _getPorts(data) {
        switch ((data >> 1) & 3) {
            case 1:
                return { data: [1, 0, 0], bluestone: [0, 0, 1], dataFace: EnumBlockFace.EAST, bluestoneFace: EnumBlockFace.SOUTH };
            case 2:
                return { data: [0, 0, 1], bluestone: [-1, 0, 0], dataFace: EnumBlockFace.SOUTH, bluestoneFace: EnumBlockFace.WEST };
            case 3:
                return { data: [-1, 0, 0], bluestone: [0, 0, -1], dataFace: EnumBlockFace.WEST, bluestoneFace: EnumBlockFace.NORTH };
            case 0:
            default:
                return { data: [0, 0, -1], bluestone: [1, 0, 0], dataFace: EnumBlockFace.NORTH, bluestoneFace: EnumBlockFace.EAST };
        }
    }

    // The board is turned so the drawing is upright for whoever placed it.
    getRotationForFace(face, data, x, y, z, world) {
        if (face === EnumBlockFace.TOP) {
            return (2 - ((data >> 1) & 3)) & 3;
        }
        return 0;
    }

    getTextureForFace(face, data, x, y, z, world) {
        if (face === EnumBlockFace.TOP) return 'converter';
        return 'cobblestone_frame';
    }

    // The data port is the only side a data wire should reach for.
    dataWireConnectingFaces(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : 0;
        return [this._getPorts(data).dataFace];
    }

    // Bluestone dust draws into the bluestone port and nothing else.
    bluestoneConnectingFaces(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : 0;
        return [this._getPorts(data).bluestoneFace];
    }

    // Data wires carry no signal yet, so a wire (or the board it runs through)
    // plugged into the data port counts as data arriving. When the wire gains a
    // value of its own, read that here instead.
    hasData(world, x, y, z) {
        const { data } = this._getPorts(world.getBlockDataAt(x, y, z));
        const block = Block.getById(world.getBlockAt(x + data[0], y + data[1], z + data[2]));
        return !!(block && (block.isDataWire || block.isCircuitBoard));
    }

    isPowered(world, x, y, z) {
        if (!world || typeof x !== 'number') return false;
        return (world.getBlockDataAt(x, y, z) & 1) === 1;
    }

    getPower(world, x, y, z, face) {
        if (!this.isPowered(world, x, y, z)) return 0;

        if (face !== undefined && face !== null) {
            const { bluestoneFace } = this._getPorts(world.getBlockDataAt(x, y, z));
            return face === bluestoneFace ? MAX_POWER : 0;
        }

        return MAX_POWER;
    }

    _scheduleOutputNeighbors(world, x, y, z) {
        const { bluestone } = this._getPorts(world.getBlockDataAt(x, y, z));

        const outX = x + bluestone[0];
        const outY = y + bluestone[1];
        const outZ = z + bluestone[2];

        world.scheduleBlockTick(outX, outY, outZ, TICK_DELAY);
        world.onBlockChanged(outX, outY, outZ);
        world.notifyNeighborBlockChange(outX, outY, outZ);

        const outBlock = Block.getById(world.getBlockAt(outX, outY, outZ));
        if (outBlock && (outBlock.isBluestoneDust || outBlock.isBluestoneRod)) {
            outBlock.onBlockTick(world, outX, outY, outZ);
        }
    }

    updateState(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) return;

        const shouldPower = this.hasData(world, x, y, z);
        const currentData = world.getBlockDataAt(x, y, z);
        const currentPowerState = (currentData & 1) === 1;

        if (shouldPower !== currentPowerState) {
            world.setBlockDataAt(x, y, z, (currentData & ~1) | (shouldPower ? 1 : 0));
            world.onBlockChanged(x, y, z);
            this._scheduleOutputNeighbors(world, x, y, z);
        }
    }

    // Data wires beside the board have to redraw their arms when its ports move.
    _markNeighborWiresChanged(world, x, y, z) {
        world.onBlockChanged(x + 1, y, z);
        world.onBlockChanged(x - 1, y, z);
        world.onBlockChanged(x, y, z + 1);
        world.onBlockChanged(x, y, z - 1);
    }

    onBlockAdded(world, x, y, z) {
        this._markNeighborWiresChanged(world, x, y, z);
        this.updateState(world, x, y, z);
        world.scheduleBlockTick(x, y, z, TICK_DELAY);
    }

    onBlockRemoved(world, x, y, z) {
        this._markNeighborWiresChanged(world, x, y, z);
    }

    onNeighborBlockChange(world, x, y, z) {
        this.updateState(world, x, y, z);
        world.scheduleBlockTick(x, y, z, TICK_DELAY);
    }

    onBlockTick(world, x, y, z) {
        this.updateState(world, x, y, z);
    }
}
