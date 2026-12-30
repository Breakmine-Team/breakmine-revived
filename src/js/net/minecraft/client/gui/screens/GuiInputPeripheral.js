import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import GuiTextField from "../widgets/GuiTextField.js";
import { readBlockState } from "../../world/SignalNetwork.js";
import BlockInputPeripheral from "../../world/block/type/BlockInputPeripheral.js";

export default class GuiInputPeripheral extends GuiScreen {

    constructor(player, blockPosition) {
        super();
        this.player = player;
        this.blockPosition = blockPosition;
    }

    init() {
        super.init();
        this.buttonList = [];

        const world = this.player ? this.player.world : null;
        const state = readBlockState(world, this.blockPosition.x, this.blockPosition.y, this.blockPosition.z);

        const fieldWidth = Math.min(280, Math.max(120, this.width - 40));
        this.idField = new GuiTextField(
            this.width / 2 - fieldWidth / 2,
            this.height / 2 - 12,
            fieldWidth,
            18
        );
        this.idField.minecraft = this.minecraft;
        this.idField.maxLength = 64;
        this.idField.setText(state.id);
        this.idField.isFocused = true;
        this.buttonList.push(this.idField);

        const buttonX = this.width / 2 - 100;
        const buttonY = this.height / 2 + 18;
        this.buttonList.push(new GuiButton(this.minecraft, "Save", buttonX, buttonY, 200, 20, () => {
            this.saveId();
        }));
        this.buttonList.push(new GuiButton(this.minecraft, "Done", buttonX, buttonY + 24, 200, 20, () => {
            this.minecraft.displayScreen(null);
        }));
    }

    saveId() {
        const world = this.player ? this.player.world : null;
        if (!world) return;
        const id = this.idField.getText().trim().slice(0, 64);
        BlockInputPeripheral.setId(world, this.blockPosition.x, this.blockPosition.y, this.blockPosition.z, id);
        this.minecraft.displayScreen(null);
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        const centerX = this.width / 2;
        this.drawCenteredString(stack, "Keyboard + Mouse Peripheral", centerX, this.height / 2 - 56);
        this.drawCenteredString(stack, "Peripheral ID for programs on data wires", centerX, this.height / 2 - 42);
        this.drawCenteredString(stack, "Send input:capture to this ID to take control.", centerX, this.height / 2 - 28);

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }

    keyTyped(key, character) {
        super.keyTyped(key, character);

        if (key === "Enter") {
            this.saveId();
            return true;
        }

        if (key === "Escape") {
            this.minecraft.displayScreen(null);
            return true;
        }

        return false;
    }
}
