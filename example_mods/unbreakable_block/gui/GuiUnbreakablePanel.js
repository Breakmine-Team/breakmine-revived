// A custom GUI screen, auto-registered from gui/*.js (Patchwork 1.2.0).
//
// static GUI_ID decides the screen id: 'unbreakable_block:unbreakable_panel'.
// Open it with /unbreakable_panel or
// ModAPI.openGui('unbreakable_block:unbreakable_panel') — note that openGui()
// needs the FULL namespaced id for mod GUIs.
//
// gui_textures/*.png placed next to this file are available through
// this.getTexture('gui/unbreakable_block/<name>').
export default class GuiUnbreakablePanel extends GuiScreen {

    static GUI_ID = 'unbreakable_panel';

    init() {
        super.init();

        const centerX = this.width / 2;

        // GuiButton(label, x, y, width, height, callback)
        this.buttonList.push(new GuiButton('Give 4 ingots', centerX - 75, 60, 150, 20, () => {
            const inventory = this.minecraft.player.inventory;
            if (inventory.addItem('unbreakable_block:unbreakable_ingot', 4)) {
                this.minecraft.addMessageToChat('§7Gave you 4 unbreakable ingots');
            } else {
                this.minecraft.addMessageToChat('§cInventory is full!');
            }
        }));

        this.buttonList.push(new GuiButton('Spawn a golem', centerX - 75, 90, 150, 20, () => {
            const player = this.minecraft.player;
            ModAPI.spawnEntity('unbreakable_golem', player.x + 1.5, player.y, player.z);
            this.minecraft.displayScreen(null);
        }));

        this.buttonList.push(new GuiButton('Done', centerX - 75, 130, 150, 20, () => {
            this.minecraft.displayScreen(null);
        }));
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);
        this.drawCenteredString(stack, 'Unbreakable Blocks', this.width / 2, 26, -1);
        this.drawCenteredString(stack, 'Everything on this screen is a mod GUI', this.width / 2, 40, 0xFFAAAAAA);
        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }
}
