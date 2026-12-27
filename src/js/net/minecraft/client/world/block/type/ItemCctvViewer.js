import Item from "../Item.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiCctvViewer from "../../../gui/screens/GuiCctvViewer.js";
import { BlockRegistry } from "../BlockRegistry.js";
import ItemStack from "../../../item/ItemStack.js";

export default class ItemCctvViewer extends Item {

    constructor(id, textureSlotId, description) {
        super(id, 0);
        this.tex = textureSlotId;
        this.description = description;
        this.shiftDescription = "Right-click to open the camera list. Right-click a camera to pair it.";
        this.inventoryTab = EnumCreativeInventoryTab.MATERIALS;
        ItemStack.setMaxStackSize(id, 1);
    }

    getTextureForFace(face) {
        return this.tex;
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        const minecraft = world?.minecraft;
        const cctv = minecraft?.cctvManager;
        if (!cctv) return false;

        if (hitFace && x !== undefined && y !== undefined && z !== undefined) {
            const hitX = x - hitFace.x;
            const hitY = y - hitFace.y;
            const hitZ = z - hitFace.z;

            if (world.getBlockAt(hitX, hitY, hitZ) === BlockRegistry.CCTV_CAMERA?.id) {
                const result = cctv.addCamera({ x: hitX, y: hitY, z: hitZ }, itemstack);
                cctv.notify(cctv.describePairResult(result));
                return true;
            }
        }

        if (typeof minecraft.displayScreen === "function") {
            minecraft.displayScreen(new GuiCctvViewer(minecraft));
            minecraft.player?.swingArm?.();
            return true;
        }

        return false;
    }
}
