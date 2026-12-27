import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import GuiTooltip from "../widgets/GuiTooltip.js";
import CctvManager from "../../CctvManager.js";

const PANEL_WIDTH = 195;
const PANEL_HEIGHT = 136;
const GRID_COLUMNS = 6;
const GRID_ROWS = 3;
const SLOT_SIZE = 20;
const SLOT_GAP = 2;
const GRID_WIDTH = GRID_COLUMNS * SLOT_SIZE + (GRID_COLUMNS - 1) * SLOT_GAP;
const GRID_HEIGHT = GRID_ROWS * SLOT_SIZE + (GRID_ROWS - 1) * SLOT_GAP;
const GRID_LEFT_OFFSET = Math.floor((PANEL_WIDTH - GRID_WIDTH) / 2);
const GRID_TOP_OFFSET = 24;
const FOOTER_TOP_OFFSET = 111;

class ShadowlessButton extends GuiButton {

    render(stack, mouseX, mouseY, partialTicks) {
        const mouseOver = this.isMouseOver(mouseX, mouseY) || this.focused;
        this.drawButton(stack, this.enabled, mouseOver, this.x, this.y, this.width, this.height);

        const label = (this.enabled ? (mouseOver ? "\u00a7e" : "") : "\u00a77") + this.string;
        const textWidth = this.getStringWidth(stack, label);
        this.minecraft.fontRenderer.drawString(
            stack,
            label,
            this.x + this.width / 2 - textWidth / 2,
            this.y + this.height / 2 - 4,
            0xFFFFFFFF,
            false,
            false
        );

        if (this.tooltipString && this.minecraft && mouseOver) {
            if (!this.tooltip) {
                this.tooltip = new GuiTooltip(this.minecraft, this.tooltipString, this.x, this.y, this.width, this.height);
            }
            this.tooltip.render(stack, mouseX, mouseY, partialTicks);
        }
    }
}

class CameraButton extends ShadowlessButton {

    constructor(minecraft, label, x, y, onClick, onRightClick) {
        super(minecraft, label, x, y, SLOT_SIZE, SLOT_SIZE, onClick);
        this.onRightClick = onRightClick;
    }

    mouseClicked(mouseX, mouseY, mouseButton) {
        if (mouseButton === 1) {
            if (this.enabled && typeof this.onRightClick === "function") {
                if (this.minecraft && this.minecraft.soundManager) {
                    this.minecraft.soundManager.playGuiClick();
                }
                this.onRightClick();
            }
            return;
        }
        super.mouseClicked(mouseX, mouseY, mouseButton);
    }
}

export default class GuiCctvViewer extends GuiScreen {

    constructor(minecraft) {
        super();
        this.minecraft = minecraft;
        this.message = "";
        this.texture = null;
    }

    getCctv() {
        return this.minecraft?.cctvManager || null;
    }

    getCameras() {
        const cctv = this.getCctv();
        return cctv ? cctv.getCameras() : [];
    }

    init() {
        super.init();
        this.texture = this.getTexture("gui/container/cctv.png");
        this.rebuild();
    }

    geometry() {
        const panelX = Math.floor((this.width - PANEL_WIDTH) / 2);
        const panelY = Math.floor((this.height - PANEL_HEIGHT) / 2);
        return {
            panelX,
            panelY,
            gridX: panelX + GRID_LEFT_OFFSET,
            gridY: panelY + GRID_TOP_OFFSET
        };
    }

    rebuild() {
        this.buttonList = [];

        if (!this.minecraft) return;

        const cctv = this.getCctv();
        if (!cctv) return;

        const centerX = this.width / 2;
        const cameras = this.getCameras();
        const { panelX, panelY, gridX, gridY } = this.geometry();
        const viewing = cctv.isViewing() ? cctv.getCamera() : null;
        const slotCount = Math.min(CctvManager.MAX_CAMERAS, GRID_COLUMNS * GRID_ROWS);

        for (let i = 0; i < slotCount; i++) {
            const column = i % GRID_COLUMNS;
            const row = Math.floor(i / GRID_COLUMNS);
            const x = gridX + column * (SLOT_SIZE + SLOT_GAP);
            const y = gridY + row * (SLOT_SIZE + SLOT_GAP);
            const camera = cameras[i];

            if (!camera) {
                const empty = new CameraButton(this.minecraft, "", x, y, () => {}, null);
                empty.enabled = false;
                this.buttonList.push(empty);
                continue;
            }

            const isActive = !!viewing
                && viewing.x === camera.x && viewing.y === camera.y && viewing.z === camera.z;
            const label = isActive ? "\u00a7a" + (i + 1) : String(i + 1);

            const button = new CameraButton(
                this.minecraft,
                label,
                x,
                y,
                () => {
                    if (isActive) {
                        cctv.stopViewing();
                        this.message = "";
                    } else if (!cctv.viewCamera(i)) {
                        this.message = "Camera doesn't exist!";
                    } else {
                        this.message = "";
                    }
                    this.rebuild();
                },
                () => {
                    if (cctv.removeCamera(i)) {
                        this.message = `Unpaired camera ${i + 1}.`;
                    }
                    this.rebuild();
                }
            );
            button.setTooltip(
                `Camera ${i + 1} (${camera.x}, ${camera.y}, ${camera.z})\n`
                + "LMB: view, RMB: unpair"
            );
            this.buttonList.push(button);
        }

        if (cameras.length === 0) {
            this.message = "No cameras :(";
        } else if (this.message === "No cameras :(") {
            this.message = "";
        }

        const stop = new ShadowlessButton(
            this.minecraft,
            "Stop",
            panelX + 24,
            panelY + FOOTER_TOP_OFFSET,
            70,
            20,
            () => {
                cctv.stopViewing();
                this.message = "";
                this.rebuild();
            }
        );
        stop.enabled = cctv.isViewing();
        this.buttonList.push(stop);

        this.buttonList.push(new ShadowlessButton(
            this.minecraft,
            "Done",
            panelX + 101,
            panelY + FOOTER_TOP_OFFSET,
            70,
            20,
            () => {
                this.minecraft.displayScreen(null);
            }
        ));

        this.selectFirstEnabledButton();
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        const centerX = this.width / 2;
        const { panelX, panelY } = this.geometry();

        if (this.texture) {
            this.drawSprite(
                stack,
                this.texture,
                0,
                0,
                PANEL_WIDTH,
                PANEL_HEIGHT,
                panelX,
                panelY,
                PANEL_WIDTH,
                PANEL_HEIGHT
            );
        }

        this.drawCenteredNoShadow(stack, "CCTV Viewer", centerX, panelY + 6, 0xff404040);

        const cctv = this.getCctv();
        const cameras = this.getCameras();
        let status = `${cameras.length} / ${CctvManager.MAX_CAMERAS} cameras paired`;
        if (cctv && cctv.isViewing()) {
            const camera = cctv.getCamera();
            status = `Viewing ${camera.x}, ${camera.y}, ${camera.z}`;
        }
        this.drawCenteredNoShadow(stack, this.message || status, centerX, panelY + 15, 0xff404040);

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }

    drawCenteredNoShadow(stack, string, centerX, y, color) {
        const width = this.getStringWidth(stack, string);
        this.drawString(stack, string, centerX - width / 2, y, color, false);
    }
}
