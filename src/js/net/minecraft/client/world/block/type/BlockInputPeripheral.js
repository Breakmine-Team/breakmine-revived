import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiInputPeripheral from "../../../gui/screens/GuiInputPeripheral.js";
import { readBlockState, saveBlockState } from "../../SignalNetwork.js";
import { captureInput, releaseInputCapture } from "../../InputPeripheral.js";

const MAX_ID_LENGTH = 64;

export default class BlockInputPeripheral extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Keyboard + Mouse Peripheral (EXPERIMENTAL)";
        this.hardness = 0.6;
        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.NOTLISTED;
        this.isKeyboardMouse = true;
        this.isSignalDevice = true;
    }

    static getId(world, x, y, z) {
        return readBlockState(world, x, y, z).id.trim().slice(0, MAX_ID_LENGTH);
    }

    static setId(world, x, y, z, id) {
        if (!world) return;
        const value = typeof id === "string" ? id.trim().slice(0, MAX_ID_LENGTH) : "";
        saveBlockState(world, x, y, z, { id: value });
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
        releaseInputCapture({ x, y, z });
    }

    getTextureForFace() {
        return 'keyboard_mouse';
    }

    onSignal(world, x, y, z, message) {
        if (!message || typeof message.type !== "string") return;
        if (message.type === "input:capture") {
            const id = BlockInputPeripheral.getId(world, x, y, z) || `input@${x},${y},${z}`;
            const pointerLock = !(message.data && message.data.pointerLock === false);
            captureInput({
                world,
                x,
                y,
                z,
                id,
                target: message.from || "*",
                pointerLock
            });
        } else if (message.type === "input:release") {
            releaseInputCapture({ x, y, z });
        }
    }

    // Shift+right-click starts capture without a program message. Events go to all computers on the wire.
    onSneakUse(world, x, y, z) {
        const id = BlockInputPeripheral.getId(world, x, y, z) || `input@${x},${y},${z}`;
        return captureInput({
            world,
            x,
            y,
            z,
            id,
            target: "*",
            pointerLock: true,
            manual: true
        });
    }

    onMouseButton(world, x, y, z, button) {
        if (button !== 2) {
            return false;
        }
        const minecraft = world ? world.minecraft : null;
        if (minecraft && minecraft.player && typeof minecraft.displayScreen === "function") {
            minecraft.displayScreen(new GuiInputPeripheral(minecraft.player, { x, y, z }));
            return true;
        }
        return false;
    }
}
