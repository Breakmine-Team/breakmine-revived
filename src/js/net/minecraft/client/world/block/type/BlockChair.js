import Block from "../Block.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import MathHelper from "../../../../util/MathHelper.js";

export default class BlockChair extends Block {

    static SEAT = new BoundingBox(0, 7 / 16, 0, 1, 9 / 16, 1);

    static BACK = new BoundingBox(0, 9 / 16, 14 / 16, 1, 23 / 16, 1);

    static LEGS = [
        new BoundingBox(1 / 16, 0, 1 / 16, 3 / 16, 7 / 16, 3 / 16),
        new BoundingBox(13 / 16, 0, 1 / 16, 15 / 16, 7 / 16, 3 / 16),
        new BoundingBox(1 / 16, 0, 13 / 16, 3 / 16, 7 / 16, 15 / 16),
        new BoundingBox(13 / 16, 0, 13 / 16, 15 / 16, 7 / 16, 15 / 16)
    ];

    // Direction the backrest faces. The base model has its back on the south
    // (+z) side, then the whole shape turns a quarter per metadata value.
    static FACING_SOUTH = 0;
    static FACING_EAST = 1;
    static FACING_NORTH = 2;
    static FACING_WEST = 3;

    // Where a sitter's feet go: the top of the seat plank, in the chair's cell.
    static SEAT_TOP = 9 / 16;

    // How far towards the backrest the sitter is nudged, so their back is
    // against it instead of floating in the middle of the cell.
    static SEAT_BACK_OFFSET = 0.15;

    // Player yaw that faces away from the backrest, keyed by facing metadata.
    // Yaw 0 looks south (+z), as it does in vanilla, so a backrest on the south
    // side of the cell puts the sitter facing north.
    static SEAT_YAW = [180, 90, 0, 270];

    static rotateBox(box, steps) {
        let minX = box.minX;
        let maxX = box.maxX;
        let minZ = box.minZ;
        let maxZ = box.maxZ;

        for (let i = 0; i < ((steps % 4) + 4) % 4; i++) {
            const nextMinX = minZ;
            const nextMaxX = maxZ;
            const nextMinZ = 1 - maxX;
            const nextMaxZ = 1 - minX;
            minX = nextMinX;
            maxX = nextMaxX;
            minZ = nextMinZ;
            maxZ = nextMaxZ;
        }

        return new BoundingBox(minX, box.minY, minZ, maxX, box.maxY, maxZ);
    }

    constructor(id, textureSlotId, woodName, woodId, woodDisplayName) {
        super(id, textureSlotId);
        this.woodName = woodName;
        this.woodId = woodId;
        this.description = `${woodDisplayName} Chair`;
        this.hardness = 2;
        this.multipart = true;
        this.noFaceCull = true;
        this.sound = Block.sounds.wood;
        this.inventoryTab = EnumCreativeInventoryTab.BUILDING_BLOCKS;
    }

    getPreferredToolType() {
        return 'axe';
    }

    canCastAmbientOcclusion() {
        return false;
    }

    getAmbientOcclusion() {
        return true;
    }

    getTextureForFace(face) {
        return `${this.woodName}_planks`;
    }

    getFacing(world, x, y, z) {
        if (!world || typeof x !== "number") {
            return BlockChair.FACING_SOUTH;
        }
        return world.getBlockDataAt(x, y, z) & 3;
    }

    getBoxes(world, x, y, z) {
        const boxes = [BlockChair.SEAT, BlockChair.BACK, ...BlockChair.LEGS];
        const facing = this.getFacing(world, x, y, z);

        if (facing === BlockChair.FACING_SOUTH) {
            return boxes;
        }
        return boxes.map(box => BlockChair.rotateBox(box, facing));
    }

    getModel(world, x, y, z) {
        return this.getBoxes(world, x, y, z).map(box => ["block", this.woodId, box]);
    }

    getMultipart(world, x, y, z) {
        return this.getModel(world, x, y, z);
    }

    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        const dirIndex = Math.floor((yaw * 4 / 360) + 0.5) & 3;
        return [
            BlockChair.FACING_SOUTH,
            BlockChair.FACING_WEST,
            BlockChair.FACING_NORTH,
            BlockChair.FACING_EAST
        ][dirIndex];
    }

    // How many people fit on one of these. A chair seats one; a bench overrides
    // this with a seat at each end of its plank.
    getSeatCount() {
        return 1;
    }

    // Where one seat sits inside the cell, before the facing turns it. u runs
    // along the cell's x, v along its z.
    getSeatSpot(slot) {
        return {u: 0.5, v: 0.5};
    }

    // Turns a point in the cell the same quarter turns rotateBox() applies, so
    // a seat spot lands where the geometry drawn beside it went.
    static rotateSpot(spot, steps) {
        let u = spot.u;
        let v = spot.v;

        for (let i = 0; i < ((steps % 4) + 4) % 4; i++) {
            const nextU = v;
            v = 1 - u;
            u = nextU;
        }

        return {u, v};
    }

    // True when somebody's seat report already claims this spot on the block.
    static isSeatTaken(world, x, y, z, slot) {
        const entities = Array.isArray(world?.entities) ? world.entities : [];

        for (const entity of entities) {
            const seat = typeof entity.getSeatCell === "function" ? entity.getSeatCell() : null;
            if (seat !== null && seat.x === x && seat.y === y && seat.z === z
                && seat.slot === slot) {
                return true;
            }
        }

        return false;
    }

    // The first free seat on this block, or null when they are all taken.
    findFreeSeat(world, x, y, z) {
        const count = this.getSeatCount();

        for (let slot = 0; slot < count; slot++) {
            if (!BlockChair.isSeatTaken(world, x, y, z, slot)) {
                return slot;
            }
        }

        return null;
    }

    // Right clicking a chair sits the player down on it. Sneaking gets them
    // back up, which is what the player's seat ticking watches for.
    onMouseButton(world, x, y, z, button) {
        if (button !== 2) {
            return false;
        }

        const player = world?.minecraft?.player;
        if (!player || typeof player.sitAt !== "function") {
            return false;
        }

        // Already sitting somewhere: the click does nothing, but swallowing it
        // keeps a held block from being placed against the chair.
        if (player.isSitting() === true) {
            return true;
        }

        return this.sitPlayer(world, x, y, z, player);
    }

    sitPlayer(world, x, y, z, player) {
        const slot = this.findFreeSeat(world, x, y, z);
        if (slot === null) {
            // Full: the click is still eaten, so no block is placed on the seat.
            return true;
        }

        const facing = this.getFacing(world, x, y, z) & 3;
        const yaw = BlockChair.SEAT_YAW[facing];
        const spot = BlockChair.rotateSpot(this.getSeatSpot(slot), facing);
        const radians = MathHelper.toRadians(yaw);

        // Looking along yaw is (-sin, cos), so the backrest is behind them at
        // (sin, -cos). Nudging that way puts their back against it.
        const backX = Math.sin(radians) * BlockChair.SEAT_BACK_OFFSET;
        const backZ = -Math.cos(radians) * BlockChair.SEAT_BACK_OFFSET;

        return player.sitAt({
            x: x + spot.u + backX,
            y: y + BlockChair.SEAT_TOP,
            z: z + spot.v + backZ,
            yaw: yaw,
            blockId: this.id,
            cell: {x, y, z},
            slot: slot
        }) === true;
    }

    onBlockPlaced(world, x, y, z, face) {
        const player = world?.minecraft?.player;
        if (!player) {
            return;
        }
        world.setBlockDataAt(x, y, z, this.getPlacementMetadata(
            world, x, y, z, face, player.rotationYaw
        ));
    }

}
