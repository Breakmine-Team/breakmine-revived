import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiContainerFreezer from "../../../gui/screens/container/GuiContainerFreezer.js";

const TEXTURE_FRONT = "freezer";
const TEXTURE_SIDE = "iron_block";

// A cold storage block. It is placed like a furnace: the freezer front faces
// the player, and the other five faces are plain iron block.
export default class BlockFreezer extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Freezer";
        this.hardness = 3.5;
        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.MACHINES;
        this.rotationType = Block.ROTATION_HORIZONTAL;
    }

    getPreferredToolType() {
        return 'pickaxe';
    }

    isFreezer() {
        return true;
    }

    getTextureForFace(face, data) {
        let facing = data & 7;
        if (facing === 0) facing = 2;

        switch (face) {
            case EnumBlockFace.NORTH:
                return facing === 2 ? TEXTURE_FRONT : TEXTURE_SIDE;
            case EnumBlockFace.SOUTH:
                return facing === 3 ? TEXTURE_FRONT : TEXTURE_SIDE;
            case EnumBlockFace.WEST:
                return facing === 4 ? TEXTURE_FRONT : TEXTURE_SIDE;
            case EnumBlockFace.EAST:
                return facing === 5 ? TEXTURE_FRONT : TEXTURE_SIDE;
            default:
                return TEXTURE_SIDE;
        }
    }

    onMouseButton(world, x, y, z, button) {
        if (button === 2) {
            world.minecraft.displayScreen(new GuiContainerFreezer(world.minecraft.player, { x, y, z }));
            return true;
        }
        return false;
    }
}
