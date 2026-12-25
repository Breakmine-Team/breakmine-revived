import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

// A full cube with a texture per face. When a front texture is given the block
// turns its front to the player who placed it, like a furnace.
export default class BlockDecorCube extends Block {

    constructor(id, textureSlotId, options = {}) {
        super(id, textureSlotId);

        this.description = options.description ?? "Block";
        this.sideTexture = options.sideTexture ?? "missing";
        this.frontTexture = options.frontTexture ?? null;
        // When true, the front texture is drawn on both faces along the facing
        // axis, so the front and the back look the same.
        this.frontBothSides = options.frontBothSides === true;
        this.topTexture = options.topTexture ?? this.sideTexture;
        this.bottomTexture = options.bottomTexture ?? this.sideTexture;

        this.hardness = options.hardness ?? 1.0;
        this.sound = options.sound ?? Block.sounds.wood;
        this.inventoryTab = options.inventoryTab ?? EnumCreativeInventoryTab.DECORATION;

        if (this.frontTexture) {
            this.rotationType = Block.ROTATION_HORIZONTAL;
        }
    }

    getTextureForFace(face, data = 0) {
        switch (face) {
            case EnumBlockFace.TOP:
                return this.topTexture;
            case EnumBlockFace.BOTTOM:
                return this.bottomTexture;
            default:
                break;
        }

        if (!this.frontTexture) {
            return this.sideTexture;
        }

        let facing = data & 7;
        if (facing < 2 || facing > 5) {
            facing = 2;
        }

        const opposite = facing === 2 ? 3 : facing === 3 ? 2 : facing === 4 ? 5 : 4;
        const isFront = (face === EnumBlockFace.NORTH && facing === 2)
            || (face === EnumBlockFace.SOUTH && facing === 3)
            || (face === EnumBlockFace.WEST && facing === 4)
            || (face === EnumBlockFace.EAST && facing === 5);
        const isBack = (face === EnumBlockFace.NORTH && opposite === 2)
            || (face === EnumBlockFace.SOUTH && opposite === 3)
            || (face === EnumBlockFace.WEST && opposite === 4)
            || (face === EnumBlockFace.EAST && opposite === 5);

        if (isFront || (this.frontBothSides && isBack)) {
            return this.frontTexture;
        }

        return this.sideTexture;
    }
}
