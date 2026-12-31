import Item from "../Item.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import Rope from "../../../../util/Rope.js";

export default class ItemRope extends Item {

    static TEXTURE = 'lead';

    constructor(id, textureSlotId = 0, description = "Rope") {
        super(id, textureSlotId);
        this.description = description;
        this.shiftDescription = "RMB block: anchor / tie a rope\nShift+RMB: cut ropes at a block";
        this.inventoryTab = EnumCreativeInventoryTab.TOOLS;
        this.isTool = true;
    }

    getTextureForFace(face) {
        return ItemRope.TEXTURE;
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        if (!world || !hitFace || x === undefined || y === undefined || z === undefined) {
            return;
        }

        if (world.isFieldLocalWorld) {
            return;
        }

        const minecraft = world.minecraft;
        const player = minecraft ? minecraft.player : null;
        const controller = minecraft ? minecraft.playerController : null;
        if (!minecraft || !player) {
            return;
        }

        const targetX = x - (hitFace.x || 0);
        const targetY = y - (hitFace.y || 0);
        const targetZ = z - (hitFace.z || 0);
        if (world.getBlockAt(targetX, targetY, targetZ) === 0) {
            return;
        }

        const dimension = world.dimension ?? 0;

        const sneaking = typeof player.isSneaking === 'function'
            ? player.isSneaking()
            : !!player.isSneaking;
        if (sneaking) {
            const attached = world.getRopesAttachedTo(dimension, targetX, targetY, targetZ);
            if (attached.length === 0) {
                minecraft.addMessageToChat("§7No ropes are tied to that block.");
                return;
            }

            for (const rope of attached) {
                world.removeRope(rope.id);
                if (controller && typeof controller.sendJson === 'function') {
                    controller.sendJson({ type: 'rope:remove', id: rope.id });
                }
            }
            minecraft.addMessageToChat(attached.length === 1 ? "§eRope cut." : "§eRopes cut.");
            return;
        }

        const face = typeof minecraft.getFaceValue === 'function'
            ? minecraft.getFaceValue(hitFace)
            : 1;
        const anchor = minecraft.ropeAnchor;

        if (!anchor || anchor.dimension !== dimension) {
            minecraft.ropeAnchor = {
                dimension,
                x: targetX,
                y: targetY,
                z: targetZ,
                face
            };
            minecraft.addMessageToChat("§eRope anchored. Right-click a second block to tie it.");
            return;
        }

        if (world.getBlockAt(anchor.x, anchor.y, anchor.z) === 0) {
            minecraft.ropeAnchor = null;
            minecraft.addMessageToChat("§cThe anchored block is gone. Anchor a new one.");
            return;
        }

        const rope = Rope.normalize({
            dimension,
            x1: anchor.x, y1: anchor.y, z1: anchor.z, face1: anchor.face,
            x2: targetX, y2: targetY, z2: targetZ, face2: face
        });

        if (rope === null) {
            minecraft.addMessageToChat("§cThose faces cannot be tied: pick two different blocks with room between them.");
            return;
        }

        world.addRope(rope);
        if (controller && typeof controller.sendJson === 'function') {
            controller.sendJson({ type: 'rope:add', rope });
        }

        minecraft.ropeAnchor = null;
        minecraft.addMessageToChat("§aRope tied.");
    }
}
