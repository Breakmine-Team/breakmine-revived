import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import GuiAchievementSlotContainer from "../widgets/GuiAchievementSlotContainer.js";
import AchievementManager from "../../achievements/AchievementManager.js";

export default class GuiAchievements extends GuiScreen {

    constructor(previousScreen = null) {
        super();
        this.pauseGame = true;
        this.previousScreen = previousScreen;
        this.slotContainer = null;
        this.selectedIndex = -1;
    }

    init() {
        super.init();
        this.slotContainer = new GuiAchievementSlotContainer(this, AchievementManager.definitions);
        this.selectedIndex = -1;

        this.buttonList.push(new GuiButton(this.minecraft, "Done", this.width / 2 - 100, this.height - 40, 200, 20, () => {
            this.minecraft.displayScreen(this.previousScreen);
        }));
    }

    setSelectedAchievement(index) {
        this.selectedIndex = index;
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        const definitions = AchievementManager.definitions;
        const unlockedCount = definitions.filter(def => AchievementManager.isUnlocked(def.id)).length;

        this.drawCenteredString(stack, "Achievements", this.width / 2, 14, 0xFFFFFFFF, false);
        this.drawCenteredString(stack, `${unlockedCount} / ${definitions.length} unlocked`, this.width / 2, 32, 0xFFAAAAAA, false);

        if (this.slotContainer) {
            this.slotContainer.drawScreen(stack, mouseX, mouseY, partialTicks);
        }

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }

    mouseClicked(mouseX, mouseY, mouseButton) {
        if (this.slotContainer) {
            this.slotContainer.mouseClicked(mouseX, mouseY, mouseButton);
        }
        super.mouseClicked(mouseX, mouseY, mouseButton);
    }

    mouseDragged(mouseX, mouseY, mouseButton) {
        if (this.slotContainer) {
            this.slotContainer.mouseDragged(mouseX, mouseY, mouseButton);
        }
        super.mouseDragged(mouseX, mouseY, mouseButton);
    }

    mouseReleased(mouseX, mouseY, mouseButton) {
        if (this.slotContainer) {
            this.slotContainer.mouseReleased(mouseX, mouseY, mouseButton);
        }
        super.mouseReleased(mouseX, mouseY, mouseButton);
    }

    mouseScrolled(mouseX, mouseY, amount) {
        if (this.slotContainer) {
            this.slotContainer.mouseScrolled(mouseX, mouseY, amount);
        }
    }

    onScroll(mouseX, mouseY, amount) {
        if (this.slotContainer) {
            this.slotContainer.mouseScrolled(mouseX, mouseY, amount);
        }
    }

    onClose() {
    }
}
