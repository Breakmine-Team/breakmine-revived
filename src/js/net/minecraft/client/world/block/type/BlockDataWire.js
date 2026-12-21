import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockBluestoneDust from "./BlockBluestoneDust.js";
import { BlockRegistry } from "../BlockRegistry.js";

// A grey wire that carries no signal yet. It reuses the dust shape and the
// sixteen connection masks, but stays outside the bluestone network: nothing
// conducts into it, it never powers anything, and it only links up with other
// data wires.
export default class BlockDataWire extends BlockBluestoneDust {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Data Wire";
        this.shiftDescription = "Carries no signal yet";
        this.hardness = 0.4;
        this.texturePrefix = 'dataWire';

        // Inert: not a bluestone wire, so no existing circuit sees it.
        this.isBluestoneDust = false;
        this.isDataWire = true;

        // Placed with its item, like the dust it is modelled on.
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

    // Another data wire, a circuit board the run plugs into, or a converter's
    // data port, so the shape follows the wire itself rather than any circuit
    // around it.
    canConnect(world, x, y, z, targetFace) {
        const block = Block.getById(world.getBlockAt(x, y, z));
        if (!block) return false;
        if (block.isDataWire || block.isCircuitBoard) return true;

        if (typeof block.dataWireConnectingFaces === 'function') {
            const faces = block.dataWireConnectingFaces(world, x, y, z);
            if (Array.isArray(faces)) {
                return faces.includes(targetFace);
            }
        }

        return false;
    }

    // The grey of the texture is the wire's actual colour; no power tint.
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

    // Nothing to compute, so it never keeps a tick of its own.
    onBlockTick() {
    }
}
