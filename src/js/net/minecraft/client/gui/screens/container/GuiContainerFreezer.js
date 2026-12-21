import GuiContainer from "../GuiContainer.js";
import ContainerFreezer from "../../../inventory/container/ContainerFreezer.js";

export default class GuiContainerFreezer extends GuiContainer {

    constructor(player, blockPosition = null) {
        super(new ContainerFreezer(player, blockPosition));

        this.inventoryWidth = 176;
        this.inventoryHeight = 166;
    }

    init() {
        this.textureInventory = this.getTexture("gui/container/chest.png");

        super.init();
    }

    onTick() {
        this.container.tick();
    }

    drawTitle(stack) {
        this.drawString(stack, "Freezer", this.x + 8, this.y + 6, 0xff404040, false);
    }

    drawInventoryBackground(stack) {
        this.drawSprite(
            stack,
            this.textureInventory,
            0,
            0,
            this.inventoryWidth,
            this.inventoryHeight,
            this.x,
            this.y,
            this.inventoryWidth,
            this.inventoryHeight
        );
    }

    keyTyped(key, character) {
        if (key === this.minecraft.settings.keyOpenInventory) {
            this.minecraft.displayScreen(null);
            return true;
        }
        return super.keyTyped(key, character);
    }
}
