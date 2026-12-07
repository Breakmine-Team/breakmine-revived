import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import GuiTextField from "../widgets/GuiTextField.js";
import ClientUpdateSignTextPacket from "../../network/packet/play/client/ClientUpdateSignTextPacket.js";
import BlockPosition from "../../../util/BlockPosition.js";

const MAX_LINES = 3;

export default class GuiStickyNote extends GuiScreen {

    constructor(player, blockPosition) {
        super();
        this.player = player;
        this.blockPosition = blockPosition;
        this.noteText = "";
    }

    init() {
        super.init();

        this.buttonList = [];
        const key = `${this.blockPosition.x},${this.blockPosition.y},${this.blockPosition.z}`;
        const entry = this.player.world?.blockInventories?.get(key);
        this.noteText = entry && typeof entry.text === "string" ? entry.text : "";

        const lines = this.noteText.split("\n", MAX_LINES);
        while (lines.length < MAX_LINES) {
            lines.push("");
        }

        const noteWidth = 120;
        const fieldWidth = noteWidth - 16;
        const startY = this.height / 2 - 16;

        this.textFields = [];
        for (let i = 0; i < MAX_LINES; i++) {
            const textField = new GuiTextField(
                this.width / 2 - fieldWidth / 2,
                startY + i * 14,
                fieldWidth,
                12
            );
            textField.minecraft = this.minecraft;
            textField.maxWidth = fieldWidth;
            textField.setText(lines[i]);
            textField.cursorPosition = textField.text.length;
            textField.isFocused = (i === 0);
            textField.renderBackground = false;
            textField.centered = true;
            textField.noShadow = true;
            this.buttonList.push(textField);
            this.textFields.push(textField);
        }

        this.buttonSave = new GuiButton(this.minecraft, "Done", this.width / 2 - 50, this.height / 2 + 40, 100, 20, () => {
            this.saveNote();
        });
        this.buttonList.push(this.buttonSave);
    }

    saveNote() {
        this.noteText = this.textFields.map(tf => tf.getText()).join("\n").trim();

        const world = this.player.world;
        if (world) {
            if (!world.blockInventories) {
                world.blockInventories = new Map();
            }

            world.blockInventories.set(`${this.blockPosition.x},${this.blockPosition.y},${this.blockPosition.z}`, {
                text: this.noteText
            });

            this.minecraft.worldRenderer?.signTextRenderer?.updateBlockLabel(
                world,
                this.blockPosition.x,
                this.blockPosition.y,
                this.blockPosition.z
            );

            // An empty note shows the blank sheet and a written one shows the
            // doodled sheet, so the section has to be meshed again.
            if (typeof world.onBlockChanged === "function") {
                world.onBlockChanged(this.blockPosition.x, this.blockPosition.y, this.blockPosition.z);
            }

            if (!this.minecraft.isSingleplayer()) {
                const networkManager = this.minecraft.playerController?.getNetworkHandler?.()?.getNetworkManager?.();
                if (networkManager) {
                    const blockPos = new BlockPosition(
                        this.blockPosition.x,
                        this.blockPosition.y,
                        this.blockPosition.z
                    );
                    networkManager.sendPacket(new ClientUpdateSignTextPacket(blockPos, this.noteText));
                }
            } else {
                this.minecraft.saveWorld();
            }
        }

        this.minecraft.displayScreen(null);
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        const noteWidth = 136;
        const noteHeight = 58;
        const noteX = this.width / 2 - noteWidth / 2;
        const noteY = this.height / 2 - 28;

        this.drawRect(stack, noteX, noteY, noteX + noteWidth, noteY + noteHeight, '#ffe14d');
        this.drawRect(stack, noteX, noteY, noteX + noteWidth, noteY + 3, '#f4bf2a');

        this.drawCenteredString(stack, "Sticky Note", this.width / 2, noteY - 14);

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }

    keyTyped(key, character) {
        super.keyTyped(key, character);

        if (key === "Tab" || key === "Enter") {
            const currentField = this.textFields.find(tf => tf.isFocused);
            if (currentField) {
                const currentIndex = this.textFields.indexOf(currentField);
                if (key === "Enter" && currentIndex === this.textFields.length - 1) {
                    this.saveNote();
                    return true;
                }
                currentField.isFocused = false;
                const nextIndex = (currentIndex + 1) % this.textFields.length;
                this.textFields[nextIndex].isFocused = true;
                this.textFields[nextIndex].cursorPosition = this.textFields[nextIndex].text.length;
            }
            return true;
        }

        if (key === "Escape") {
            this.minecraft.displayScreen(null);
            return true;
        }

        return false;
    }
}
