import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import AchievementManager from "../../achievements/AchievementManager.js";

export default class GuiAchievements extends GuiScreen {

    constructor(previousScreen = null) {
        super();
        this.pauseGame = true;
        this.previousScreen = previousScreen;
    }

    init() {
        super.init();
        this.buttonList.push(new GuiButton(this.minecraft, "Done", this.width / 2 - 100, this.height - 40, 200, 20, () => {
            this.minecraft.displayScreen(this.previousScreen);
        }));
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        const definitions = AchievementManager.definitions;
        const unlockedCount = definitions.filter(def => AchievementManager.isUnlocked(def.id)).length;

        this.drawCenteredString(stack, "Achievements", this.width / 2, 20, 0xFFFFFFFF, false);
        this.drawCenteredString(stack, `${unlockedCount} / ${definitions.length}`, this.width / 2, 34, 0xFFAAAAAA, false);

        let y = 60;
        for (const def of definitions) {
            const unlocked = AchievementManager.isUnlocked(def.id);
            const color = unlocked ? 0xFF55FF55 : 0xFF777777;
            this.drawString(stack, `${unlocked ? "[X]" : "[ ]"} ${def.name}`, 60, y, color, true, false);
            this.drawString(stack, def.description, 80, y + 11, unlocked ? 0xFFCCCCCC : 0xFF666666, true, false);
            y += 28;
        }

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }
}
