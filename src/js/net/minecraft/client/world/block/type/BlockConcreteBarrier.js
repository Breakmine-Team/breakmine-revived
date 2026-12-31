import Block from "../Block.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

const PIXEL = 1 / 16;
const CENTRE = 0.5;
const SPLIT_X = 8;
const EDGE_EPSILON = 1e-6;

const RECESS_PX = 0.1 / PIXEL;

const FACING_NORTH = 2;
const FACING_SOUTH = 3;
const FACING_WEST = 4;
const FACING_EAST = 5;

const MODEL = [
    {box: [0, 0, 3, 16, 4, 13]},
    {box: [0, 4, 6, 16, 16, 10]},
    {box: [0, 4, 4, 16, 11, 7], tilt: 17.5, pivot: [0, 4, 4]},
    {box: [0, 4, 9, 16, 11, 12], tilt: -17.5, pivot: [0, 4, 12]}
];

const SPLIT = MODEL.map((entry) => [splitEntry(entry, false, false), splitEntry(entry, true, false)]);

const END_STEPS = [[-1, 0], [0, 1], [1, 0], [0, -1]];

const ARMS = [
    {dx: 0, dz: -1, quarters: 3},
    {dx: 0, dz: 1, quarters: 1},
    {dx: 1, dz: 0, quarters: 2},
    {dx: -1, dz: 0, quarters: 0}
];

function splitEntry(entry, second, recess) {
    const [x0, y0, z0, x1, y1, z1] = entry.box;

    let minX = second ? Math.max(x0, SPLIT_X) : x0;
    let maxX = second ? x1 : Math.min(x1, SPLIT_X);

    if (recess && entry.tilt) {
        if (second) {
            maxX -= RECESS_PX;
        } else {
            minX += RECESS_PX;
        }
    }

    const half = {box: [minX, y0, z0, maxX, y1, z1]};

    if (entry.tilt) {
        half.tilt = entry.tilt;
        half.pivot = entry.pivot;
    }

    return half;
}

function bodyEntries(recessStart, recessEnd, keepStart, keepEnd) {
    const entries = [];

    for (const halves of SPLIT) {
        if (keepStart) {
            entries.push(splitEntry(halves[0], false, recessStart));
        }
        if (keepEnd) {
            entries.push(splitEntry(halves[1], true, recessEnd));
        }
    }

    return entries;
}

const ARM_ENTRIES = SPLIT.map((halves) => halves[0]);

export default class BlockConcreteBarrier extends Block {

    static TEXTURE = 'pavement_light';

    static BOXES = MODEL;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Concrete Barrier";
        this.hardness = 3.0;
        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;

        this.rotationType = Block.ROTATION_HORIZONTAL;

        this.multipart = true;
        this.noFaceCull = true;
    }

    getPreferredToolType() {
        return 'pickaxe';
    }

    getTextureForFace() {
        return BlockConcreteBarrier.TEXTURE;
    }

    getAmbientOcclusion() {
        return true;
    }

    canCastAmbientOcclusion() {
        return false;
    }

    static getQuarters(facing) {
        switch (facing) {
            case FACING_EAST:
                return 3;
            case FACING_SOUTH:
                return 2;
            case FACING_WEST:
                return 1;
            default:
                return 0;
        }
    }

    static runsAlongX(facing) {
        return facing !== FACING_EAST && facing !== FACING_WEST;
    }

    static turnXZ(x, z, quarters) {
        if (quarters === 0) {
            return [x, z];
        }

        const radians = quarters * Math.PI / 2;
        const cos = Math.round(Math.cos(radians));
        const sin = Math.round(Math.sin(radians));
        const dx = x - CENTRE;
        const dz = z - CENTRE;

        return [
            CENTRE + dx * cos + dz * sin,
            CENTRE - dx * sin + dz * cos
        ];
    }

    static turnTilt(tilt, quarters) {
        switch (((quarters % 4) + 4) % 4) {
            case 1:
                return {z: -tilt};
            case 2:
                return {x: -tilt};
            case 3:
                return {z: tilt};
            default:
                return {x: tilt};
        }
    }

    static orientBox(entry, quarters) {
        const [x0, y0, z0, x1, y1, z1] = entry.box;

        const corners = [
            [x0, y0, z0], [x1, y0, z0], [x0, y1, z0], [x1, y1, z0],
            [x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1]
        ].map(([x, y, z]) => {
            const [turnedX, turnedZ] = BlockConcreteBarrier.turnXZ(x * PIXEL, z * PIXEL, quarters);
            return [turnedX, y * PIXEL, turnedZ];
        });

        const xs = corners.map((corner) => corner[0]);
        const ys = corners.map((corner) => corner[1]);
        const zs = corners.map((corner) => corner[2]);

        const bbox = new BoundingBox(
            Math.min(...xs), Math.min(...ys), Math.min(...zs),
            Math.max(...xs), Math.max(...ys), Math.max(...zs)
        );

        if (entry.tilt) {
            const pivot = entry.pivot;
            const [pivotX, pivotZ] = BlockConcreteBarrier.turnXZ(pivot[0] * PIXEL, pivot[2] * PIXEL, quarters);

            bbox.rotation = BlockConcreteBarrier.turnTilt(entry.tilt, quarters);
            bbox.pivot = [pivotX, pivot[1] * PIXEL, pivotZ];
        }

        return bbox;
    }

    static isBarrierAt(world, x, y, z) {
        if (!world || typeof world.getBlockAt !== "function") {
            return false;
        }

        return Block.getById(world.getBlockAt(x, y, z)) instanceof BlockConcreteBarrier;
    }

    static openEnds(world, x, y, z, quarters) {
        const [stepX, stepZ] = END_STEPS[quarters];

        return {
            start: !BlockConcreteBarrier.isBarrierAt(world, x + stepX, y, z + stepZ),
            end: !BlockConcreteBarrier.isBarrierAt(world, x - stepX, y, z - stepZ)
        };
    }

    static nearFace(arm, box) {
        if (arm.dz < 0) {
            return box.minZ;
        }
        if (arm.dz > 0) {
            return box.maxZ;
        }
        return arm.dx < 0 ? box.minX : box.maxX;
    }

    static clipArm(bbox, limit, arm) {
        if (arm.dz < 0) {
            bbox.maxZ = Math.min(bbox.maxZ, limit);
        } else if (arm.dz > 0) {
            bbox.minZ = Math.max(bbox.minZ, limit);
        } else if (arm.dx < 0) {
            bbox.maxX = Math.min(bbox.maxX, limit);
        } else {
            bbox.minX = Math.max(bbox.minX, limit);
        }

        return bbox.maxX - bbox.minX > EDGE_EPSILON
            && bbox.maxZ - bbox.minZ > EDGE_EPSILON;
    }

    static neighbourArms(world, x, y, z) {
        if (!world || typeof world.getBlockAt !== "function") {
            return [];
        }

        return ARMS.filter((arm) => BlockConcreteBarrier.isBarrierAt(world, x + arm.dx, y, z + arm.dz));
    }

    static cornerArm(world, x, y, z, facing) {
        const arms = BlockConcreteBarrier.neighbourArms(world, x, y, z);
        if (arms.length !== 1) {
            return null;
        }

        const arm = arms[0];
        const nx = x + arm.dx;
        const nz = z + arm.dz;
        const neighbourFacing = (world.getBlockDataAt(nx, y, nz) | 0);

        if (BlockConcreteBarrier.runsAlongX(neighbourFacing) === BlockConcreteBarrier.runsAlongX(facing)) {
            return null;
        }

        if (BlockConcreteBarrier.neighbourArms(world, nx, y, nz).length !== 1) {
            return null;
        }

        return arm;
    }

    static refreshAround(world, x, y, z) {
        if (!world || typeof world.onBlockChanged !== "function") {
            return;
        }

        world.onBlockChanged(x, y, z);
        world.onBlockChanged(x - 1, y, z);
        world.onBlockChanged(x + 1, y, z);
        world.onBlockChanged(x, y, z - 1);
        world.onBlockChanged(x, y, z + 1);
    }

    onBlockPlaced(world, x, y, z, face) {
        super.onBlockPlaced(world, x, y, z, face);
        BlockConcreteBarrier.refreshAround(world, x, y, z);
    }

    onBlockRemoved(world, x, y, z) {
        BlockConcreteBarrier.refreshAround(world, x, y, z);
    }

    getMultipart(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : FACING_NORTH;
        const facing = (data | 0) >= FACING_NORTH && (data | 0) <= FACING_EAST ? (data | 0) : FACING_NORTH;
        const quarters = BlockConcreteBarrier.getQuarters(facing);

        const parts = [];
        const runAlongX = BlockConcreteBarrier.runsAlongX(facing);
        const open = BlockConcreteBarrier.openEnds(world, x, y, z, quarters);
        const corner = BlockConcreteBarrier.cornerArm(world, x, y, z, facing);

        let keepStart = true;
        let keepEnd = true;
        if (corner !== null) {
            const [stepX, stepZ] = END_STEPS[quarters];
            const acrossRun = (corner.dx !== 0) !== runAlongX;
            const cornerAtStart = stepX === corner.dx && stepZ === corner.dz;

            if (acrossRun || cornerAtStart) {
                keepEnd = false;
            } else {
                keepStart = false;
            }
        }

        for (const entry of bodyEntries(open.start, open.end, keepStart, keepEnd)) {
            parts.push(["block", this.id, BlockConcreteBarrier.orientBox(entry, quarters)]);
        }

        if (!world || typeof world.getBlockAt !== "function") {
            return parts;
        }

        for (const arm of ARMS) {
            if ((arm.dx !== 0) === runAlongX) {
                continue;
            }

            const nx = x + arm.dx;
            const nz = z + arm.dz;

            if (!BlockConcreteBarrier.isBarrierAt(world, nx, y, nz)) {
                continue;
            }

            const neighbourFacing = (world.getBlockDataAt(nx, y, nz) | 0);
            if (BlockConcreteBarrier.runsAlongX(neighbourFacing) === runAlongX) {
                continue;
            }

            const flatLimits = MODEL.map((entry) => BlockConcreteBarrier.nearFace(arm, BlockConcreteBarrier.orientBox(entry, quarters)));
            const panelLimits = [flatLimits[2], flatLimits[3]];
            const panelLimit = arm.dz < 0 || arm.dx < 0
                ? Math.min(...panelLimits)
                : Math.max(...panelLimits);

            const armParts = [];
            for (let i = 0; i < ARM_ENTRIES.length; i++) {
                const entry = ARM_ENTRIES[i];
                const bbox = BlockConcreteBarrier.orientBox(entry, arm.quarters);
                const limit = entry.tilt ? panelLimit : flatLimits[i];

                if (!BlockConcreteBarrier.clipArm(bbox, limit, arm)) {
                    continue;
                }

                armParts.push(bbox);
            }

            for (const bbox of armParts) {
                parts.push(["block", this.id, bbox]);
            }
        }

        return parts;
    }
}
