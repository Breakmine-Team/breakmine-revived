import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";

export default class GuiCreditsScene extends GuiScreen {

    static LINES = [
        { name: "CREDITS", role: "" },
        { name: "Breakmine", role: "Game" },
        { name: "SpinningCubes", role: "Lead Developer & Designer" },
        { name: "Blaise", role: "Developer" },
        { name: "Paradoxism", role: "Developer" },
        { name: "Marw-Programmer", role: "Developer" },
        { name: "ItzzJustMateo", role: "Server Operator" },
        { name: "ZxCuh", role: "Music Composition" },
        { name: "Ulysses", role: "Early Tester & Designer" },
        { name: "Sara", role: "Early Tester & Designer" },
        { name: "Chloe", role: "Early Tester" },
        { name: "Finley", role: "Early Tester" },
        { name: "Cardoor", role: "Early Tester" },
        { name: "Micah", role: "Early Tester" },
        { name: "Hoofry", role: "Early Tester" },
        { name: "Flowery", role: "Early Tester & Designer" },
        { name: "Appl1cation", role: "Early Tester" },
        { name: "Aliah L.", role: "Tester & Designer" },
        { name: "Faith", role: "Tester & Designer" },
        { name: "Mason S.", role: "Tester" },
        { name: "Archer", role: "Texture Artist & K. K. Slider" },
        { name: "Soup", role: "Texture Artist & Early Tester" },
        { name: "ewanhowell5195", role: "Texture Artist" },
        { name: "Laby Studio", role: "js-minecraft base" },
        { name: "Vite", role: "Build System" },
        { name: "Three JS", role: "Library" },
        { name: "Long JS", role: "Library" },
        { name: "AES JS", role: "Library" },
        { name: "BigIntModArith", role: "Library" },
        { name: "ASN1Parser", role: "Library" },
        { name: "MCChatFormat", role: "Library" },
        { name: "Pako", role: "Library" },
        { name: "JSZip", role: "Library" },
        { name: "", role: "" },
        { name: "Thank you for playing!", role: "- Breakmine Team" }
    ];

    constructor() {
        super();
        this.pauseGame = false;
    }

    init() {
        super.init();

        this.buttonList.push(new GuiButton(this.minecraft, "Exit", 2, 2, 40, 20, () => {
            this.minecraft.exitCreditsScene();
        }));
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        const scene = this.minecraft.creditsScene;
        const width = this.width;
        const height = this.height;

        const panelLeft = Math.floor(width * 0.62);

        stack.save();
        const gradient = stack.createLinearGradient(panelLeft, 0, width, 0);
        gradient.addColorStop(0, "rgba(0, 0, 0, 0)");
        gradient.addColorStop(0.1, "rgba(0, 0, 0, 0.5)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0.75)");
        stack.fillStyle = gradient;
        stack.fillRect(panelLeft, 0, width - panelLeft, height);
        stack.restore();

        const lines = GuiCreditsScene.LINES;
        const lineHeight = 19;
        const totalHeight = height + 40 + lines.length * lineHeight;
        const ticks = scene ? scene.ticks : 0;
        const scroll = (ticks * 0.5) % totalHeight;
        const startY = height - scroll;
        const textX = panelLeft + 30;

        stack.save();
        stack.beginPath();
        stack.rect(panelLeft, 0, width - panelLeft, height);
        stack.clip();

        for (let i = 0; i < lines.length; i++) {
            const y = startY + i * lineHeight;
            if (y < -lineHeight || y > height + lineHeight) continue;

            const line = lines[i];
            const isTitle = i === 0;
            this.drawString(stack, line.name, textX, y, isTitle ? 0xFFFFAA00 : 0xFFFFFFFF, true, false);

            if (line.role) {
                this.drawRightString(stack, line.role, width - 3, y, 0xFFAAAAAA);
            }
        }

        stack.restore();

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }

    keyTyped(key, character) {
        if (key === "Escape") {
            this.minecraft.exitCreditsScene();
            return true;
        }
        return super.keyTyped(key, character);
    }
}
