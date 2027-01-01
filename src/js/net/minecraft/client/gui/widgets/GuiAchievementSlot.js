import GuiButton from "./GuiButton.js";
import Block from "../../world/block/Block.js";
import EnumBlockFace from "../../../util/EnumBlockFace.js";
import AchievementManager from "../../achievements/AchievementManager.js";

export default class GuiAchievementSlot extends GuiButton {

    static ICON_SIZE = 30;

    constructor(def, x, y, width, height, callback, minecraft) {
        super(minecraft, def.name, x, y, width, height, callback);

        this.def = def;
        this.iconId = def.icon;

        this.drawButton = () => {};
        this.renderE = true;
    }

    render(stack, mouseX, mouseY, partialTicks) {
        if (!this.renderE) return;

        const unlocked = AchievementManager.isUnlocked(this.def.id);
        const slotX = this.x;
        const slotY = this.y;
        const slotW = this.width;
        const slotH = this.height;

        this.drawRect(stack, slotX, slotY, slotX + slotW, slotY + slotH, "rgba(0, 0, 0, 0.25)");

        const iconSize = GuiAchievementSlot.ICON_SIZE;
        const textX = slotX + iconSize + 8;
        const textWidth = Math.max(20, slotX + slotW - 68 - textX);

        this.drawIcon(stack, slotX + 3, slotY + Math.floor((slotH - iconSize) / 2), iconSize, unlocked);

        const nameColor = unlocked ? 0xFFFFFF : 0x888888;
        this.drawString(stack, this.trimToWidth(stack, this.def.name, textWidth), textX, slotY + 4, nameColor, true, false);

        const descColor = unlocked ? 0xCCCCCC : 0x666666;
        this.drawString(stack, this.trimToWidth(stack, this.def.description, textWidth), textX, slotY + 18, descColor, true, false);

        const status = unlocked ? "Unlocked" : "Locked";
        const statusColor = unlocked ? 0x55FF55 : 0x777777;
        const statusX = slotX + slotW - 6 - this.getStringWidth(stack, status);
        this.drawString(stack, status, statusX, slotY + 12, statusColor, true, false);
    }

    drawIcon(stack, x, y, size, unlocked) {
        const block = Block.getById(this.iconId);
        const atlas = this.minecraft?.worldRenderer?.textureAtlas;

        if (block && atlas && atlas.isLoaded() && atlas.canvas) {
            const textureName = block.getTextureForFace(EnumBlockFace.NORTH);
            const coords = atlas.getTextureCoords(textureName);

            stack.save();
            stack.imageSmoothingEnabled = false;
            stack.globalAlpha = unlocked ? 1 : 0.35;
            stack.drawImage(atlas.canvas, coords.x, coords.y, 16, 16, x, y, size, size);
            stack.restore();
            return;
        }

        this.drawRect(stack, x, y, x + size, y + size, "rgba(0, 0, 0, 0.45)");
        this.drawCenteredString(stack, "?", x + size / 2, y + size / 2 - 4, unlocked ? 0xFFFFFF : 0x777777, false);
    }

    trimToWidth(stack, text, maxWidth) {
        const value = String(text ?? "");
        if (this.getStringWidth(stack, value, true) <= maxWidth) return value;

        let result = value;
        while (result.length > 1 && this.getStringWidth(stack, result + '\u2026', true) > maxWidth) {
            result = result.slice(0, -1);
        }
        return result + '\u2026';
    }

    mouseClicked(mouseX, mouseY, mouseButton) {
        if (this.isMouseOver(mouseX, mouseY)) {
            this.callback();
        }
    }
}
