import Block from "../Block.js";
import GuiContainerChest from "../../../gui/screens/container/GuiContainerChest.js"
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockChest extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Chest";
        this.hardness = 2.5;
        this.boundingBox = new BoundingBox(0.0625, 0.0, 0.0625, 0.9375, 0.875, 0.9375);
        this.noFaceCull = true;
        this.inventoryTab = EnumCreativeInventoryTab.MACHINES;
    }
    
    getPreferredToolType() {
        return 'axe';
    }

    static getFrontFace(facing) {
        switch (facing) {
            case 3:
                return EnumBlockFace.SOUTH;
            case 4:
                return EnumBlockFace.WEST;
            case 5:
                return EnumBlockFace.EAST;
            default:
                return EnumBlockFace.NORTH;
        }
    }

    static getOppositeFace(face) {
        switch (face) {
            case EnumBlockFace.NORTH:
                return EnumBlockFace.SOUTH;
            case EnumBlockFace.SOUTH:
                return EnumBlockFace.NORTH;
            case EnumBlockFace.WEST:
                return EnumBlockFace.EAST;
            case EnumBlockFace.EAST:
                return EnumBlockFace.WEST;
            default:
                return null;
        }
    }

    getTextureForFace(face, data, x, y, z, world) {
        let facing = (data & 7) || 2;

        // A joined chest is drawn from two half textures: the half at the low
        // end of the pair owns the columns next to the seam, and its partner
        // owns the mirrored columns. Together they read as one wide chest.
        const joined = this.getJoinedFace(face, data, x, y, z, world);
        if (joined) {
            return joined.texture;
        }

        switch (face) {
            case EnumBlockFace.NORTH:
                return facing === 2 ? 'chest_front' : 'chest_side';
            case EnumBlockFace.SOUTH:
                return facing === 3 ? 'chest_front' : 'chest_side';
            case EnumBlockFace.WEST:
                return facing === 4 ? 'chest_front' : 'chest_side';
            case EnumBlockFace.EAST:
                return facing === 5 ? 'chest_front' : 'chest_side';
            case EnumBlockFace.TOP:
            case EnumBlockFace.BOTTOM:
                return 'chest_bottom';
            default:
                return 'chest_side';
        }
    }

    // The tile columns a joined face draws, as fractions of the tile. The
    // renderer otherwise derives them from the block box, which would sample
    // the transparent frame of the wider half.
    getFaceUV(face, data, x, y, z, world) {
        const joined = this.getJoinedFace(face, data, x, y, z, world);
        return joined ? joined.uv : null;
    }

    // A joined chest's front, back and lid are cut from the wide chest art.
    // Both halves sit side by side, so each face has to sample its own half of
    // the seam: a face whose U axis runs backwards along the pair draws the
    // opposite tile, or the wide chest comes out mirrored.
    getJoinedFace(face, data, x, y, z, world) {
        const partner = this.getRenderedPartner(world, x, y, z, data);
        if (!partner) {
            return null;
        }

        const facing = (data & 7) || 2;
        const frontFace = BlockChest.getFrontFace(facing);
        const isBack = face === BlockChest.getOppositeFace(frontFace);
        const isFront = face === frontFace;
        const isLid = face === EnumBlockFace.TOP || face === EnumBlockFace.BOTTOM;

        if (!isFront && !isBack && !isLid) {
            // The outside walls are a single chest's side, unchanged.
            return null;
        }

        // North/south facing chests join along X, east/west facing along Z.
        const pairAxisX = facing === 2 || facing === 3;
        const lowHalf = pairAxisX ? partner.x > x : partner.z > z;

        if (isFront || isBack) {
            // North and east run their U axis backwards along the pair.
            const inverted = face === EnumBlockFace.NORTH || face === EnumBlockFace.EAST;
            const tileLeft = lowHalf !== inverted;
            return {
                texture: (isFront ? 'chest_front_' : 'chest_side_') + (tileLeft ? 'left' : 'right'),
                uv: tileLeft
                    ? { minU: 1 / 16, maxU: 1, minV: 2 / 16, maxV: 1 }
                    : { minU: 0, maxU: 15 / 16, minV: 2 / 16, maxV: 1 }
            };
        }

        // The lid is one wide planked board framed around the pair's outside.
        // Y faces run their image columns with X and their image rows with Z,
        // so a half keeps the frame only at its own outer end and the seam in
        // the middle of the lid stays open.
        let uv;
        if (pairAxisX) {
            uv = lowHalf
                ? { minU: 1 / 16, maxU: 1, minV: 1 / 16, maxV: 15 / 16 }
                : { minU: 0, maxU: 15 / 16, minV: 1 / 16, maxV: 15 / 16 };
        } else {
            uv = lowHalf
                ? { minU: 1 / 16, maxU: 15 / 16, minV: 1 / 16, maxV: 1 }
                : { minU: 1 / 16, maxU: 15 / 16, minV: 0, maxV: 15 / 16 };
        }
        return {
            texture: 'chest_top_' + (pairAxisX ? 'x_' : 'z_') + (lowHalf ? 'min' : 'max'),
            uv
        };
    }

    // Item icons pass no block data, so they always get the single chest art.
    getRenderedPartner(world, x, y, z, data) {
        if (typeof data !== 'number' || !world || typeof world.getBlockAt !== 'function') {
            return null;
        }
        return this.getDoubleChestPartner(world, x, y, z, data);
    }

    // The single chest box is inset by a pixel on every side. A joined half
    // drops the inset on the side facing its partner so the two boxes touch
    // instead of leaving a gap between them.
    getBoundingBox(world, x, y, z) {
        if (!world || typeof world.getBlockDataAt !== 'function') {
            return this.boundingBox;
        }

        const partner = this.getRenderedPartner(world, x, y, z, world.getBlockDataAt(x, y, z));
        if (!partner) {
            return this.boundingBox;
        }

        const box = this.boundingBox.clone();
        if (partner.x > x) {
            box.maxX = 1;
        } else if (partner.x < x) {
            box.minX = 0;
        } else if (partner.z > z) {
            box.maxZ = 1;
        } else if (partner.z < z) {
            box.minZ = 0;
        }
        return box;
    }

    getCollisionBoundingBox(world, x, y, z) {
        return this.getBoundingBox(world, x, y, z);
    }

    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        const dirIndex = Math.floor((yaw * 4 / 360) + 0.5) & 3;
        return [2, 5, 3, 4][dirIndex];
    }

    onBlockPlaced(world, x, y, z, face) {
        if (world && world.minecraft && world.minecraft.player) {
            let player = world.minecraft.player;
            let dirIndex = Math.floor((player.rotationYaw * 4 / 360) + 0.5) & 3;
            let data = [2, 5, 3, 4][dirIndex];
            world.setBlockDataAt(x, y, z, data);
        }
    }

    getContainerTitle() {
        return "Chest";
    }

    isDoubleChestCapable() {
        return true;
    }

    // Returns the chest this one joins with, or null when it stays a single
    // chest. Chests only merge when they sit side by side and face the same
    // way: north/south facing chests pair along X, east/west facing along Z.
    getDoubleChestPartner(world, x, y, z, data) {
        if (!world || typeof world.getBlockAt !== "function" || typeof world.getBlockDataAt !== "function") {
            return null;
        }

        const facing = (data & 7) || 2;
        const offsets = facing === 2 || facing === 3 ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
        const partners = [];

        for (const [dx, dz] of offsets) {
            const nx = x + dx;
            const nz = z + dz;
            const block = Block.getById(world.getBlockAt(nx, y, nz));
            if (!block || block.constructor !== this.constructor) continue;
            if (typeof block.isDoubleChestCapable !== "function" || !block.isDoubleChestCapable()) continue;
            if (((world.getBlockDataAt(nx, y, nz) & 7) || 2) !== facing) continue;
            partners.push({ x: nx, y, z: nz });
        }

        return partners.length === 1 ? partners[0] : null;
    }

    shouldRenderFace(world, x, y, z, face) {
        return true;
    }

    getAmbientOcclusion() {
        return true;
    }

    onMouseButton(world, x, y, z, button) {
        if (button === 2) {
            const data = typeof world.getBlockDataAt === "function" ? world.getBlockDataAt(x, y, z) || 0 : 0;
            const partner = this.getDoubleChestPartner(world, x, y, z, data);
            const title = partner ? "Large Chest" : this.getContainerTitle();
            world.minecraft.displayScreen(new GuiContainerChest(world.minecraft.player, { x, y, z }, title, partner));
            return true;
        }
        return false;
    }
}
