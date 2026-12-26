import BoundingBox from "../../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import Block from "../Block.js";

const PLATE_HEIGHT = 0.1875;

export default class BlockCircuitBoard extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Circuit Board";
        this.shiftDescription = "Data wires connect to it";
        this.hardness = 0.3;
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
        this.noFaceCull = true;

        this.isCircuitBoard = true;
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

    getTextureForFace(face, data, x, y, z, world) {
        return 'circuit_board';
    }

    canConnect(world, x, y, z, targetFace) {
        const block = Block.getById(world.getBlockAt(x, y, z));
        return !!(block && block.isDataWire);
    }

    _markNeighborWiresChanged(world, x, y, z) {
        world.onBlockChanged(x + 1, y, z);
        world.onBlockChanged(x - 1, y, z);
        world.onBlockChanged(x, y, z + 1);
        world.onBlockChanged(x, y, z - 1);
    }

    onBlockAdded(world, x, y, z) {
        this._markNeighborWiresChanged(world, x, y, z);
    }

    onBlockRemoved(world, x, y, z) {
        this._markNeighborWiresChanged(world, x, y, z);
    }
}
