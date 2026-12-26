import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockBoatCore extends Block {

    static TEXTURE_FRONT = 'core_front';
    static TEXTURE_SIDE = 'core_side';

    static STEER_THRUST = 0.03;
    static MAX_STEER_SPEED = 0.22;

    static MAX_WHEEL_SPEED = 0.4;

    static STEER_TURN = 0.02;

    static MAX_WHEEL_TURN = 0.05;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);

        this.description = "Boat Core";
        this.shiftDescription = "Right click the core to steer the contraption with WASD (A/D turns), shift to exit";
        this.hardness = 1.5;
        this.sound = Block.sounds.stone;

        this.rotationType = Block.ROTATION_HORIZONTAL;
        this.inventoryTab = EnumCreativeInventoryTab.MACHINES;

        this.isBoatCore = true;
    }

    getTextureForFace(face, data = 0) {
        let facing = data & 7;
        if (facing < 2 || facing > 5) {
            facing = 2;
        }

        switch (face) {
            case EnumBlockFace.NORTH:
                return facing === 2 ? BlockBoatCore.TEXTURE_FRONT : BlockBoatCore.TEXTURE_SIDE;
            case EnumBlockFace.SOUTH:
                return facing === 3 ? BlockBoatCore.TEXTURE_FRONT : BlockBoatCore.TEXTURE_SIDE;
            case EnumBlockFace.WEST:
                return facing === 4 ? BlockBoatCore.TEXTURE_FRONT : BlockBoatCore.TEXTURE_SIDE;
            case EnumBlockFace.EAST:
                return facing === 5 ? BlockBoatCore.TEXTURE_FRONT : BlockBoatCore.TEXTURE_SIDE;
            default:
                return BlockBoatCore.TEXTURE_SIDE;
        }
    }

    getPreferredToolType() {
        return 'pickaxe';
    }
}
