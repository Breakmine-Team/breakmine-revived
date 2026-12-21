import BoundingBox from "../../../../util/BoundingBox.js";
import BlockRenderType from "../../../../util/BlockRenderType.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiStickyNote from "../../../gui/screens/GuiStickyNote.js";
import ItemEntity from "../../../entity/ItemEntity.js";

// A sticky note is a small square of paper stuck to the side of a block. It
// keeps two lines of text in the world's block inventory data, the same place
// signs keep theirs, so the text saves and syncs with the existing sign packet.
export default class BlockStickyNote extends Block {

    static FACE_OFFSETS = [
        [0, -1, 0],
        [0, 1, 0],
        [0, 0, -1],
        [0, 0, 1],
        [-1, 0, 0],
        [1, 0, 0]
    ];

    static MAX_LINES = 3;

    constructor(id, textureSlotId, textureName, name) {
        super(id, textureSlotId);
        this.description = name;
        this.shiftDescription = "Right-click to write on it";
        this.textureName = textureName;
        // A note that has been written on shows the doodled sheet instead; it
        // is the same block, so the texture is picked from the text it holds.
        this.writtenTextureName = `${textureName}-drawn`;
        this.hardness = 0.1;
        this.sound = Block.sounds.cloth;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
        this.itemTextureInventory = textureName;
        this.noFaceCull = true;
        this.hasBlockLabel = true;
    }

    getRenderType() {
        return BlockRenderType.ITEM;
    }

    getTextureForFace(face, data, x, y, z, world) {
        if (world && BlockStickyNote.getText(world, x, y, z)) {
            return this.writtenTextureName;
        }
        return this.textureName;
    }

    shouldRenderFace(world, x, y, z, face, prefetchedTypeId) {
        if (!world) {
            return true;
        }

        const direction = world.getBlockDataAt(x, y, z);
        if (direction === 2 && face === EnumBlockFace.SOUTH) return false;
        if (direction === 3 && face === EnumBlockFace.NORTH) return false;
        if (direction === 4 && face === EnumBlockFace.EAST) return false;
        if (direction === 5 && face === EnumBlockFace.WEST) return false;
        return true;
    }

    canPlaceAt(world, x, y, z, face) {
        const direction = BlockStickyNote.getFaceDirection(face);
        if (direction < 2 || direction > 5) {
            return false;
        }

        const [dx, dy, dz] = BlockStickyNote.FACE_OFFSETS[direction];
        return world.isSolidBlockAt(x - dx, y - dy, z - dz);
    }

    getPlacementMetadata(world, x, y, z, face) {
        return BlockStickyNote.getFaceDirection(face);
    }

    onBlockPlaced(world, x, y, z, face) {
        if (face === null || face === undefined) {
            return;
        }
        world.setBlockDataAt(x, y, z, BlockStickyNote.getFaceDirection(face));
    }

    // A 14x14 sheet, one pixel thick and pressed against the block it hangs on.
    getBoundingBox(world, x, y, z) {
        const direction = world ? world.getBlockDataAt(x, y, z) : 2;
        switch (direction) {
            case 3:
                return new BoundingBox(0.0625, 0.0625, 0, 0.9375, 0.9375, 0.0625);
            case 4:
                return new BoundingBox(0.9375, 0.0625, 0.0625, 1, 0.9375, 0.9375);
            case 5:
                return new BoundingBox(0, 0.0625, 0.0625, 0.0625, 0.9375, 0.9375);
            case 2:
            default:
                return new BoundingBox(0.0625, 0.0625, 0.9375, 0.9375, 0.9375, 1);
        }
    }

    getCollisionBoundingBox(world, x, y, z) {
        return null;
    }

    isSolid() {
        return false;
    }

    isTranslucent() {
        return true;
    }

    getOpacity() {
        return 0;
    }

    getBlockLabel(world, x, y, z) {
        const text = BlockStickyNote.getText(world, x, y, z);
        if (!text) {
            return null;
        }

        // The sheet sits one pixel inside the cell, against the block it hangs
        // on. The label offset is measured from the far cell boundary, so the
        // visible face is 15/16 of the way across in every direction.
        const surface = 0.9375;

        return {
            text: text,
            color: 0x222222,
            centerY: y + 0.5,
            surface: surface,
            offset: 0.002,
            scale: 0.012,
            fitWidth: 0.72,
            fitHeight: 0.5
        };
    }

    onMouseButton(world, x, y, z, button) {
        if (button !== 2) {
            return false;
        }

        const minecraft = world ? world.minecraft : null;
        if (minecraft && minecraft.player && typeof minecraft.displayScreen === "function") {
            minecraft.displayScreen(new GuiStickyNote(minecraft.player, { x, y, z }));
            return true;
        }
        return false;
    }

    onBlockRemoved(world, x, y, z) {
        if (world.blockInventories) {
            world.blockInventories.delete(`${x},${y},${z}`);
        }
        world?.minecraft?.worldRenderer?.signTextRenderer?.removeBlockLabel(`${x},${y},${z}`);
    }

    onNeighborBlockChange(world, x, y, z) {
        if (!this.canPlaceAt(world, x, y, z, world.getBlockDataAt(x, y, z))) {
            this.breakWithDrop(world, x, y, z);
        }
    }

    breakWithDrop(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) {
            return;
        }

        world.setBlockAt(x, y, z, 0);
        const [itemId, count] = this.getDrop(world, x, y, z);
        if (typeof world.dropItem === "function") {
            world.dropItem(itemId, x, y, z);
        } else if (world.minecraft?.worldRenderer
            && typeof world.addEntity === "function"
            && (typeof world.minecraft.isSingleplayer !== "function" || world.minecraft.isSingleplayer())) {
            for (let i = 0; i < count; i++) {
                world.addEntity(new ItemEntity(world.minecraft, world, itemId, x, y, z));
            }
        }
    }

    static getText(world, x, y, z) {
        const entry = world?.blockInventories?.get(`${x},${y},${z}`);
        const raw = entry && typeof entry.text === "string" ? entry.text : "";
        const text = raw.split("\n").slice(0, BlockStickyNote.MAX_LINES).join("\n").trim();
        return text.length > 0 ? text : null;
    }

    static getFaceDirection(face) {
        if (typeof face === "number") {
            return face;
        }
        if (face?.z === -1) return 2;
        if (face?.z === 1) return 3;
        if (face?.x === -1) return 4;
        if (face?.x === 1) return 5;
        return face?.y === 1 ? 1 : 0;
    }
}
