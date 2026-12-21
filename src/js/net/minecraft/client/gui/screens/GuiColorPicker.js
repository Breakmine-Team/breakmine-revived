import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import GuiTooltip from "../widgets/GuiTooltip.js";
import PaintPalette from "../../world/block/PaintPalette.js";

const COLUMNS = 5;
const SWATCH_SIZE = 30;
const SWATCH_GAP = 6;

// Swatch grid for the paint brush. Clicking a swatch sets the color the brush
// paints with; hovering one names it. Every swatch is a plain rectangle rather
// than a button so the chosen color can be outlined exactly.
export default class GuiColorPicker extends GuiScreen {

    constructor(brush) {
        super();

        this.brush = brush;
        this.previousScreen = null;
    }

    init() {
        super.init();

        const rows = Math.ceil(PaintPalette.size / COLUMNS);
        this.gridWidth = COLUMNS * SWATCH_SIZE + (COLUMNS - 1) * SWATCH_GAP;
        this.gridHeight = rows * SWATCH_SIZE + (rows - 1) * SWATCH_GAP;

        this.gridX = Math.floor((this.width - this.gridWidth) / 2);
        // Slightly above center, so the title fits above the grid and the
        // selected label and Done button fit below it.
        this.gridY = Math.max(40, Math.floor((this.height - this.gridHeight) / 2) - 12);

        const buttonY = Math.min(this.gridY + this.gridHeight + 30, this.height - 28);
        this.buttonList = [
            new GuiButton(
                this.minecraft,
                "Done",
                this.width / 2 - 60,
                buttonY,
                120,
                20,
                () => this.minecraft.displayScreen(null)
            )
        ];
    }

    getSelectedIndex() {
        return PaintPalette.normalize(this.brush ? this.brush.colorIndex : 0);
    }

    setSelectedIndex(index) {
        if (this.brush && typeof this.brush.setColor === "function") {
            this.brush.setColor(index);
        }
    }

    getSwatchRect(index) {
        const column = index % COLUMNS;
        const row = Math.floor(index / COLUMNS);

        return {
            x: this.gridX + column * (SWATCH_SIZE + SWATCH_GAP),
            y: this.gridY + row * (SWATCH_SIZE + SWATCH_GAP)
        };
    }

    getSwatchAt(mouseX, mouseY) {
        for (let index = 0; index < PaintPalette.size; index++) {
            const rect = this.getSwatchRect(index);
            if (mouseX >= rect.x && mouseX < rect.x + SWATCH_SIZE
                && mouseY >= rect.y && mouseY < rect.y + SWATCH_SIZE) {
                return index;
            }
        }

        return -1;
    }

    // A frame of exactly `thickness` pixels around the outside of a swatch. It
    // is built from filled rects because a stroke is centered on its path,
    // which left the right and bottom edges a pixel inside the box.
    drawSwatchOutline(stack, rect, thickness, color, alpha = 1) {
        const left = rect.x - thickness;
        const top = rect.y - thickness;
        const right = rect.x + SWATCH_SIZE + thickness;
        const bottom = rect.y + SWATCH_SIZE + thickness;

        this.drawRect(stack, left, top, right, top + thickness, color, alpha);
        this.drawRect(stack, left, bottom - thickness, right, bottom, color, alpha);
        this.drawRect(stack, left, top + thickness, left + thickness, bottom - thickness, color, alpha);
        this.drawRect(stack, right - thickness, top + thickness, right, bottom - thickness, color, alpha);
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        this.drawCenteredString(stack, "Paint Color", this.width / 2, this.gridY - 22);

        const selectedIndex = this.getSelectedIndex();

        for (let index = 0; index < PaintPalette.size; index++) {
            const rect = this.getSwatchRect(index);
            const rgb = PaintPalette.getColor(index);
            const css = `#${rgb.toString(16).padStart(6, '0')}`;

            this.drawRect(stack, rect.x, rect.y, rect.x + SWATCH_SIZE, rect.y + SWATCH_SIZE, css);

            if (index === selectedIndex) {
                this.drawSwatchOutline(stack, rect, 2, '#ffffff');
            }

            if (mouseX >= rect.x && mouseX < rect.x + SWATCH_SIZE
                && mouseY >= rect.y && mouseY < rect.y + SWATCH_SIZE) {
                this.drawSwatchOutline(stack, rect, 1, '#ffffff', 0.7);

                const name = PaintPalette.getName(index);
                const text = PaintPalette.isUndyed(index) ? `${name}\n§7Strips paint` : name;
                new GuiTooltip(this.minecraft, text, rect.x, rect.y, SWATCH_SIZE, SWATCH_SIZE)
                    .render(stack, mouseX, mouseY, partialTicks);
            }
        }

        this.drawCenteredString(stack, `Selected: §f${PaintPalette.getName(selectedIndex)}`,
            this.width / 2,
            this.gridY + this.gridHeight + 10);

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }

    mouseClicked(mouseX, mouseY, mouseButton) {
        if (mouseButton === 0) {
            const index = this.getSwatchAt(mouseX, mouseY);
            if (index !== -1) {
                this.setSelectedIndex(index);
                return;
            }
        }

        super.mouseClicked(mouseX, mouseY, mouseButton);
    }

    // The wheel steps through the grid, matching the shortcut the brush has
    // while it is held.
    onScroll(mouseX, mouseY, amount) {
        if (!amount) {
            return;
        }

        this.setSelectedIndex(PaintPalette.next(this.getSelectedIndex(), amount));
    }

    mouseScrolled(mouseX, mouseY, amount) {
        this.onScroll(mouseX, mouseY, amount);
    }
}
