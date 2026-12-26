import Block from "../Block.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import ItemEntity from "../../../entity/ItemEntity.js";

const PIXEL = 1 / 16;

const RAIL_HEIGHT = PIXEL;

const SLOPE_HALF = Math.SQRT1_2;

const FLAT_BOX = new BoundingBox(0, 0, 0, 1, RAIL_HEIGHT, 1);

const FLAT_SELECTION_BOX = new BoundingBox(0, 0, 0, 1, 2 * PIXEL, 1);
const SLOPE_SELECTION_BOX = new BoundingBox(0, 0.5 - PIXEL, 0, 1, 0.5 + PIXEL, 1);

const SLOPE_Z_BOX = new BoundingBox(
    0, 0.5 - PIXEL / 2, 0.5 - SLOPE_HALF,
    1, 0.5 + PIXEL / 2, 0.5 + SLOPE_HALF
);
const SLOPE_X_BOX = new BoundingBox(
    0.5 - SLOPE_HALF, 0.5 - PIXEL / 2, 0,
    0.5 + SLOPE_HALF, 0.5 + PIXEL / 2, 1
);

const CENTER = [0.5, 0.5, 0.5];
const TOP_ONLY = ["top"];

const FULL_TILE = {minU: 0, maxU: 1, minV: 0, maxV: 1};

const TURNED_TILE = {top: 1};

const DIRECTIONS = [
    {dx: 0, dz: -1},   
    {dx: 0, dz: 1},    
    {dx: -1, dz: 0},   
    {dx: 1, dz: 0}     
];

const SHAPES = [
    {kind: "straight", axis: "z", selection: FLAT_SELECTION_BOX},
    {kind: "straight", axis: "x", selection: FLAT_SELECTION_BOX},
    {kind: "slope", axis: "z", up: 1, selection: SLOPE_SELECTION_BOX},     
    {kind: "slope", axis: "z", up: -1, selection: SLOPE_SELECTION_BOX},    
    {kind: "slope", axis: "x", up: 1, selection: SLOPE_SELECTION_BOX},     
    {kind: "slope", axis: "x", up: -1, selection: SLOPE_SELECTION_BOX},    
    {kind: "corner", x: 1, z: -1, selection: FLAT_SELECTION_BOX},         
    {kind: "corner", x: -1, z: -1, selection: FLAT_SELECTION_BOX},        
    {kind: "corner", x: 1, z: 1, selection: FLAT_SELECTION_BOX},          
    {kind: "corner", x: -1, z: 1, selection: FLAT_SELECTION_BOX}          
];

const SHAPE_RENDERING = [
    {texture: "rail", bbox: FLAT_BOX},
    {texture: "rail", bbox: FLAT_BOX, rotation: [0, 90, 0]},
    {texture: "rail", bbox: SLOPE_Z_BOX, rotation: [-45, 0, 0], uv: FULL_TILE},
    {texture: "rail", bbox: SLOPE_Z_BOX, rotation: [45, 0, 0], uv: FULL_TILE},
    {texture: "rail", bbox: SLOPE_X_BOX, rotation: [0, 0, 45], uv: FULL_TILE, uvRotation: TURNED_TILE},
    {texture: "rail", bbox: SLOPE_X_BOX, rotation: [0, 0, -45], uv: FULL_TILE, uvRotation: TURNED_TILE},
    {texture: "rail_corner", bbox: FLAT_BOX, rotation: [0, 90, 0]},
    {texture: "rail_corner", bbox: FLAT_BOX, rotation: [0, 180, 0]},
    {texture: "rail_corner", bbox: FLAT_BOX},
    {texture: "rail_corner", bbox: FLAT_BOX, rotation: [0, 270, 0]}
];

export default class BlockRail extends Block {

    static SHAPE_STRAIGHT_NS = 0;
    static SHAPE_STRAIGHT_EW = 1;
    static SHAPE_ASCEND_SOUTH = 2;
    static SHAPE_ASCEND_NORTH = 3;
    static SHAPE_ASCEND_EAST = 4;
    static SHAPE_ASCEND_WEST = 5;
    static SHAPE_CORNER_NE = 6;
    static SHAPE_CORNER_NW = 7;
    static SHAPE_CORNER_SE = 8;
    static SHAPE_CORNER_SW = 9;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Rail";
        this.shiftDescription = "Minecarts roll along it";
        this.hardness = 0.3;
        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.BUILDING_BLOCKS;

        this.multipart = true;
        this.noFaceCull = true;
        this.boundingBox = FLAT_SELECTION_BOX;
    }

    getPreferredToolType() {
        return 'pickaxe';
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

    getAmbientOcclusion() {
        return false;
    }

    canCastAmbientOcclusion() {
        return false;
    }

    getCollisionBoundingBox(world, x, y, z) {
        return null;
    }

    usesMultipartShape() {
        return false;
    }

    getBoundingBox(world, x, y, z) {
        if (world === null || typeof world.getBlockDataAt !== "function") {
            return FLAT_SELECTION_BOX;
        }

        const shape = SHAPES[world.getBlockDataAt(x, y, z) & 15];
        return shape?.selection ?? FLAT_SELECTION_BOX;
    }

    getTextureForFace(face) {
        return "rail";
    }

    getMultipart(world, x, y, z) {
        let shape = BlockRail.SHAPE_STRAIGHT_NS;
        if (world !== null) {
            shape = world.getBlockDataAt(x, y, z) & 15;
        }

        const rendering = SHAPE_RENDERING[shape] ?? SHAPE_RENDERING[0];
        const part = {
            texture: rendering.texture,
            bbox: rendering.bbox,
            visibleFaces: TOP_ONLY
        };

        if (rendering.uv) {
            part.uv = rendering.uv;
        }
        if (rendering.uvRotation) {
            part.uvRotation = rendering.uvRotation;
        }
        if (rendering.rotation) {
            part.rotation = rendering.rotation;
            part.pivot = CENTER;
        }

        return [["texture", 0, part]];
    }

    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        const dirIndex = Math.floor((yaw * 4 / 360) + 0.5) & 3;
        return dirIndex % 2 === 0
            ? BlockRail.SHAPE_STRAIGHT_NS
            : BlockRail.SHAPE_STRAIGHT_EW;
    }

    onBlockPlaced(world, x, y, z, face) {
        if (!world || world.getBlockAt(x, y, z) !== this.id) {
            return;
        }

        const yaw = world.minecraft?.player?.rotationYaw ?? 0;
        world.setBlockDataAt(x, y, z, this.getPlacementMetadata(world, x, y, z, face, yaw));
        this.updateShape(world, x, y, z, true);
    }

    onBlockAdded(world, x, y, z) {
        this.updateShape(world, x, y, z, true);
    }

    onNeighborBlockChange(world, x, y, z) {
        const below = Block.getById(world.getBlockAt(x, y - 1, z));
        if (below === null || !below.isSolid()) {
            this.breakWithDrop(world, x, y, z);
            return;
        }

        this.updateShape(world, x, y, z, true);
    }

    static connectionsAt(world, x, y, z) {
        const level = [];
        let high = null;

        for (const dir of DIRECTIONS) {
            if (BlockRail.isRailAt(world, x + dir.dx, y, z + dir.dz)) {
                level.push(dir);
            } else if (BlockRail.isRailAt(world, x + dir.dx, y - 1, z + dir.dz)) {
                level.push(dir);
            } else if (high === null && BlockRail.isRailAt(world, x + dir.dx, y + 1, z + dir.dz)) {
                high = dir;
            }
        }

        return {level, high};
    }

    updateShape(world, x, y, z, notify) {
        if (!world || world.getBlockAt(x, y, z) !== this.id) {
            return;
        }

        const previous = world.getBlockDataAt(x, y, z) & 15;
        const shape = BlockRail.resolveShape(BlockRail.connectionsAt(world, x, y, z), previous);
        if (shape === previous) {
            return;
        }

        world.setBlockDataAt(x, y, z, shape);

        if (typeof world.onBlockChanged === "function") {
            world.onBlockChanged(x, y, z);
        }
        if (notify !== true) {
            return;
        }

        if (typeof world.notifyNeighborBlockChange === "function") {
            world.notifyNeighborBlockChange(x, y, z);
        }
    }

    static resolveShape(connections, previous) {
        if (connections.high !== null) {
            return BlockRail.ascendingShape(connections.high);
        }

        const level = connections.level;
        if (level.length === 2) {
            const [a, b] = level;
            if (a.dx === -b.dx && a.dz === -b.dz) {
                return a.dx !== 0
                    ? BlockRail.SHAPE_STRAIGHT_EW
                    : BlockRail.SHAPE_STRAIGHT_NS;
            }
            return BlockRail.cornerShape(a, b);
        }

        if (level.length === 1) {
            return level[0].dx !== 0
                ? BlockRail.SHAPE_STRAIGHT_EW
                : BlockRail.SHAPE_STRAIGHT_NS;
        }

        if (level.length > 2) {
            const shape = SHAPES[previous];
            return shape?.axis === "x"
                ? BlockRail.SHAPE_STRAIGHT_EW
                : BlockRail.SHAPE_STRAIGHT_NS;
        }

        const current = SHAPES[previous];
        return current?.axis === "x"
            ? BlockRail.SHAPE_STRAIGHT_EW
            : BlockRail.SHAPE_STRAIGHT_NS;
    }

    static ascendingShape(dir) {
        switch (dir.dz) {
            case 1: return BlockRail.SHAPE_ASCEND_SOUTH;
            case -1: return BlockRail.SHAPE_ASCEND_NORTH;
            default: break;
        }
        return dir.dx === 1
            ? BlockRail.SHAPE_ASCEND_EAST
            : BlockRail.SHAPE_ASCEND_WEST;
    }

    static cornerShape(a, b) {
        const east = a.dx === 1 || b.dx === 1;
        const south = a.dz === 1 || b.dz === 1;

        if (east) {
            return south ? BlockRail.SHAPE_CORNER_SE : BlockRail.SHAPE_CORNER_NE;
        }
        return south ? BlockRail.SHAPE_CORNER_SW : BlockRail.SHAPE_CORNER_NW;
    }

    static isRailAt(world, x, y, z) {
        return Block.getById(world.getBlockAt(x, y, z)) instanceof BlockRail;
    }

    static getShapeAt(world, x, y, z) {
        const block = Block.getById(world.getBlockAt(x, y, z));
        if (!(block instanceof BlockRail)) {
            return null;
        }
        return {
            shape: world.getBlockDataAt(x, y, z) & 15,
            info: SHAPES[world.getBlockDataAt(x, y, z) & 15] ?? SHAPES[0]
        };
    }

    static findRailUnder(world, entity) {
        const x = Math.floor(entity.x);
        const z = Math.floor(entity.z);
        const baseY = Math.floor(entity.y + 0.01);

        for (const y of [baseY, baseY - 1]) {
            const rail = BlockRail.getShapeAt(world, x, y, z);
            if (rail !== null) {
                return {x, y, z, shape: rail.shape, info: rail.info};
            }
        }
        return null;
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
}
