import Item from "../Item.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import PaintPalette from "../PaintPalette.js";
import GuiColorPicker from "../../../gui/screens/GuiColorPicker.js";

// A paint brush. It tints the block it is used on, which the block renderer
// multiplies into every face the block draws; white paint strips the tint back
// off. The color comes from the held brush and is picked in the swatch screen
// (shift + right click) or stepped through with the mouse wheel.
export default class ItemPaintBrush extends Item {

    static TEXTURE = 'paint_brush';

    constructor(id, description = "Paint Brush\n§7RMB: paint block\n§7Shift+RMB: color picker\n§7Scroll: color\n§7White strips paint") {
        super(id, 0);
        this.description = description;
        this.inventoryTab = EnumCreativeInventoryTab.TOOLS;
        this.isTool = true;
        this.isPaintBrush = true;
        // Start on the first hue so a fresh brush paints on the first click.
        // White, the undyed swatch, is one step back on the wheel.
        this.colorIndex = 1;
    }

    getTextureForFace(face) {
        return ItemPaintBrush.TEXTURE;
    }

    setColor(index) {
        this.colorIndex = PaintPalette.normalize(index);
        return PaintPalette.get(this.colorIndex);
    }

    cycleColor(direction) {
        if (!direction) {
            return null;
        }

        return this.setColor(PaintPalette.next(this.colorIndex, direction));
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        if (!world) {
            return;
        }

        const minecraft = world.minecraft;
        const player = minecraft ? minecraft.player : null;

        // Sneaking opens the swatch screen instead of painting, so a color can
        // be chosen without cycling the wheel through every swatch.
        if (player && typeof player.isSneaking === "function" && player.isSneaking()) {
            if (typeof minecraft.displayScreen === "function") {
                minecraft.displayScreen(new GuiColorPicker(this));
            }
            return;
        }

        if (!hitFace || x === undefined || y === undefined || z === undefined) {
            return;
        }

        // The click arrives at the cell in front of the face, so step back onto
        // the block that was actually hit.
        const targetX = x - (hitFace.x || 0);
        const targetY = y - (hitFace.y || 0);
        const targetZ = z - (hitFace.z || 0);
        if (world.getBlockAt(targetX, targetY, targetZ) === 0) {
            return;
        }

        // Paint changes the block, so mods that intercept block actions must be
        // able to cancel it before the color is applied.
        if (minecraft && typeof minecraft.emitBlockAction === 'function') {
            const interactAction = minecraft.emitBlockAction('interact', targetX, targetY, targetZ, {
                world: world,
                currentBlockId: this.id,
                face: typeof minecraft.getFaceValue === 'function' ? minecraft.getFaceValue(hitFace) : null,
                metadata: typeof world.getBlockDataAt === 'function' ? world.getBlockDataAt(targetX, targetY, targetZ) : 0,
                offGrid: !!world.isFieldLocalWorld
            });
            if (interactAction && interactAction.canceled) {
                return;
            }
        }

        world.setBlockTint(targetX, targetY, targetZ, this.colorIndex);

        // A contraption owns its cells, so the color is kept on the cell and
        // travels with the machine instead of in the world paint store.
        if (world.isFieldLocalWorld) {
            const field = world.cellField;
            if (field && field.contraption) {
                field.contraption.cellPainted(targetX, targetY, targetZ);
            }
            return;
        }

        // The server owns the colors so they survive a restart and everybody
        // sees them; it echoes this one back so a desynced client corrects
        // itself.
        const controller = minecraft && minecraft.playerController;
        if (controller && typeof controller.sendJson === 'function') {
            controller.sendJson({
                type: 'paint',
                x: targetX,
                y: targetY,
                z: targetZ,
                color: this.colorIndex
            });
        }
    }
}
