import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import Block from "../Block.js";
import { BlockRegistry } from "../BlockRegistry.js";

export default class BlockLeave extends Block {

    static fancyLeaves = false;
    // Set while a far chunk is built, so its leaves draw as solid blocks.
    static solidLeaves = false;

    static setFancyLeaves(fancy) {
        BlockLeave.fancyLeaves = fancy === true;
    }

    static setSolidLeaves(solid) {
        BlockLeave.solidLeaves = solid === true;
    }

    static usesFancyLeaves() {
        return BlockLeave.fancyLeaves && !BlockLeave.solidLeaves;
    }

    constructor(id, textureSlotId, woodType = "oak", displayName = "Oak Leaves") {
        super(id, textureSlotId);
        this.description = displayName;
        this.woodType = woodType;
        this.hardness = 0.2;

        this.sound = Block.sounds.leaves;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
        this.isLeavesBlock = true;
    }

    getTextureForFace(face) {
        if (BlockLeave.usesFancyLeaves()) {
            return `${this.woodType}_leaves`;
        }
        // Dark oak leaves use the old big oak texture name for fast leaves.
        const fastType = this.woodType === 'dark_oak' ? 'big_oak' : this.woodType;
        return `leaves_${fastType}_opaque`;
    }

    shouldRenderFace(world, x, y, z, face, prefetchedTypeId) {
        // Fancy leaves are layered, so keep every face.
        if (BlockLeave.usesFancyLeaves() || !world) return true;

        // Fast leaves use glass-style culling: only hide the face against
        // another leaf of the same type.
        const typeId = prefetchedTypeId !== undefined
            ? prefetchedTypeId
            : world.getBlockAtFace(x, y, z, face);
        return typeId === 0 || typeId !== this.id;
    }

    isTranslucent() {
        return BlockLeave.usesFancyLeaves();
    }

    occludesNeighborFaces() {
        // Far solid leaves are a full opaque cube, so they can hide the
        // faces behind them. Close leaves are cutouts and hide nothing.
        if (BlockLeave.fancyLeaves && BlockLeave.solidLeaves) return true;
        // Leaves are cutouts, so neighboring blocks must render their faces
        // behind them even when leaves use the fast opaque render pass.
        return false;
    }

    canCastAmbientOcclusion() {
        return true;
    }

    getDrop(world, x, y, z) {
        const saplingKeys = {
            oak: 'OAK_SAPLING', spruce: 'SPRUCE_SAPLING', birch: 'BIRCH_SAPLING',
            jungle: 'JUNGLE_SAPLING', acacia: 'ACACIA_SAPLING', dark_oak: 'DARK_OAK_SAPLING'
        };
        const sapling = BlockRegistry[saplingKeys[this.woodType]];
        if (sapling && Math.random() < (this.woodType === 'jungle' ? 0.1 : 0.05)) {
            return [sapling.getId(), 1];
        }
        const rnd = Math.random();
        const rnd2 = Math.random();
        if (rnd2 > 0.5) {
            if (rnd < 0.4) {
                return [BlockRegistry.ITEM_APPLE.getId(), 1];
            } else {
                return [BlockRegistry.ITEM_STICK.getId(), 1];
            }
        }
    }

    getColor(world, x, y, z, face) {
        if (world === null) {
            return 0 << 16 | 255 << 8 | 0;
        }

        if (typeof world.getBiomeAt === 'function') {
            const biome = world.getBiomeAt(x, z);
            if (biome && typeof biome.getFoliageColor === 'function') {
                const color = biome.getFoliageColor();
                if (color !== null && color !== undefined) return color;
            }
        }

        let temperature = world.getTemperature(x, y, z);
        let humidity = world.getHumidity(x, y, z);
        return world.minecraft.grassColorizer.getColor(temperature, humidity);
    }
}