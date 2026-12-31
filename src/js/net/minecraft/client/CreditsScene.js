import GuiCreditsScene from "./gui/screens/GuiCreditsScene.js";
import { BlockRegistry } from "./world/block/BlockRegistry.js";

export default class CreditsScene {

    constructor(minecraft) {
        this.minecraft = minecraft;
        this.active = false;
        this.ticks = 0;
        this.previousThirdPersonView = 0;
        this.snapped = false;
        this.stripBlockX = null;
    }

    begin() {
        if (this.active) return;

        this.active = true;
        this.ticks = 0;
        this.snapped = false;
        this.stripBlockX = null;
        this.previousThirdPersonView = this.minecraft.settings.thirdPersonView;
        this.minecraft.settings.thirdPersonView = 1;
    }

    stop() {
        if (!this.active) return;

        this.active = false;
        this.snapped = false;
        this.stripBlockX = null;
        this.minecraft.settings.thirdPersonView = this.previousThirdPersonView;
    }

    onTick() {
        if (!this.active || !this.minecraft.isInGame()) return;
        if (this.minecraft.loadingScreen !== null) return;

        const player = this.minecraft.player;
        if (!player) return;

        if (!(this.minecraft.currentScreen instanceof GuiCreditsScene)) {
            this.minecraft.displayScreen(new GuiCreditsScene());
        }

        if (!this.snapped) {
            this.snapped = true;
            const stripBlockX = Math.floor(player.x);
            const centerX = stripBlockX + 0.5;
            if (Math.abs(player.x - centerX) > 0.001) {
                player.setPosition(centerX, player.y, player.z);
            }
            this.stripBlockX = stripBlockX;
            this.minecraft.worldRenderer?.rebuildAll?.();
        }

        const pickaxe = BlockRegistry.IRON_PICKAXE;
        if (pickaxe) {
            const selected = player.inventory.getItemInSelectedSlot();
            if (!selected || selected.isEmpty() || selected.getType() !== pickaxe.id) {
                player.inventory.setItemInSelectedSlot(pickaxe.id);
            }
        }

        player.rotationYaw = 0;
        player.prevRotationYaw = 0;
        player.rotationPitch = 0;
        player.prevRotationPitch = 0;
        player.rotationYawHead = 0;
        player.renderYawOffset = 0;

        this.ticks++;
    }

    clearObstacleRow(world, x, y, z) {
        for (let dy = 0; dy < 3; dy++) {
            if (world.getBlockAt(x, y + dy, z) !== 0) {
                world.setBlockAtNoEvents(x, y + dy, z, 0, 0);
            }
        }
    }
}
