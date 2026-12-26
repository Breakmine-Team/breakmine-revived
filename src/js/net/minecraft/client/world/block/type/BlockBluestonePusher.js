import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import BlockEntityBluestonePusher from "../entity/BlockEntityBluestonePusher.js";

export default class BlockBluestonePusher extends Block {

    // Facing is stored in bits 1-3 of the block data, extended state in bit 0.
    // 0 = up is the old default, so existing worlds still face up.
    static FACING_UP = 0;
    static FACING_DOWN = 1;
    static FACING_NORTH = 2;
    static FACING_SOUTH = 3;
    static FACING_WEST = 4;
    static FACING_EAST = 5;

    constructor(id, textureSlotId, headBlockId) {
        super(id, textureSlotId);
        this.description = "Bluestone Pusher";
        this.hardness = 0.3;
        this.isBluestoneConsumer = true;
        this.isPusher = true;
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
        this.headBlockId = headBlockId;
    }

    static getFacingFromData(data) {
        const facing = ((data ?? 0) >> 1) & 7;
        return facing <= 5 ? facing : BlockBluestonePusher.FACING_UP;
    }

    static getFacingData(facing, extended = false) {
        return ((facing & 7) << 1) | (extended ? 1 : 0);
    }

    static getFacingVector(facing) {
        switch (facing) {
            case BlockBluestonePusher.FACING_DOWN: return [0, -1, 0];
            case BlockBluestonePusher.FACING_NORTH: return [0, 0, -1];
            case BlockBluestonePusher.FACING_SOUTH: return [0, 0, 1];
            case BlockBluestonePusher.FACING_WEST: return [-1, 0, 0];
            case BlockBluestonePusher.FACING_EAST: return [1, 0, 0];
            case BlockBluestonePusher.FACING_UP:
            default: return [0, 1, 0];
        }
    }

    static getFacingFace(facing) {
        switch (facing) {
            case BlockBluestonePusher.FACING_DOWN: return EnumBlockFace.BOTTOM;
            case BlockBluestonePusher.FACING_NORTH: return EnumBlockFace.NORTH;
            case BlockBluestonePusher.FACING_SOUTH: return EnumBlockFace.SOUTH;
            case BlockBluestonePusher.FACING_WEST: return EnumBlockFace.WEST;
            case BlockBluestonePusher.FACING_EAST: return EnumBlockFace.EAST;
            case BlockBluestonePusher.FACING_UP:
            default: return EnumBlockFace.TOP;
        }
    }

    // The pusher faces away from the block it was placed on: top face -> up,
    // bottom face -> down, side face -> that side.
    static getFacingFromFace(face) {
        if (face === null || face === undefined) {
            return BlockBluestonePusher.FACING_UP;
        }
        const direction = Block.faceDirection(face);
        return [1, 0, 2, 3, 4, 5][direction] ?? BlockBluestonePusher.FACING_UP;
    }

    pickedItem() { return 166; }

    hasBlockEntity() { return true; }

    createBlockEntity(world, x, y, z) {
        return new BlockEntityBluestonePusher(world, x, y, z);
    }

    isSolid() { return true; }

    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        return BlockBluestonePusher.getFacingData(
            BlockBluestonePusher.getFacingFromFace(face),
            false
        );
    }

    onBlockPlaced(world, x, y, z, face) {
        if (!world || face === null || face === undefined) return;
        if (typeof world.setBlockDataAt !== "function" || world.getBlockAt(x, y, z) !== this.id) {
            return;
        }
        const player = world.minecraft?.player;
        world.setBlockDataAt(x, y, z, this.getPlacementMetadata(
            world, x, y, z, face, player ? player.rotationYaw : 0
        ));
    }

    getFacing(world, x, y, z) {
        const data = world && typeof world.getBlockDataAt === "function"
            ? (world.getBlockDataAt(x, y, z) || 0)
            : 0;
        return BlockBluestonePusher.getFacingFromData(data);
    }

    isPowered(world, x, y, z) {
        const facing = this.getFacing(world, x, y, z);
        const [fx, fy, fz] = BlockBluestonePusher.getFacingVector(facing);
        const faces = [
            EnumBlockFace.TOP, EnumBlockFace.BOTTOM,
            EnumBlockFace.NORTH, EnumBlockFace.SOUTH,
            EnumBlockFace.WEST, EnumBlockFace.EAST
        ];

        for (const face of faces) {
            // The pushing face never powers the pusher.
            if (face.x === fx && face.y === fy && face.z === fz) continue;

            const nx = x + face.x;
            const ny = y + face.y;
            const nz = z + face.z;
            const blockId = world.getBlockAt(nx, ny, nz);
            if (blockId === undefined || blockId === null || blockId === -1) continue;

            const block = Block.getById(blockId);
            if (!block) continue;

            if (Block.getPowerFromNeighbor(world, nx, ny, nz, face.opposite(), x, y, z) > 0) return true;
        }

        return false;
    }

    getState(world, x, y, z) {
        const data = world.getBlockDataAt(x, y, z);
        return (data & 1) === 1 ? 1 : 0;
    }

    // Pushes the blocks in front of the pusher (in its facing direction).
    pushBlockOnFacing(world, x, y, z) {
        const facing = this.getFacing(world, x, y, z);
        const [dx, dy, dz] = BlockBluestonePusher.getFacingVector(facing);
        const startX = x + dx;
        const startY = y + dy;
        const startZ = z + dz;
        const targetId = world.getBlockAt(startX, startY, startZ);

        if (targetId === undefined || targetId === null || targetId === 0 || targetId === -1) {
            return true;
        }

        const MAX_PUSH_LIMIT = 16;
        const blocksToPush = [];
        let currX = startX;
        let currY = startY;
        let currZ = startZ;

        for (let i = 0; i < MAX_PUSH_LIMIT; i++) {
            const bId = world.getBlockAt(currX, currY, currZ);

            if (bId === undefined || bId === null || bId === 0 || bId === -1) {
                break;
            }

            const block = Block.getById(bId);
            if (block && block.unpushable) {
                return false;
            }

            const bData = world.getBlockDataAt(currX, currY, currZ) || 0;
            blocksToPush.push({ x: currX, y: currY, z: currZ, id: bId, data: bData });

            if (i === MAX_PUSH_LIMIT - 1) {
                const nextId = world.getBlockAt(currX + dx, currY + dy, currZ + dz);
                if (nextId !== 0 && nextId !== undefined && nextId !== null && nextId !== -1) {
                    return false;
                }
            }

            currX += dx;
            currY += dy;
            currZ += dz;
        }

        for (let i = blocksToPush.length - 1; i >= 0; i--) {
            const b = blocksToPush[i];
            const nextX = b.x + dx;
            const nextY = b.y + dy;
            const nextZ = b.z + dz;

            world.setBlockAt(nextX, nextY, nextZ, b.id);
            world.setBlockDataAt(nextX, nextY, nextZ, b.data);
            world.onBlockChanged(nextX, nextY, nextZ);
        }

        world.setBlockAt(startX, startY, startZ, 0);
        world.setBlockDataAt(startX, startY, startZ, 0);
        world.onBlockChanged(startX, startY, startZ);
        return true;
    }

    // Kept for anything that still calls the old name.
    pushBlockOnTop(world, x, y, z) {
        return this.pushBlockOnFacing(world, x, y, z);
    }

    updateState(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) return;

        const data = world.getBlockDataAt(x, y, z) || 0;
        const facing = BlockBluestonePusher.getFacingFromData(data);
        const [dx, dy, dz] = BlockBluestonePusher.getFacingVector(facing);
        const fx = x + dx;
        const fy = y + dy;
        const fz = z + dz;
        const isNowPowered = this.isPowered(world, x, y, z);
        const currentState = data & 1;

        if (isNowPowered && currentState === 0) {
            const pushed = this.pushBlockOnFacing(world, x, y, z);
            if (pushed) {
                world.setBlockDataAt(x, y, z, BlockBluestonePusher.getFacingData(facing, true));
                world.setBlockAt(fx, fy, fz, this.headBlockId);
                world.setBlockDataAt(fx, fy, fz, BlockBluestonePusher.getFacingData(facing, true));
                world.onBlockChanged(x, y, z);
                world.onBlockChanged(fx, fy, fz);
            }
        } else if (!isNowPowered && currentState === 1) {
            world.setBlockDataAt(x, y, z, BlockBluestonePusher.getFacingData(facing, false));
            if (world.getBlockAt(fx, fy, fz) === this.headBlockId) {
                world.setBlockAt(fx, fy, fz, 0);
                world.setBlockDataAt(fx, fy, fz, 0);
                world.onBlockChanged(fx, fy, fz);
            }
            world.onBlockChanged(x, y, z);
        }
    }

    resolveTextureData(data, x, y, z, world) {
        if (typeof data === "number" && Number.isFinite(data)) {
            return data;
        }
        if (world && typeof x === "number" && typeof world.getBlockDataAt === "function") {
            return world.getBlockDataAt(x, y, z) || 0;
        }
        return 0;
    }

    getTextureForFace(face, data, x, y, z, world) {
        const blockData = this.resolveTextureData(data, x, y, z, world);
        const facing = BlockBluestonePusher.getFacingFromData(blockData);
        const frontFace = BlockBluestonePusher.getFacingFace(facing);
        const extended = (blockData & 1) === 1;

        if (face === frontFace) {
            return extended ? 'cobblestone_frame_on' : 'oak_planks';
        } else if (face === frontFace.opposite()) {
            return 'cobblestone_frame';
        }
        return extended ? 'bluestonePusherOn' : 'bluestonePusherOff';
    }

    // Texture axes (right and up of the image) on each face. Used to turn
    // the side texture so its wooden head strip points to the front face.
    static getFaceTextureAxes(face) {
        switch (face) {
            case EnumBlockFace.TOP:    return { u: [1, 0, 0],  v: [0, 0, -1] };
            case EnumBlockFace.BOTTOM: return { u: [1, 0, 0],  v: [0, 0, -1] };
            case EnumBlockFace.NORTH:  return { u: [-1, 0, 0], v: [0, 1, 0] };
            case EnumBlockFace.SOUTH:  return { u: [1, 0, 0],  v: [0, 1, 0] };
            case EnumBlockFace.WEST:   return { u: [0, 0, 1],  v: [0, 1, 0] };
            case EnumBlockFace.EAST:   return { u: [0, 0, -1], v: [0, 1, 0] };
            default: return null;
        }
    }

    // Quarter turns to make the top of the side texture point along the
    // facing direction.
    static getSideRotation(face, facing) {
        const axes = BlockBluestonePusher.getFaceTextureAxes(face);
        if (!axes) return 0;
        const [fx, fy, fz] = BlockBluestonePusher.getFacingVector(facing);
        const dotU = fx * axes.u[0] + fy * axes.u[1] + fz * axes.u[2];
        const dotV = fx * axes.v[0] + fy * axes.v[1] + fz * axes.v[2];
        if (dotV > 0.5) return 0;
        if (dotV < -0.5) return 2;
        if (dotU > 0.5) return 3;
        if (dotU < -0.5) return 1;
        return 0;
    }

    getRotationForFace(face, data, x, y, z, world) {
        const blockData = this.resolveTextureData(data, x, y, z, world);
        const facing = BlockBluestonePusher.getFacingFromData(blockData);
        const frontFace = BlockBluestonePusher.getFacingFace(facing);
        if (face === frontFace || face === frontFace.opposite()) {
            return 0;
        }
        return BlockBluestonePusher.getSideRotation(face, facing);
    }

    onBlockAdded(world, x, y, z) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onBlockRemoved(world, x, y, z) {
        const facing = this.getFacing(world, x, y, z);
        const [dx, dy, dz] = BlockBluestonePusher.getFacingVector(facing);
        const fx = x + dx;
        const fy = y + dy;
        const fz = z + dz;
        if (world.getBlockAt(fx, fy, fz) === this.headBlockId) {
            world.setBlockAt(fx, fy, fz, 0);
            world.setBlockDataAt(fx, fy, fz, 0);
            world.onBlockChanged(fx, fy, fz);
        }
    }

    onNeighborBlockChange(world, x, y, z) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onBlockTick(world, x, y, z) {
        this.updateState(world, x, y, z);
    }
}
