import Block from "../Block.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class BlockBluestoneLever extends Block {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Bluestone Lever";
        this.hardness = 0.5;
        this.isPowerSource = true;
        this.lever = true;
        this.noFaceCull = true;
        this.inventoryTab = EnumCreativeInventoryTab.NOTLISTED;

        this.renderInside = [
            ["block", 179, new BoundingBox(0, 0, 0, 1, 1 / 16, 1)]
        ];
    }

    getDrop(world, x, y, z) {
        return [BlockRegistry.ITEM_BLUESTONE_LEVER_PLACER.getId(), 1];
    }

    isPowered(world, x, y, z) {
        return ((world.getBlockDataAt(x, y, z) || 0) & 1) === 1;
    }

    getPower(world, x, y, z, neighborFace) {
        return this.isPowered(world, x, y, z) ? 15 : 0;
    }

    static getMountedFace(data) {
        return ((data || 0) >> 1) & 7;
    }

    static getMountedFaceFromClickedFace(face) {
        if (face.y === -1) return 1; 
        if (face.y === 1) return 0;  
        if (face.z === -1) return 3; 
        if (face.z === 1) return 2;  
        if (face.x === -1) return 5; 
        if (face.x === 1) return 4;  
        return 0;
    }

    _scheduleNeighbors(world, x, y, z) {
        const neighbors = [
            [x + 1, y, z],
            [x - 1, y, z],
            [x, y, z + 1],
            [x, y, z - 1],
            [x, y - 1, z],
            [x, y + 1, z],
        ];
        const offsets = [
            [1, 0, 0], [-1, 0, 0],
            [0, 0, 1], [0, 0, -1],
            [0, 1, 0], [0, -1, 0],
        ];
        for (const [nx, ny, nz] of neighbors) {
            world.scheduleBlockTick(nx, ny, nz, 1);
            if (Block.isPowerConductor(Block.getById(world.getBlockAt(nx, ny, nz)))) {
                for (const [dx, dy, dz] of offsets) {
                    const tx = nx + dx;
                    const ty = ny + dy;
                    const tz = nz + dz;
                    if (tx === x && ty === y && tz === z) continue;
                    world.scheduleBlockTick(tx, ty, tz, 1);
                }
            }
        }
    }

    onBlockAdded(world, x, y, z) {
        this._scheduleNeighbors(world, x, y, z);
    }

    onBlockRemoved(world, x, y, z) {
        this._scheduleNeighbors(world, x, y, z);
    }

    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        const faceData = [1, 0, 3, 2, 5, 4][face] ?? 0;
        return faceData << 1;
    }

    onBlockPlaced(world, x, y, z, face) {
        if (face == null) {
            return;
        }
        const data = world.getBlockDataAt(x, y, z) || 0;
        const faceData = BlockBluestoneLever.getMountedFaceFromClickedFace(face);
        world.setBlockDataAt(x, y, z, (data & 1) | (faceData << 1));
    }

    onMouseButton(world, x, y, z, button) {
        if (button === 2) {
            const data = world.getBlockDataAt(x, y, z) || 0;
            world.setBlockDataAt(x, y, z, (data & ~1) | (1 - (data & 1)));
            this._scheduleNeighbors(world, x, y, z);
            world.notifyNeighborBlockChange(x, y, z);
            const offsets = [
                [1, 0, 0], [-1, 0, 0],
                [0, 0, 1], [0, 0, -1],
                [0, 1, 0], [0, -1, 0],
            ];
            for (const [dx, dy, dz] of offsets) {
                world.notifyNeighborBlockChange(x + dx, y + dy, z + dz);
            }
            world.minecraft?.player?.swingArm?.();
            if (world.minecraft && world.minecraft.soundManager) {
                world.minecraft.soundManager.playGuiClick();
            }
            return true;
        }
        return false;
    }

    onRender(world, x, y, z, blockRenderer) {
        blockRenderer.renderLever(world, this, x, y, z);
        return true;
    }

    isSolid() { return false; }
    isTranslucent() { return false; }
    getAmbientOcclusion() { return false; }
    canCastAmbientOcclusion() { return false; }

    getTextureForFace(face, data, x, y, z, world) {
        return 'lever';
    }

    getBoundingBox(world, x, y, z) {
        const faceIndex = world ? BlockBluestoneLever.getMountedFace(world.getBlockDataAt(x, y, z)) : 0;
        switch (faceIndex) {
            case 1: 
                return new BoundingBox(0.25, 0.375, 0.3125, 0.75, 1, 0.6875);
            case 2: 
                return new BoundingBox(0.25, 0.3125, 0, 0.75, 0.6875, 0.625);
            case 3: 
                return new BoundingBox(0.25, 0.3125, 0.375, 0.75, 0.6875, 1);
            case 4: 
                return new BoundingBox(0, 0.25, 0.3125, 0.625, 0.75, 0.6875);
            case 5: 
                return new BoundingBox(0.375, 0.25, 0.3125, 1, 0.75, 0.6875);
            default: 
                return new BoundingBox(0.25, 0, 0.3125, 0.75, 0.625, 0.6875);
        }
    }
}
