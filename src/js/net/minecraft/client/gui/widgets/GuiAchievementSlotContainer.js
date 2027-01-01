import GuiWorldSlotContainer from "./GuiWorldSlotContainer.js";
import GuiAchievementSlot from "./GuiAchievementSlot.js";

const SLOT_HEIGHT = 36;
const SLOT_SPACING = 2;

export default class GuiAchievementSlotContainer extends GuiWorldSlotContainer {

    constructor(parentGui, definitions) {
        super(parentGui, definitions);

        this.slotHeight = SLOT_HEIGHT;
        this.slotSpacing = SLOT_SPACING;

        const listWidth = Math.min(440, Math.max(200, parentGui.width - 24));
        this.slotX = Math.floor((parentGui.width - listWidth) / 2);
        this.slotWidth = listWidth;
        this.viewLeft = 0;
        this.viewRight = parentGui.width;
        this.top = 48;
        this.bottom = parentGui.height - 46;
        this.drawBackgroundTexture = false;
        this.alwaysShowScrollBar = true;
        this.scrollBarX = this.slotX + this.slotWidth + 4;
        this.scrollBarWidth = 6;

        this.slotList = (definitions || []).map((def, index) =>
            new GuiAchievementSlot(
                def,
                this.slotX,
                0,
                this.slotWidth,
                SLOT_HEIGHT,
                () => {
                    this.setSelected(index);
                },
                parentGui.minecraft
            )
        );
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.clampScroll();

        const listTop = this.top;
        const listBottom = this.bottom;
        const slotWidth = this.slotWidth;

        this.parentGui.drawRect(
            stack,
            this.slotX - 4, listTop,
            this.slotX + slotWidth + 14, listBottom,
            "rgba(0, 0, 0, 0.45)"
        );

        stack.save();
        stack.beginPath();
        stack.rect(this.viewLeft, listTop, this.viewRight - this.viewLeft, listBottom - listTop);
        stack.clip();

        let currentY = listTop + 6 - this.amountScrolled;

        for (let i = 0; i < this.slotList.length; i++) {
            const slot = this.slotList[i];
            const slotHeight = this.slotHeight;
            const slotTop = currentY + (i * (slotHeight + this.slotSpacing));
            const slotBottom = slotTop + slotHeight;
            const slotLeft = this.slotX;
            const slotRight = slotLeft + slotWidth;

            if (slotBottom >= listTop && slotTop <= listBottom) {
                if (i === this.selectedWorld) {
                    this.parentGui.drawRect(stack, slotLeft - 1, slotTop - 2, slotRight + 1, slotBottom + 1, "rgb(153, 153, 153)");
                }

                slot.x = slotLeft;
                slot.y = slotTop;
                slot.width = slotWidth;
                slot.height = slotHeight;
                if (!slot.minecraft && this.parentGui.minecraft) {
                    slot.minecraft = this.parentGui.minecraft;
                }
                slot.render(stack, mouseX, mouseY, partialTicks);
            }
        }

        this.drawEdgeFades(stack, this.slotX - 4, this.slotX + slotWidth + 14, listTop, listBottom);

        stack.restore();

        this.drawScrollBar(stack, mouseX, mouseY);
    }

    setSelected(index) {
        this.selectedWorld = index;
        if (this.parentGui && typeof this.parentGui.setSelectedAchievement === "function") {
            this.parentGui.setSelectedAchievement(index);
        }
    }
}
