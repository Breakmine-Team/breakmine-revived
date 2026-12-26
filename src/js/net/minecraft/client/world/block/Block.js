import BlockRenderType from "../../../util/BlockRenderType.js";
import EnumBlockFace from "../../../util/EnumBlockFace.js";
import MovingObjectPosition from "../../../util/MovingObjectPosition.js";
import BoundingBox from "../../../util/BoundingBox.js";
import EnumCreativeInventoryTab from "../../gui/EnumCreativeInventoryTab.js";

export default class Block {

    static blocks = new Map();

    static sounds = {};

    // Selection ray for blocks that opt into setSelectionBoxFull: the whole
    // 1x1x1 cell is pickable even when the block is rendered as a smaller shape.
    static FULL_SELECTION_BOX = new BoundingBox(0.0, 0.0, 0.0, 1.0, 1.0, 1.0);

    static handHardnessMultiplier = 1.0;

    // Placement rotation modes: set this.rotationType in a block constructor
    // to get yaw-based facing metadata for free.
    static ROTATION_NONE = 0;
    static ROTATION_HORIZONTAL = 1;

    constructor(id, textureSlotId = id) {
        this.id = id;
        this.textureSlotId = textureSlotId;

        this.boundingBox = new BoundingBox(0.0, 0.0, 0.0, 1.0, 1.0, 1.0);

        this.sound = Block.sounds.stone;

        this.description = null;
        this.shiftDescription = null;

        this.setSelectionBoxFull = false;

        this.hardness = 1.0;

        // How heavy one block of this is, in kilograms. Contraption physics
        // adds these up, so every block weighs 1 kg unless it says otherwise.
        this.mass = 1.0;

        Block.blocks.set(id, this);

        this.path = false;
        this.noFaceCull = false;
        this.multipart = false;

        // Natural world terrain. An Assembler leaves these behind so a machine
        // parked on the ground does not take the ground with it.
        this.isTerrain = false;

        // Blocks whose mesh must be animated even when their current rotation
        // is zero. Their section mesh would otherwise be built as static and
        // never rebuilt when power reaches them from another subchunk.
        this.alwaysAnimated = false;

        this.renderInside = null;

        this.inventoryTab = EnumCreativeInventoryTab.MISC;

        this.mod = "Breakmine";

        this.hasBlockEntityFlag = false;

        this.rotationType = Block.ROTATION_NONE;

        this.hasBlockLabel = false;
    }

    hasBlockEntity() {
        return this.hasBlockEntityFlag;
    }

    createBlockEntity(world, x, y, z) {
        return null;
    }

    onBlockEntityLoaded(world, x, y, z, entity) {
    }

    onBlockEntityChanged(world, x, y, z, entity) {
        if (world && typeof world.onBlockChanged === "function") {
            world.onBlockChanged(x, y, z);
        }
    }

    onRender(world, x, y, z, blockRenderer) {
        return false;
    }

    isReplaceable(world, x, y, z) {
        return false;
    }

    handHardnessMultiplier() {
        return 1.0;
    }

    getPreferredToolType() {
        return null;
    }

    setHardness(hardness) {
        this.hardness = hardness;
        return this;
    }

    // How heavy this block is for contraption physics, in kilograms.
    setMass(mass) {
        this.mass = Number.isFinite(mass) && mass > 0.0 ? mass : 1.0;
        return this;
    }

    getHardness() {
        return this.hardness;
    }

    getDescription() {
        return this.description ?? "Unnamed Block";
    }

    getShiftDescription() {
        return this.shiftDescription ?? null;
    }

    setShiftDescription(shiftDescription) {
        this.shiftDescription = shiftDescription;
        return this;
    }

    getDrop(world, x, y, z) {
        return [this.id, 1];
    }

    static normalizeDrops(drop) {
        if (!Array.isArray(drop) || drop.length === 0) {
            return [];
        }

        if (typeof drop[0] === 'number') {
            return drop.length >= 2 && drop[1] > 0 ? [[drop[0], drop[1]]] : [];
        }

        const drops = [];
        for (const entry of drop) {
            if (Array.isArray(entry) && typeof entry[0] === 'number' && entry[1] > 0) {
                drops.push([entry[0], entry[1]]);
            }
        }
        return drops;
    }

    getMultipart(world, x, y, z) {
        return null;
    }

    getRotatingMultipart(world, x, y, z) {
        return null;
    }

    getStaticMultipart(world, x, y, z) {
        return null;
    }

    getRotatingGroups(world, x, y, z) {
        return null;
    }

    usesMultipartShape() {
        return true;
    }

    getModel() {
        return null;
    }

    getId() {
        return this.id;
    }

    getRenderType() {
        return BlockRenderType.BLOCK;
    }

    getParticleTextureFace() {
        return EnumBlockFace.TOP;
    }

    getTextureForFace(face, data, x, y, z, world) {
        return 'missing';
    }

    // Text drawn on a face of this block by the sign text renderer. Blocks that
    // return null here never get a label mesh.
    getBlockLabel(world, x, y, z) {
        return null;
    }

    getRotationForFace(face, data, x, y, z, world) {
        return 0;
    }

    static FLIP_NONE = 0;
    static FLIP_U = 1;
    static FLIP_V = 2;
    static FLIP_BOTH = 3;

    // Return a bitmask of Block.FLIP_* flags to mirror this face's UVs.
    getFlipForFace(face, data, x, y, z, world) {
        return Block.FLIP_NONE;
    }

    getRenderRotation(world, x, y, z, data, tick) {
        return 0;
    }

    doSlideFaceAnimate(face, x, y, z, world, tick) {
        return 0;
    }

    getTransparency() {
        return 0.0;
    }

    getAmbientOcclusion() {
        return true;
    }

    canCastAmbientOcclusion() {
        return true;
    }

    minimumToolLevel() {
        return null;
    }

    isItem() {
        return false;
    }
    
    onUse(world, x, y, z, itemstack, hitFace) {
    }

    shouldRenderFace(world, x, y, z, face, prefetchedTypeId) {
        let typeId = prefetchedTypeId !== undefined ? prefetchedTypeId : world.getBlockAtFace(x, y, z, face);
        if (typeId === 0) {
            return true;
        }

        let block = Block.getById(typeId);
        if (block === null) {
            return true;
        }
        return !block.occludesNeighborFace(world, x + face.x, y + face.y, z + face.z, face);
    }

    // Whether this block hides the touching face of the block next to it.
    // neighborFace is the face of that neighbor pointing into this block.
    // Direction-aware blocks such as partial snow layers override this.
    occludesNeighborFace(world, x, y, z, neighborFace) {
        return this.occludesNeighborFaces();
    }

    // Sound nearby players should hear when this block is used, or null when
    // using it is silent. The player who clicked hears it locally; the server
    // broadcasts the same sound to everyone else.
    getInteractSound(world, x, y, z) {
        return null;
    }

    getColor(world, x, y, z, face) {
        return 0xffffff;
    }

    // When true, the tint from getColor() only goes on the grayscale parts of
    // the block texture. Colored pixels keep their own color.
    tintExcludesColor() {
        return false;
    }

    getParticleColor(world, x, y, z) {
        return this.getColor(world, x, y, z, this.getParticleTextureFace());
    }

    pickedItem() {
        return this.id;
    }

    // The block picked by creative middle-click. Defaults to this block and
    // follows pickedItem() overrides (bed head -> bed item, pusher head, etc.).
    getMiddleClick() {
        const picked = this.pickedItem();
        return picked === this.id ? this : Block.getById(picked);
    }

    getLightValue(world, x, y, z) {
        return 0;
    }

    isSolid() {
        return true;
    }

    isHalf(world, x, y, z) {
        return false;
    }

    isTranslucent() {
        return false;
    }

    occludesNeighborFaces() {
        return !this.isTranslucent();
    }

    getOpacity(world, x, y, z, block) {
        return 1.0;
    }

    canInteract() {
        return true;
    }

    isLiquid() {
        return false;
    }

    isLava() {
        return false;
    }

    getSound() {
        return this.sound;
    }

    getBoundingBox(world, x, y, z) {
        return this.boundingBox;
    }

    getCollisionBoundingBox(world, x, y, z) {
        if (this.isSolid()) {
            return this.boundingBox;
        }
        return null;
    }

    getCollisionBoundingBoxFor(world, x, y, z, query) {
        return this.getCollisionBoundingBox(world, x, y, z);
    }

    onBlockAdded(world, x, y, z) {

    }

    onBlockPlaced(world, x, y, z, face) {
        if (this.rotationType === Block.ROTATION_NONE || !world) {
            return;
        }

        const player = world.minecraft?.player;
        if (!player || world.getBlockAt(x, y, z) !== this.id) {
            return;
        }

        world.setBlockDataAt(x, y, z, this.getPlacementMetadata(
            world, x, y, z, face, player.rotationYaw
        ));
    }

    getPlacementMetadata(world, x, y, z, face, yaw = 0) {
        if (this.rotationType === Block.ROTATION_HORIZONTAL) {
            const dirIndex = Math.floor((yaw * 4 / 360) + 0.5) & 3;
            return [2, 5, 3, 4][dirIndex];
        }

        return 0;
    }

    collisionRayTrace(world, x, y, z, start, end) {
        if (this.setSelectionBoxFull === true) {
            return this.raytraceBoundingBox(Block.FULL_SELECTION_BOX, x, y, z, start, end);
        }

        if (this.multipart && this.usesMultipartShape()) {
            let multipart = this.getMultipart(world, x, y, z);
            if (Array.isArray(multipart) && multipart.length > 0) {
                let closestHit = null;
                let closestDistance = Infinity;

                for (let part of multipart) {
                    let bbox = Block.getPartBoundingBox(part);
                    if (!bbox) continue;

                    let hit = this.raytraceBoundingBox(bbox, x, y, z, start, end);
                    if (hit) {
                        let distance = start.squareDistanceTo(hit.vector);
                        if (distance < closestDistance) {
                            closestDistance = distance;
                            closestHit = hit;
                        }
                    }
                }

                return closestHit;
            }
        }

        let bbox = this.getBoundingBox(world, x, y, z);
        if (!bbox) {
            return null;
        }
        return this.raytraceBoundingBox(bbox, x, y, z, start, end);
    }

    static getPartBoundingBox(part) {
        if (!Array.isArray(part)) {
            return null;
        }

        let data = part[2];
        if (!data) {
            return null;
        }

        if (typeof data.minX === "undefined" && typeof data.bbox !== "undefined") {
            data = data.bbox;
        }

        return typeof data.minX === "number" ? data : null;
    }

    raytraceBoundingBox(bbox, x, y, z, start, end) {
        start = start.addVector(-x, -y, -z);
        end = end.addVector(-x, -y, -z);

        let vec3 = start.getIntermediateWithXValue(end, bbox.minX);
        let vec31 = start.getIntermediateWithXValue(end, bbox.maxX);
        let vec32 = start.getIntermediateWithYValue(end, bbox.minY);
        let vec33 = start.getIntermediateWithYValue(end, bbox.maxY);
        let vec34 = start.getIntermediateWithZValue(end, bbox.minZ);
        let vec35 = start.getIntermediateWithZValue(end, bbox.maxZ);

        if (!this.isVecInsideYZBounds(vec3, bbox)) vec3 = null;
        if (!this.isVecInsideYZBounds(vec31, bbox)) vec31 = null;
        if (!this.isVecInsideXZBounds(vec32, bbox)) vec32 = null;
        if (!this.isVecInsideXZBounds(vec33, bbox)) vec33 = null;
        if (!this.isVecInsideXYBounds(vec34, bbox)) vec34 = null;
        if (!this.isVecInsideXYBounds(vec35, bbox)) vec35 = null;

        let vec36 = null;
        if (vec3 != null && (vec36 == null || start.squareDistanceTo(vec3) < start.squareDistanceTo(vec36))) vec36 = vec3;
        if (vec31 != null && (vec36 == null || start.squareDistanceTo(vec31) < start.squareDistanceTo(vec36))) vec36 = vec31;
        if (vec32 != null && (vec36 == null || start.squareDistanceTo(vec32) < start.squareDistanceTo(vec36))) vec36 = vec32;
        if (vec33 != null && (vec36 == null || start.squareDistanceTo(vec33) < start.squareDistanceTo(vec36))) vec36 = vec33;
        if (vec34 != null && (vec36 == null || start.squareDistanceTo(vec34) < start.squareDistanceTo(vec36))) vec36 = vec34;
        if (vec35 != null && (vec36 == null || start.squareDistanceTo(vec35) < start.squareDistanceTo(vec36))) vec36 = vec35;

        if (vec36 == null) return null;

        let face = null;
        if (vec36 === vec3) face = EnumBlockFace.WEST;
        else if (vec36 === vec31) face = EnumBlockFace.EAST;
        else if (vec36 === vec32) face = EnumBlockFace.BOTTOM;
        else if (vec36 === vec33) face = EnumBlockFace.TOP;
        else if (vec36 === vec34) face = EnumBlockFace.NORTH;
        else if (vec36 === vec35) face = EnumBlockFace.SOUTH;

        return new MovingObjectPosition(vec36.addVector(x, y, z), face, x, y, z);
    }

    
    isVecInsideYZBounds(point, bbox = null) {
        let bounds = bbox || this.boundingBox;
        return point == null ? false : point.y >= bounds.minY
            && point.y <= bounds.maxY
            && point.z >= bounds.minZ
            && point.z <= bounds.maxZ;
    }

    
    isVecInsideXZBounds(point, bbox = null) {
        let bounds = bbox || this.boundingBox;
        return point == null ? false : point.x >= bounds.minX
            && point.x <= bounds.maxX
            && point.z >= bounds.minZ
            && point.z <= bounds.maxZ;
    }

    
    isVecInsideXYBounds(point, bbox = null) {
        let bounds = bbox || this.boundingBox;
        return point == null ? false : point.x >= bounds.minX
            && point.x <= bounds.maxX
            && point.y >= bounds.minY
            && point.y <= bounds.maxY;
    }

    onMouseButton(world, x, y, z, button) {
        return false;
    }

    // Click face as a direction number: 0 bottom, 1 top, 2 north, 3 south,
    // 4 west, 5 east. Accepts a number or an EnumBlockFace.
    static faceDirection(face) {
        if (typeof face === "number") return face;
        if (!face) return 0;
        if (face.y === 1) return 1;
        if (face.y === -1) return 0;
        if (face.z === -1) return 2;
        if (face.z === 1) return 3;
        if (face.x === -1) return 4;
        if (face.x === 1) return 5;
        return 0;
    }

    // Collision boxes (in world coordinates) of `block` placed at x,y,z.
    // They use the placement metadata and the block's own shape, so a slab's
    // empty half or the gap under a stair does not count. A door bottom also
    // includes its top half in the cell above.
    static getPlacedCollisionBoxes(world, block, x, y, z, face, yaw = 0, dataOverride = null) {
        if (!block || !world) return [];

        const direction = Block.faceDirection(face);
        let data = 0;
        if (dataOverride !== null && dataOverride !== undefined) {
            data = dataOverride;
        } else if (typeof block.getPlacementMetadata === "function") {
            data = block.getPlacementMetadata(world, x, y, z, direction, yaw);
            if (typeof data !== "number" || !Number.isFinite(data)) {
                const directions = [EnumBlockFace.BOTTOM, EnumBlockFace.TOP, EnumBlockFace.NORTH, EnumBlockFace.SOUTH, EnumBlockFace.WEST, EnumBlockFace.EAST];
                data = block.getPlacementMetadata(world, x, y, z, directions[direction] ?? EnumBlockFace.TOP, yaw);
            }
            if (typeof data !== "number" || !Number.isFinite(data)) {
                data = 0;
            }
        }
        data &= 15;

        const cells = new Map();
        const key = (cx, cy, cz) => cx + "," + cy + "," + cz;
        cells.set(key(x, y, z), { x, y, z, id: block.id, data });

        if (block.id === block.doorBottomId && block.doorTopId !== undefined) {
            cells.set(key(x, y + 1, z), { x, y: y + 1, z, id: block.doorTopId, data });
        }

        const shapeWorld = Block.createShapeWorld(world, cells);
        const boxes = [];
        for (const cell of cells.values()) {
            Block.addCellCollisionBoxes(block, shapeWorld, cell, boxes);
        }
        return boxes;
    }

    // A light view of `world` that shows `cells` instead of the real blocks
    // there, so a block shape can read the metadata it is about to get.
    static createShapeWorld(world, cells) {
        const getCell = (x, y, z) => cells.get(x + "," + y + "," + z);
        const getBlockAt = (x, y, z) => {
            const cell = getCell(x, y, z);
            return cell ? cell.id : world.getBlockAt(x, y, z);
        };
        const getBlockDataAt = (x, y, z) => {
            const cell = getCell(x, y, z);
            return cell ? cell.data : world.getBlockDataAt(x, y, z);
        };
        const overrides = {
            getBlockAt,
            getBlockDataAt,
            getBlockAtFace: (x, y, z, face) => getBlockAt(x + face.x, y + face.y, z + face.z),
            isSolidBlockAt: (x, y, z) => {
                const id = getBlockAt(x, y, z);
                const other = id ? Block.getById(id) : null;
                return other !== null && !other.multipart && other.isSolid();
            }
        };
        return new Proxy(world, {
            get(target, prop) {
                if (Object.prototype.hasOwnProperty.call(overrides, prop)) {
                    return overrides[prop];
                }
                const value = target[prop];
                return typeof value === "function" ? value.bind(target) : value;
            }
        });
    }

    static addCellCollisionBoxes(block, world, cell, boxes) {
        const { x, y, z } = cell;
        const toWorld = (bb) => new BoundingBox(
            x + bb.minX, y + bb.minY, z + bb.minZ,
            x + bb.maxX, y + bb.maxY, z + bb.maxZ
        );

        if (block.multipart && block.usesMultipartShape()) {
            const multipart = block.getMultipart(world, x, y, z);
            if (Array.isArray(multipart) && multipart.length > 0) {
                for (const part of multipart) {
                    const bb = Block.getPartBoundingBox(part);
                    if (bb) boxes.push(toWorld(bb));
                }
                return;
            }
        }

        if (block.isLiquid()) return;

        const collision = typeof block.getCollisionBoundingBoxFor === "function"
            ? block.getCollisionBoundingBoxFor(world, x, y, z, null)
            : block.getCollisionBoundingBox(world, x, y, z);
        if (collision) {
            boxes.push(toWorld(collision));
            return;
        }

        if (block.isSolid()) {
            boxes.push(new BoundingBox(x, y, z, x + 1, y + 1, z + 1));
            return;
        }

        if (block.isHalf(world, x, y, z)) {
            boxes.push(new BoundingBox(x, y, z, x + 1, y + 0.5, z + 1));
        }
    }

    // A plain solid block can carry a signal from a source on one side to a
    // wire or device on the other side. Wires, devices and non-solid blocks
    // do not count as conductors.
    static isPowerConductor(block) {
        if (!block) return false;
        if (typeof block.isSolid !== "function" || !block.isSolid()) return false;
        if (typeof block.occludesNeighborFaces !== "function" || !block.occludesNeighborFaces()) return false;
        if (block.multipart || block.path || block.noFaceCull) return false;
        if (block.isPowerSource || block.isBluestoneConsumer) return false;
        if (block.isBluestoneDust || block.isBluestoneRod) return false;
        if (typeof block.getPower === "function") return false;
        return true;
    }

    // Power arriving at a conductor from its other neighbours, so one solid
    // block lets a signal pass through. The asking cell is skipped to avoid a
    // block feeding its own power back to itself.
    static getIndirectPower(world, x, y, z, originX, originY, originZ) {
        const offsets = [
            [1, 0, 0, EnumBlockFace.EAST],
            [-1, 0, 0, EnumBlockFace.WEST],
            [0, 0, 1, EnumBlockFace.SOUTH],
            [0, 0, -1, EnumBlockFace.NORTH],
            [0, 1, 0, EnumBlockFace.TOP],
            [0, -1, 0, EnumBlockFace.BOTTOM]
        ];
        let best = 0;
        for (const [dx, dy, dz, face] of offsets) {
            const nx = x + dx;
            const ny = y + dy;
            const nz = z + dz;
            if (nx === originX && ny === originY && nz === originZ) continue;
            const id = world.getBlockAt(nx, ny, nz);
            if (id === undefined || id === null || id === -1 || id === 0) continue;
            const block = Block.getById(id);
            if (!block) continue;
            if (typeof block.getPower === "function") {
                const p = block.getPower(world, nx, ny, nz, face.opposite()) || 0;
                if (p > best) best = p;
            } else if (block.isPowerSource) {
                return 15;
            }
        }
        return best;
    }

    // Power from the neighbour cell at x,y,z. A plain solid neighbour passes
    // the strongest power from its other sides through itself.
    static getPowerFromNeighbor(world, x, y, z, neighborFace, originX, originY, originZ) {
        const id = world.getBlockAt(x, y, z);
        if (id === undefined || id === null || id === -1 || id === 0) return 0;
        const block = Block.getById(id);
        if (!block) return 0;
        if (typeof block.getPower === "function") {
            return block.getPower(world, x, y, z, neighborFace) || 0;
        }
        if (block.isPowerSource) return 15;
        if (originX !== undefined && Block.isPowerConductor(block)) {
            return Block.getIndirectPower(world, x, y, z, originX, originY, originZ);
        }
        return 0;
    }

    static getById(typeId) {
        let block = Block.blocks.get(typeId);
        return typeof block === "undefined" ? null : block;
    }
}
