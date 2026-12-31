import GuiButton from "./GuiButton.js";
import GuiTooltip from "./GuiTooltip.js";

const SLICE = 3;
const TEXTURE_WIDTH = 200;
const TEXTURE_HEIGHT = 20;

export default class GuiMcpeButton extends GuiButton {

    constructor(minecraft, string, x, y, width, height, callback) {
        super(minecraft, string, x, y, width, height, callback);

        this.mcpeTextures = null;
        this.textColor = 0x3f3f3f;
        this.textHoverColor = 0x1e1e1e;
        this.textDisabledColor = 0x8b8b8b;
    }

    setMcpeTextures(normal, hover, disabled) {
        this.mcpeTextures = { normal, hover, disabled: disabled || normal };
        return this;
    }

    drawButton(stack, enabled, mouseOver, x, y, width, height) {
        const textures = this.mcpeTextures || {
            normal: this.getTexture("gui/mcpe/button_normal.png"),
            hover: this.getTexture("gui/mcpe/button_hover.png"),
            disabled: this.getTexture("gui/mcpe/button_disabled.png")
        };

        const texture = !enabled ? textures.disabled : (mouseOver ? textures.hover : textures.normal);
        if (!texture) {
            super.drawButton(stack, enabled, mouseOver, x, y, width, height);
            return;
        }

        const slice = Math.min(SLICE, Math.floor(width / 2));
        const middleWidth = width - slice * 2;

        this.drawSprite(stack, texture, 0, 0, SLICE, TEXTURE_HEIGHT, x, y, slice, height);
        this.drawSprite(stack, texture, SLICE, 0, TEXTURE_WIDTH - SLICE * 2, TEXTURE_HEIGHT, x + slice, y, middleWidth, height);
        this.drawSprite(stack, texture, TEXTURE_WIDTH - SLICE, 0, SLICE, TEXTURE_HEIGHT, x + width - slice, y, slice, height);
    }

    render(stack, mouseX, mouseY, partialTicks) {
        const mouseOver = this.isMouseOver(mouseX, mouseY) || this.focused;
        this.drawButton(stack, this.enabled, mouseOver, this.x, this.y, this.width, this.height);

        const color = !this.enabled
            ? this.textDisabledColor
            : (mouseOver ? this.textHoverColor : this.textColor);
        const textWidth = this.getStringWidth(stack, this.string);
        this.drawString(stack, this.string, this.x + this.width / 2 - textWidth / 2, this.y + this.height / 2 - 4, color, false);

        if (this.tooltipString && this.minecraft && mouseOver) {
            if (!this.tooltip) {
                this.tooltip = new GuiTooltip(this.minecraft, this.tooltipString, this.x, this.y, this.width, this.height);
            }
            this.tooltip.render(stack, mouseX, mouseY, partialTicks);
        }
    }

}
