import Item from "../Item.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import PaintPalette from "../PaintPalette.js";
import GuiColorPicker from "../../../gui/screens/GuiColorPicker.js";

export default class ItemPaintBrush extends Item {

    static TEXTURE = 'paint_brush';

    constructor(id, description = "Paint Brush\n§7RMB: paint block\n§7Shift+RMB: color picker\n§7Scroll: color\n§7White strips paint") {
        super(id, 0);
        this.description = description;
        this.inventoryTab = EnumCreativeInventoryTab.TOOLS;
        this.isTool = true;
        this.isPaintBrush = true;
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

        if (player && typeof player.isSneaking === "function" && player.isSneaking()) {
            if (typeof minecraft.displayScreen === "function") {
                minecraft.displayScreen(new GuiColorPicker(this));
            }
            return;
        }

        if (!hitFace || x === undefined || y === undefined || z === undefined) {
            return;
        }

        const targetX = x - (hitFace.x || 0);
        const targetY = y - (hitFace.y || 0);
        const targetZ = z - (hitFace.z || 0);
        if (world.getBlockAt(targetX, targetY, targetZ) === 0) {
            return;
        }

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

        if (world.isFieldLocalWorld) {
            const field = world.cellField;
            if (field && field.contraption) {
                field.contraption.cellPainted(targetX, targetY, targetZ);
            }
            return;
        }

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
