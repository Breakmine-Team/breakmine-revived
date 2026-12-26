import Block from "../Block.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

const MAX_POWER = 15;
const PIXEL = 1 / 16;

const INSET_MIN = PIXEL;
const INSET_MAX = 1 - PIXEL;

const PLATE_HEIGHT = PIXEL;
const PRESSED_HEIGHT = PIXEL / 2;

const PRESS_HEIGHT = 0.25;

const PLAYER_WIDTH = 0.6;
const PLAYER_HEIGHT = 1.8;

const PLATE_BOX = new BoundingBox(INSET_MIN, 0, INSET_MIN, INSET_MAX, PLATE_HEIGHT, INSET_MAX);
const PRESSED_BOX = new BoundingBox(INSET_MIN, 0, INSET_MIN, INSET_MAX, PRESSED_HEIGHT, INSET_MAX);

const NEIGHBOR_OFFSETS = [
    [1, 0, 0], [-1, 0, 0],
    [0, 0, 1], [0, 0, -1],
    [0, 1, 0], [0, -1, 0],
];

export default class BlockPressurePlate extends Block {

    constructor(id, textureSlotId, textureName, displayName, sound = null, options = {}) {
        super(id, textureSlotId);
        this.textureName = textureName;
        this.description = displayName;
        this.shiftDescription = "Powers while stood on";
        this.hardness = options.hardness ?? 0.5;
        this.tool = options.tool ?? null;
        this.noFaceCull = true;
        this.isPowerSource = true;
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
        if (sound) {
            this.sound = sound;
        }
    }

    getPreferredToolType() {
        return this.tool;
    }

    isPressed(world, x, y, z) {
        if (!world || typeof x !== 'number') {
            return false;
        }
        return ((world.getBlockDataAt(x, y, z) || 0) & 1) === 1;
    }

    getPower(world, x, y, z, neighborFace) {
        return this.isPressed(world, x, y, z) ? MAX_POWER : 0;
    }

    getTextureForFace(face, data, x, y, z, world) {
        return this.textureName;
    }

    getBoundingBox(world, x, y, z) {
        return this.isPressed(world, x, y, z) ? PRESSED_BOX : PLATE_BOX;
    }

    getCollisionBoundingBox(world, x, y, z) {
        return this.getBoundingBox(world, x, y, z);
    }

    isSolid() {
        return false;
    }

    occludesNeighborFaces() {
        return false;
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

    shouldRenderFace(world, x, y, z, face, prefetchedTypeId) {
        if (face !== EnumBlockFace.BOTTOM) {
            return true;
        }

        const below = prefetchedTypeId !== undefined
            ? prefetchedTypeId
            : world.getBlockAt(x, y - 1, z);
        const belowBlock = Block.getById(below);
        return belowBlock === null || !belowBlock.isSolid();
    }

    entityBox(entity) {
        if (entity.boundingBox) {
            return entity.boundingBox;
        }
        if (typeof entity.x !== 'number' || typeof entity.y !== 'number' || typeof entity.z !== 'number') {
            return null;
        }

        const half = PLAYER_WIDTH / 2;
        return new BoundingBox(
            entity.x - half,
            entity.y,
            entity.z - half,
            entity.x + half,
            entity.y + PLAYER_HEIGHT,
            entity.z + half
        );
    }

    hasEntityOnTop(world, x, y, z) {
        const touchBox = new BoundingBox(x, y, z, x + 1, y + PRESS_HEIGHT, z + 1);

        const entities = typeof world.getEntities === 'function'
            ? world.getEntities()
            : world.entities;
        if (!Array.isArray(entities)) {
            return false;
        }

        for (const entity of entities) {
            if (!entity || entity.isDead) continue;
            const box = this.entityBox(entity);
            if (box !== null && box.intersects(touchBox)) {
                return true;
            }
        }

        return false;
    }

    _scheduleNeighbors(world, x, y, z) {
        for (const [dx, dy, dz] of NEIGHBOR_OFFSETS) {
            world.scheduleBlockTick(x + dx, y + dy, z + dz, 1);
        }
    }

    updateState(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) return;

        const pressed = this.hasEntityOnTop(world, x, y, z) ? 1 : 0;
        const current = this.isPressed(world, x, y, z) ? 1 : 0;
        if (pressed === current) return;

        world.setBlockDataAt(x, y, z, pressed);
        world.onBlockChanged(x, y, z);

        if (typeof world.notifyNeighborBlockChange === 'function') {
            world.notifyNeighborBlockChange(x, y, z);
        }
        this._scheduleNeighbors(world, x, y, z);
    }

    onBlockAdded(world, x, y, z) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onBlockRemoved(world, x, y, z) {
        this._scheduleNeighbors(world, x, y, z);
    }

    onBlockTick(world, x, y, z) {
        this.updateState(world, x, y, z);
        world.scheduleBlockTick(x, y, z, 1);
    }
}
