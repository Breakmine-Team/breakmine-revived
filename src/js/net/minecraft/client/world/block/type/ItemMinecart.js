import Item from "../Item.js";
import Block from "../Block.js";
import BlockRail from "./BlockRail.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import MinecartEntity from "../../../entity/MinecartEntity.js";

const RAIL_HEIGHT = 1 / 16;

export default class ItemMinecart extends Item {

    constructor(id, textureName, description) {
        super(id, 0);
        this.tex = textureName;
        this.description = description;
        this.inventoryTab = EnumCreativeInventoryTab.MISC;
    }

    getTextureForFace(face) {
        return this.tex;
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        if (!world || x === undefined || y === undefined || z === undefined) {
            return false;
        }

        const minecraft = world.minecraft;
        if (!minecraft || world.isFieldLocalWorld === true) {
            return false;
        }

        // Items are used on the cell beside the block that was clicked, so the
        // rail itself is one step back along the face.
        let railX = x;
        let railY = y;
        let railZ = z;
        if (hitFace) {
            railX -= hitFace.x;
            railY -= hitFace.y;
            railZ -= hitFace.z;
        }

        if (!(Block.getById(world.getBlockAt(railX, railY, railZ)) instanceof BlockRail)) {
            return false;
        }

        const cart = new MinecartEntity(
            minecraft, world, -2,
            railX + 0.5, railY + RAIL_HEIGHT, railZ + 0.5
        );
        world.addEntity(cart);

        if (minecraft.player) {
            if (!minecraft.player.creative) {
                itemstack.shrink(1);
                minecraft.itemRenderer.destroy("inventory");
                minecraft.itemRenderer.scheduleDirty("hotbar");
            }
            minecraft.player.swingArm();
        }

        return true;
    }
}
