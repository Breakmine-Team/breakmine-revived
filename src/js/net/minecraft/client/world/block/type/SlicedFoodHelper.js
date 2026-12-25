import BoundingBox from "../../../../util/BoundingBox.js";

// Bread and cheese blocks can be sliced 8 times. Each slice removes 2 pixels
// from the side that was cut, so the shape shrinks from that side only.
export const SLICE_COUNT = 8;
export const SLICE_THICKNESS = 2 / 16;

// Direction numbers match Block.faceDirection:
// 0 bottom, 1 top, 2 north, 3 south, 4 west, 5 east.
export function faceToDirection(face) {
    if (typeof face === 'number') {
        return face >= 0 && face <= 5 ? face : 2;
    }
    if (!face) {
        return 2;
    }
    if (face.y === -1) return 0;
    if (face.y === 1) return 1;
    if (face.z === -1) return 2;
    if (face.z === 1) return 3;
    if (face.x === -1) return 4;
    if (face.x === 1) return 5;
    return 2;
}

export function getTotalSlices(world, x, y, z) {
    const data = world && typeof world.getBlockDataAt === 'function'
        ? world.getBlockDataAt(x, y, z)
        : 0;
    return data & 7;
}

export function getSliceCuts(world, x, y, z) {
    const total = getTotalSlices(world, x, y, z);
    const cuts = [0, 0, 0, 0, 0, 0];
    const entity = world && typeof world.getBlockEntity === 'function'
        ? world.getBlockEntity(x, y, z)
        : null;

    if (entity && Array.isArray(entity.cuts)) {
        let sum = 0;
        for (let i = 0; i < 6; i++) {
            cuts[i] = Math.max(0, entity.cuts[i] | 0);
            sum += cuts[i];
        }
        // Other players receive only the total cut count from the server.
        // Put any cuts they do not know about on the north side.
        while (sum < total) {
            cuts[2]++;
            sum++;
        }
        return cuts;
    }

    cuts[2] = total;
    return cuts;
}

export function getSliceBoundingBox(world, x, y, z) {
    const cuts = getSliceCuts(world, x, y, z);
    const t = SLICE_THICKNESS;
    const minX = cuts[4] * t;
    const maxX = 1 - cuts[5] * t;
    const minY = cuts[0] * t;
    const maxY = 1 - cuts[1] * t;
    const minZ = cuts[2] * t;
    const maxZ = 1 - cuts[3] * t;
    return new BoundingBox(minX, minY, minZ, maxX, maxY, maxZ);
}

export function sliceSlicedFood(block, world, x, y, z, face, options = {}) {
    if (!world) {
        return false;
    }

    const total = getTotalSlices(world, x, y, z);
    if (total >= SLICE_COUNT) {
        return false;
    }

    const direction = faceToDirection(face);
    const entity = typeof world.getBlockEntity === 'function'
        ? world.getBlockEntity(x, y, z)
        : null;

    if (entity && Array.isArray(entity.cuts)) {
        let sum = 0;
        for (let i = 0; i < 6; i++) {
            entity.cuts[i] = Math.max(0, entity.cuts[i] | 0);
            sum += entity.cuts[i];
        }
        while (sum < total) {
            entity.cuts[2]++;
            sum++;
        }
        entity.cuts[direction] = Math.max(0, entity.cuts[direction] | 0) + 1;
        if (typeof entity.markDirty === 'function') {
            entity.markDirty();
        }
    }

    const next = total + 1;
    if (next >= SLICE_COUNT) {
        world.setBlockAt(x, y, z, 0, 0);
    } else {
        if (typeof world.setBlockDataAt === 'function') {
            world.setBlockDataAt(x, y, z, next);
        }
        const worldMinecraft = world.minecraft;
        if (worldMinecraft?.worldRenderer && typeof world.onBlockChanged === 'function') {
            world.onBlockChanged(x, y, z);
        }
    }

    const minecraft = world.minecraft;
    if (minecraft?.player) {
        if (options.itemId && !minecraft.player.creative
            && typeof minecraft.player.inventory?.addItem === 'function') {
            minecraft.player.inventory.addItem(options.itemId, 1);
        }
        if (typeof minecraft.player.swingArm === 'function') {
            minecraft.player.swingArm();
        }
    }
    if (typeof minecraft?.soundManager?.playSound === 'function') {
        minecraft.soundManager.playSound(
            options.sound || 'step.cloth',
            x + 0.5, y + 0.5, z + 0.5, 1.0, 1.0
        );
    }

    return true;
}
