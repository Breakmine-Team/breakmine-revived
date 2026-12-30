import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockBluestoneDust from "./BlockBluestoneDust.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class BlockDataWire extends BlockBluestoneDust {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Data Wire";
        this.shiftDescription = "Addressable bus for messages between devices";
        this.hardness = 0.4;
        this.texturePrefix = 'dataWire';

        this.isBluestoneDust = false;
        this.isDataWire = true;

        this.inventoryTab = EnumCreativeInventoryTab.NOTLISTED;
    }

    getDrop(world, x, y, z) {
        return [BlockRegistry.ITEM_DATA_WIRE_PLACER.getId(), 1];
    }

    getMiddleClick() {
        return BlockRegistry.ITEM_DATA_WIRE_PLACER;
    }

    hasBlockEntity() {
        return false;
    }

    getPower() {
        return 0;
    }

    calculatePower() {
        return 0;
    }

    canConnect(world, x, y, z, targetFace) {
        const block = Block.getById(world.getBlockAt(x, y, z));
        if (!block) return false;
        if (block.isDataWire || block.isCircuitBoard || block.isSignalDevice) return true;

        if (typeof block.dataWireConnectingFaces === 'function') {
            const faces = block.dataWireConnectingFaces(world, x, y, z);
            if (Array.isArray(faces)) {
                return faces.includes(targetFace);
            }
        }

        return false;
    }

    getColor() {
        return 0xffffff;
    }

    _markNeighborsChanged(world, x, y, z) {
        world.onBlockChanged(x + 1, y, z);
        world.onBlockChanged(x - 1, y, z);
        world.onBlockChanged(x, y, z + 1);
        world.onBlockChanged(x, y, z - 1);
    }

    onBlockAdded(world, x, y, z) {
        this._markNeighborsChanged(world, x, y, z);
    }

    onBlockRemoved(world, x, y, z) {
        this._markNeighborsChanged(world, x, y, z);
    }

    onNeighborBlockChange(world, x, y, z) {
        this._markNeighborsChanged(world, x, y, z);
    }

    onBlockTick() {
    }
}
