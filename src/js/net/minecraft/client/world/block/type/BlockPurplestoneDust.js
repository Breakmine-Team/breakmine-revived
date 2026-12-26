import BlockBluestoneDust from "./BlockBluestoneDust.js";
import BlockEntityPurplestoneDust from "../entity/BlockEntityPurplestoneDust.js";
import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import { BlockRegistry } from "../BlockRegistry.js";

const MAX_POWER = 15;

const MAX_RUN = 25;

const MAX_NETWORK = 1024;

const NEIGHBOR_FACES = new Map([
    ["1,0,0", EnumBlockFace.WEST],
    ["-1,0,0", EnumBlockFace.EAST],
    ["0,0,1", EnumBlockFace.NORTH],
    ["0,0,-1", EnumBlockFace.SOUTH],
    ["0,-1,0", EnumBlockFace.TOP],
    ["0,1,0", EnumBlockFace.BOTTOM],
]);

export default class BlockPurplestoneDust extends BlockBluestoneDust {

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Purplestone Dust";
        this.texturePrefix = 'purplestoneDust';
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

    calculatePower(world, x, y, z) {
        const startKey = `${x},${y},${z}`;
        const seen = new Set([startKey]);
        const queue = [[x, y, z, 0]];
        let head = 0;

        let best = 0;

        while (head < queue.length) {
            const [cx, cy, cz, hops] = queue[head++];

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

                if (block.isPurplestone) {
                    if (!this.canConductTo(world, cx, cy, cz, dx, dy, dz)) continue;
                    seen.add(key);
                    queue.push([nx, ny, nz, hops + 1]);
                    continue;
                }

                if (this._isBluestoneWire(block)) {
                    if (!this.canReadFrom(world, cx, cy, cz, dx, dy, dz)) continue;
                    best = Math.max(best, this.getPower(world, nx, ny, nz));
                    continue;
                }

                const face = NEIGHBOR_FACES.get(`${dx},${dy},${dz}`);
                best = Math.max(best, Block.getPowerFromNeighbor(world, nx, ny, nz, face, cx, cy, cz));
            }
        }

        return Math.max(0, best);
    }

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
