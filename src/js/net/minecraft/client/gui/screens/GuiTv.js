import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import GuiTextField from "../widgets/GuiTextField.js";
import BlockTv from "../../world/block/type/BlockTv.js";

export default class GuiTv extends GuiScreen {

    constructor(player, blockPosition) {
        super();
        this.player = player;
        this.blockPosition = blockPosition;
        this.message = "";
    }

    init() {
        super.init();
        this.buttonList = [];

        const world = this.player ? this.player.world : null;
        const { x, y, z } = this.blockPosition;
        const state = BlockTv.getState(world, x, y, z);
        const current = state.text || "";
        const currentId = state.id || "";
        const currentSpeaker = state.speaker || "";

        const fieldWidth = Math.min(320, Math.max(120, this.width - 40));
        const fieldX = this.width / 2 - fieldWidth / 2;

        this.urlField = new GuiTextField(fieldX, this.height / 2 - 52, fieldWidth, 18);
        this.urlField.minecraft = this.minecraft;
        this.urlField.maxLength = 4000;
        this.urlField.setText(current);
        this.urlField.isFocused = true;
        this.buttonList.push(this.urlField);

        this.idField = new GuiTextField(fieldX, this.height / 2 - 18, fieldWidth, 18);
        this.idField.minecraft = this.minecraft;
        this.idField.maxLength = 64;
        this.idField.setText(currentId);
        this.buttonList.push(this.idField);

        this.speakerField = new GuiTextField(fieldX, this.height / 2 + 16, fieldWidth, 18);
        this.speakerField.minecraft = this.minecraft;
        this.speakerField.maxLength = 64;
        this.speakerField.setText(currentSpeaker);
        this.buttonList.push(this.speakerField);

        const buttonX = this.width / 2 - 100;
        const buttonY = this.height / 2 + 48;
        this.buttonList.push(new GuiButton(this.minecraft, "Save", buttonX, buttonY, 200, 20, () => {
            this.saveTv();
        }));
        this.buttonList.push(new GuiButton(this.minecraft, "Turn off", buttonX, buttonY + 24, 200, 20, () => {
            this.clearUrl();
        }));
        this.buttonList.push(new GuiButton(this.minecraft, "Done", buttonX, buttonY + 48, 200, 20, () => {
            this.minecraft.displayScreen(null);
        }));
    }

    saveTv() {
        const url = this.urlField.getText().trim();
        if (url && !/^https?:\/\//i.test(url)) {
            this.message = "Enter a full URL starting with http:// or https://";
            return;
        }

        const id = this.idField.getText().trim().slice(0, 64);
        const speaker = this.speakerField.getText().trim().slice(0, 64);
        const { x, y, z } = this.blockPosition;
        BlockTv.setData(this.player.world, x, y, z, url, id, speaker);
        this.minecraft.displayScreen(null);
    }

    clearUrl() {
        const id = this.idField.getText().trim().slice(0, 64);
        const speaker = this.speakerField.getText().trim().slice(0, 64);
        const { x, y, z } = this.blockPosition;
        BlockTv.setData(this.player.world, x, y, z, "", id, speaker);
        this.minecraft.displayScreen(null);
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        const centerX = this.width / 2;
        const fieldX = this.width / 2 - Math.min(320, Math.max(120, this.width - 40)) / 2;

        this.drawCenteredString(stack, "TV", centerX, this.height / 2 - 112);
        this.drawCenteredString(stack, "Stream URL (m3u8), device ID and speaker ID", centerX, this.height / 2 - 98);
        this.drawString(stack, "URL", fieldX, this.height / 2 - 64);
        this.drawString(stack, "ID", fieldX, this.height / 2 - 30);
        this.drawString(stack, "Speaker ID (data wire, optional)", fieldX, this.height / 2 + 4);

        if (this.message) {
            this.drawCenteredString(stack, this.message, centerX, this.height / 2 + 130);
        }

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }

    keyTyped(key, character) {
        super.keyTyped(key, character);

        if (key === "Enter") {
            this.saveTv();
            return true;
        }

        if (key === "Escape") {
            this.minecraft.displayScreen(null);
            return true;
        }

        return false;
    }
}
