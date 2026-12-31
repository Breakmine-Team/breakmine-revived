import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import GuiCreditsScene from "./GuiCreditsScene.js";

export default class GuiCreditsScroll extends GuiScreen {

    constructor() {
        super();
        this.pauseGame = true;
        this.startTime = 0;
    }

    init() {
        super.init();
        this.startTime = performance.now();
        this.buttonList.push(new GuiButton(this.minecraft, "Exit", 2, 2, 40, 20, () => {
            this.minecraft.displayScreen(null);
        }));
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawRect(stack, 0, 0, this.width, this.height, 'black', 1.0);

        const lines = GuiCreditsScene.LINES;
        const lineHeight = 19;
        const totalHeight = this.height + 80 + lines.length * lineHeight;
        const elapsed = (performance.now() - this.startTime) / 1000;
        const scroll = (elapsed * 30) % totalHeight;
        const startY = this.height - scroll;
        const textX = Math.floor(this.width * 0.62) + 30;

        stack.save();
        const gradient = stack.createLinearGradient(Math.floor(this.width * 0.5), 0, this.width, 0);
        gradient.addColorStop(0, "rgba(0, 0, 0, 0)");
        gradient.addColorStop(0.1, "rgba(0, 0, 0, 0.5)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0.75)");
        stack.fillStyle = gradient;
        stack.fillRect(Math.floor(this.width * 0.5), 0, this.width, this.height);
        stack.restore();

        stack.save();
        stack.beginPath();
        stack.rect(Math.floor(this.width * 0.5), 0, this.width, this.height);
        stack.clip();

        for (let i = 0; i < lines.length; i++) {
            const y = startY + i * lineHeight;
            if (y < -lineHeight || y > this.height + lineHeight) continue;
            const line = lines[i];
            const isTitle = i === 0;
            this.drawString(stack, line.name, textX, y, isTitle ? 0xFFFFAA00 : 0xFFFFFFFF, true, false);
            if (line.role) {
                this.drawRightString(stack, line.role, this.width - 3, y, 0xFFAAAAAA);
            }
        }

        stack.restore();

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }

    keyTyped(key, character) {
        if (key === "Escape") {
            this.minecraft.displayScreen(null);
            return true;
        }
        return super.keyTyped(key, character);
    }
}
