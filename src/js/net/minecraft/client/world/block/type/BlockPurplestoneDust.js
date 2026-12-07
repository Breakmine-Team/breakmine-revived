import BlockBluestoneDust from "./BlockBluestoneDust.js";
import BlockEntityPurplestoneDust from "../entity/BlockEntityPurplestoneDust.js";
import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import { BlockRegistry } from "../BlockRegistry.js";

const MAX_POWER = 15;

// The run keeps its feed's strength, but only as far as this many blocks: the
// cell past the limit reads as unpowered even though the wire is connected.
const MAX_RUN = 25;

// A search over the whole connected run, so the cost stays bounded on absurd
// wire networks instead of locking up a tick.
const MAX_NETWORK = 1024;

// The face a neighbour sees of the wire it feeds, per offset.
const NEIGHBOR_FACES = new Map([
    ["1,0,0", EnumBlockFace.WEST],
    ["-1,0,0", EnumBlockFace.EAST],
    ["0,0,1", EnumBlockFace.NORTH],
    ["0,0,-1", EnumBlockFace.SOUTH],
    ["0,-1,0", EnumBlockFace.TOP],
    ["0,1,0", EnumBlockFace.BOTTOM],
]);

// Purplestone is bluestone dust that carries its charge without losing any of
// it. A wire takes the strongest non-purplestone feed anywhere on its connected
// run instead of one level less than the wire beside it, so a single source
// keeps all 15 levels to the end of the line.
//
// Neighbouring purplestone is never a feed, only a path: if it were, a run with
// no source attached would keep powering itself and could never be turned off.
export default class BlockPurplestoneDust extends BlockBluestoneDust {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Purplestone Dust";
        // Its own shape textures, generated from the bluestone ones in purple.
        this.texturePrefix = 'purplestoneDust';
        // No drop per wire hop.
        this.wirePowerLoss = 0;
        this.isPurplestone = true;
    }

    createBlockEntity(world, x, y, z) {
        return new BlockEntityPurplestoneDust(world, x, y, z);
    }

    getDrop(world, x, y, z) {
        return [BlockRegistry.ITEM_PURPLESTONE_DUST_PLACER.getId(), 1];
    }

    getMiddleClick() {
        return BlockRegistry.ITEM_PURPLESTONE_DUST_PLACER;
    }

    // Every feed keeps its own strength; only the run in between is lossless.
    // That is what stops the wire from amplifying a weak bluestone input while
    // still reaching full strength from a real source.
    //
    // Distance is measured in blocks from the feed, so the feed's own neighbour
    // is 1: cells up to 25 count, the 26th block onwards is dark.
    calculatePower(world, x, y, z) {
        const startKey = `${x},${y},${z}`;
        const seen = new Set([startKey]);
        const queue = [[x, y, z, 0]];
        let head = 0;

        let best = 0;

        while (head < queue.length) {
            const [cx, cy, cz, hops] = queue[head++];

            // Every feed reachable from this cell is at least hops + 1 away.
            if (hops + 1 > MAX_RUN) continue;

            for (const [dx, dy, dz] of this._neighborOffsets()) {
                const nx = cx + dx;
                const ny = cy + dy;
                const nz = cz + dz;
                const key = `${nx},${ny},${nz}`;
                if (seen.has(key) || seen.size > MAX_NETWORK) continue;

                const blockId = world.getBlockAt(nx, ny, nz);
                if (blockId === undefined || blockId === null || blockId === -1) continue;

                const block = Block.getById(blockId);
                if (!block) continue;

                // Another purplestone cell is part of this run, not a feed.
                if (block.isPurplestone) {
                    if (!this.canConductTo(world, cx, cy, cz, dx, dy, dz)) continue;
                    seen.add(key);
                    queue.push([nx, ny, nz, hops + 1]);
                    continue;
                }

                if (this._isBluestoneWire(block)) {
                    // Ordinary bluestone touched by the run still counts as a
                    // feed, at the strength it currently carries.
                    if (!this.canReadFrom(world, cx, cy, cz, dx, dy, dz)) continue;
                    best = Math.max(best, this.getPower(world, nx, ny, nz));
                    continue;
                }

                if (typeof block.getPower === 'function') {
                    const face = NEIGHBOR_FACES.get(`${dx},${dy},${dz}`);
                    best = Math.max(best, block.getPower(world, nx, ny, nz, face));
                } else if (block.isPowerSource) {
                    return MAX_POWER;
                }
            }
        }

        return Math.max(0, best);
    }

    // Same 0..15 ramp as bluestone, in violet instead of blue.
    getColor(world, x, y, z, face) {
        const power = (world && typeof x === 'number')
            ? this.getPower(world, x, y, z)
            : 0;
        const t = power / MAX_POWER;

        const min = { r: 0x20, g: 0x0C, b: 0x30 };
        const max = { r: 0xB4, g: 0x54, b: 0xFF };

        const r = Math.round(min.r + (max.r - min.r) * t);
        const g = Math.round(min.g + (max.g - min.g) * t);
        const b = Math.round(min.b + (max.b - min.b) * t);

        return (r << 16) | (g << 8) | b;
    }
}
