import Block from "../Block.js";
import BoundingBox from "../../../../util/BoundingBox.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

export default class BlockDoor extends Block {

    static DOOR_THICKNESS = 3 / 16;

    static DOOR_BOTTOM = 160;
    static DOOR_TOP = 161;

    static makePart(texture, hiddenFace = null) {
        return {
            getTextureForFace() {
                return texture;
            },
            getRotationForFace() {
                return 0;
            },
            isTranslucent() {
                return true;
            },
            occludesNeighborFaces() {
                return false;
            },
            shouldRenderPartFace(face) {
                return face !== hiddenFace;
            }
        };
    }

    static getBaseCode(yaw = 0) {
        const dirIndex = Math.floor((yaw * 4 / 360) + 0.5) & 3;
        return [2, 5, 3, 4][dirIndex];
    }

    static getPlacementCode(x, z, yaw, playerX, playerZ) {
        const base = BlockDoor.getBaseCode(yaw);
        if (!Number.isFinite(playerX) || !Number.isFinite(playerZ)) {
            return base;
        }
        const alongX = base === 2 || base === 3;
        const flipHinge = alongX ? playerX > x + 0.5 : playerZ > z + 0.5;
        return flipHinge ? (base ^ 4) : base;
    }

    constructor(id, textureSlotId, options = {}) {
        super(id, textureSlotId);
        this.doorBottomId = options.bottomId ?? BlockDoor.DOOR_BOTTOM;
        this.doorTopId = options.topId ?? BlockDoor.DOOR_TOP;
        this.doorTexture = options.texture ?? 'oak_door';
        this.description = options.description ?? "Oak Door";
        this.hardness = options.hardness ?? 3.0;
        this.multipart = true;
        this.noFaceCull = true;
        this.sound = options.sound ?? Block.sounds.wood;
        this.inventoryTab = EnumCreativeInventoryTab.NOTLISTED;
        this.renderAsItemInInventory = true;
        this.itemTextureInventory = options.itemTexture ?? 'oak_door';
        this.preferredToolType = options.tool ?? 'axe';
        this.itemId = options.itemId ?? 162;

        this.doorBottomPart = BlockDoor.makePart(`${this.doorTexture}_bottom`, EnumBlockFace.TOP);
        this.doorTopPart = BlockDoor.makePart(`${this.doorTexture}_top`, EnumBlockFace.BOTTOM);
    }

    isLegacyTop() {
        return this.id === this.doorTopId;
    }

    getPreferredToolType() {
        return this.preferredToolType;
    }

    getAmbientOcclusion() {
        return true;
    }

    canCastAmbientOcclusion() {
        return false;
    }

    getTextureForFace() {
        return `${this.doorTexture}_${this.isLegacyTop() ? 'top' : 'bottom'}`;
    }

    pickedItem() {
        return this.itemId;
    }

    isSolid() {
        return false;
    }

    getOpacity() {
        return 1 / 255;
    }

    getDoorShape(data) {
        const t = BlockDoor.DOOR_THICKNESS;
        const open = (data & 8) !== 0;
        const code = data & 7;

        const x0 = {minX: 0, minZ: 0, maxX: 1, maxZ: t};
        const x1 = {minX: 0, minZ: 1 - t, maxX: 1, maxZ: 1};
        const z0 = {minX: 0, minZ: 0, maxX: t, maxZ: 1};
        const z1 = {minX: 1 - t, minZ: 0, maxX: 1, maxZ: 1};

        const closed = [z0, z1, x0, x1, z0, z1, x0, x1];
        const opened = [x0, x1, z0, z1, x1, x0, z1, z0];
        return open ? opened[code] : closed[code];
    }

    makeDoorBox(shape, minY, maxY) {
        return new BoundingBox(shape.minX, minY, shape.minZ, shape.maxX, maxY, shape.maxZ);
    }

    getDoorBoundingBox(data) {
        const shape = this.getDoorShape(data);
        return this.makeDoorBox(shape, 0, 1);
    }

    isTranslucent() {
        return true;
    }

    shouldRenderFace(world, x, y, z, face) {
        if (this.isLegacyTop()) {
            return face !== EnumBlockFace.BOTTOM;
        }
        return face !== EnumBlockFace.TOP;
    }

    getMultipart(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : 0;
        const shape = this.getDoorShape(data);

        if (this.isLegacyTop()) {
            return [["blockClass", 0, {
                block: this.doorTopPart,
                bbox: this.makeDoorBox(shape, 0, 1)
            }]];
        }

        const hasTop = world && world.getBlockAt(x, y + 1, z) === this.doorTopId;
        if (hasTop) {
            return [["blockClass", 0, {
                block: this.doorBottomPart,
                bbox: this.makeDoorBox(shape, 0, 1)
            }]];
        }

        if (world && typeof world.scheduleBlockTick === 'function') {
            world.scheduleBlockTick(x, y, z, 1);
        }

        return [
            ["blockClass", 0, {
                block: this.doorBottomPart,
                bbox: this.makeDoorBox(shape, 0, 1)
            }],
            ["blockClass", 0, {
                block: this.doorTopPart,
                bbox: this.makeDoorBox(shape, 1, 2)
            }]
        ];
    }

    getBoundingBox(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : 0;
        return this.getDoorBoundingBox(data);
    }

    getCollisionBoundingBox(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : 0;
        return this.getDoorBoundingBox(data);
    }

    getDrop(world, x, y, z) {
        return [this.itemId, 1];
    }

    getPlacementMetadata(world, x, y, z, face, yaw = 0, player = null) {
        const playerX = player ? player.x : null;
        const playerZ = player ? player.z : null;
        return BlockDoor.getPlacementCode(x, z, yaw, playerX, playerZ);
    }

    onBlockPlaced(world, x, y, z, face) {
        if (!world || this.isLegacyTop() || this.id !== this.doorBottomId) {
            return;
        }

        const player = world.minecraft?.player;
        let code = player
            ? BlockDoor.getPlacementCode(x, z, player.rotationYaw, player.x, player.z)
            : (world.getBlockDataAt(x, y, z) & 7);
        if (!player && code === 0 && world.getBlockDataAt(x, y, z) === 0) {
            code = 2;
        }

        world.setBlockDataAt(x, y, z, code);

        const aboveY = y + 1;
        const aboveId = world.getBlockAt(x, aboveY, z);
        const aboveBlock = Block.getById(aboveId);
        const aboveFree = aboveId === 0
            || (aboveBlock && typeof aboveBlock.isReplaceable === 'function'
                && aboveBlock.isReplaceable(world, x, aboveY, z));
        if (aboveId !== this.doorTopId && aboveFree) {
            world.setBlockAt(x, aboveY, z, this.doorTopId, code);
        }

        world.onBlockChanged(x, y, z);
    }

    isPowered(world, x, y, z) {
        const neighbors = [
            [x + 1, y, z, EnumBlockFace.WEST],
            [x - 1, y, z, EnumBlockFace.EAST],
            [x, y, z + 1, EnumBlockFace.NORTH],
            [x, y, z - 1, EnumBlockFace.SOUTH],
            [x, y - 1, z, EnumBlockFace.TOP],
            [x, y + 1, z, EnumBlockFace.BOTTOM],
        ];

        for (const [nx, ny, nz, neighborFace] of neighbors) {
            const blockId = world.getBlockAt(nx, ny, nz);
            if (blockId === undefined || blockId === null || blockId === -1) continue;

            const block = Block.getById(blockId);
            if (!block) continue;

            if (Block.getPowerFromNeighbor(world, nx, ny, nz, neighborFace, x, y, z) > 0) return true;
        }

        return false;
    }

    updateState(world, x, y, z) {
        if (this.id === this.doorTopId && world.getBlockAt(x, y - 1, z) === this.doorBottomId) {
            y = y - 1;
        }
        if (world.getBlockAt(x, y, z) !== this.doorBottomId) return;

        const powered = this.isPowered(world, x, y, z) || this.isPowered(world, x, y + 1, z);
        const data = world.getBlockDataAt(x, y, z);
        const isOpen = (data & 8) !== 0;

        if (powered === isOpen) return;

        world.setBlockDataAt(x, y, z, powered ? (data | 8) : (data & ~8));

        if (world.getBlockAt(x, y + 1, z) === this.doorTopId) {
            const aboveData = world.getBlockDataAt(x, y + 1, z);
            world.setBlockDataAt(x, y + 1, z, powered ? (aboveData | 8) : (aboveData & ~8));
        }

        world.onBlockChanged(x, y, z);
        world.onBlockChanged(x, y + 1, z);

        const soundName = powered ? 'random.door_open' : 'random.door_close';
        if (world.minecraft && world.minecraft.soundManager) {
            world.minecraft.soundManager.playSoundMono(soundName, 1.0, 1.0, true);
        }
    }

    onBlockAdded(world, x, y, z) {
    }

    onNeighborBlockChange(world, x, y, z) {
        if (this.id === this.doorBottomId) {
            world.scheduleBlockTick(x, y, z, 1);
        } else if (world.getBlockAt(x, y - 1, z) === this.doorBottomId) {
            world.scheduleBlockTick(x, y - 1, z, 1);
        }
    }

    onBlockTick(world, x, y, z) {
        if (this.id === this.doorBottomId) {
            const aboveY = y + 1;
            const aboveId = world.getBlockAt(x, aboveY, z);
            const aboveBlock = Block.getById(aboveId);
            const aboveFree = aboveId === 0
                || (aboveBlock && typeof aboveBlock.isReplaceable === 'function'
                    && aboveBlock.isReplaceable(world, x, aboveY, z));
            if (aboveId !== this.doorTopId && aboveFree) {
                const data = (world.getBlockDataAt(x, y, z) || 0) & 15;
                world.setBlockAt(x, aboveY, z, this.doorTopId, data);
            }
        }
        this.updateState(world, x, y, z);
    }

    onBlockRemoved(world, x, y, z) {
        if (this.id === this.doorBottomId) {
            if (world.getBlockAt(x, y + 1, z) === this.doorTopId) {
                world.setBlockAt(x, y + 1, z, 0);
            }
        } else if (this.id === this.doorTopId) {
            if (world.getBlockAt(x, y - 1, z) === this.doorBottomId) {
                world.setBlockAt(x, y - 1, z, 0);
            }
        }
    }

    getInteractSound(world, x, y, z) {
        const data = world ? world.getBlockDataAt(x, y, z) : 0;
        return (data & 8) !== 0 ? 'random.door_open' : 'random.door_close';
    }

    onMouseButton(world, x, y, z, button) {
        if (button === 2) {
            let doorY = y;
            if (world.getBlockAt(x, y - 1, z) === this.doorBottomId) {
                doorY = y - 1;
            }

            const rootData = world.getBlockDataAt(x, doorY, z);
            const isOpen = (rootData & 8) !== 0;
            const newData = isOpen ? (rootData & ~8) : (rootData | 8);

            world.setBlockDataAt(x, doorY, z, newData);
            const topId = world.getBlockAt(x, doorY + 1, z);
            if (topId === this.doorBottomId || topId === this.doorTopId) {
                const topData = world.getBlockDataAt(x, doorY + 1, z);
                world.setBlockDataAt(x, doorY + 1, z, isOpen ? (topData & ~8) : (topData | 8));
            }
            world.onBlockChanged(x, doorY, z);
            world.onBlockChanged(x, doorY + 1, z);

            const willBeOpen = (newData & 8) !== 0;
            const soundName = willBeOpen ? 'random.door_open' : 'random.door_close';

            if (world.minecraft && world.minecraft.soundManager) {
                world.minecraft.soundManager.playSoundMono(soundName, 1.0, 1.0, true);
            }

            if (world.minecraft && world.minecraft.player) {
                world.minecraft.player.swingArm();
            }
            return true;
        }
        return false;
    }
}
