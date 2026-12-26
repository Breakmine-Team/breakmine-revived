import ItemGeneric from "./ItemGeneric.js";
import Block from "../Block.js";
import { BlockRegistry } from "../BlockRegistry.js";
import BlockPosition from "../../../../util/BlockPosition.js";
import BlockCrop from "./BlockCrop.js";
import BlockFlower from "./BlockFlower.js";
import BlockSapling from "./BlockSapling.js";

const FLOWER_IDS = [
    'FLOWER_ROSE', 'FLOWER_DANDELION', 'FLOWER_BLUE_ORCHID', 'FLOWER_ALLIUM',
    'FLOWER_AZURE_BLUET', 'FLOWER_RED_TULIP', 'FLOWER_ORANGE_TULIP',
    'FLOWER_WHITE_TULIP', 'FLOWER_PINK_TULIP', 'FLOWER_OXEYE_DAISY',
    'FLOWER_CORNFLOWER'
];

export default class ItemBonemeal extends ItemGeneric {

    constructor(id, textureName, description) {
        super(id, textureName, description);
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        if (!world || x === undefined || y === undefined || z === undefined || !hitFace) {
            return false;
        }

        // The game passes the empty cell next to the clicked block. Bonemeal
        // acts on the clicked block itself.
        const clickedX = x - hitFace.x;
        const clickedY = y - hitFace.y;
        const clickedZ = z - hitFace.z;

        if (!this.applyBonemeal(world, clickedX, clickedY, clickedZ)) {
            return false;
        }

        this.consume(world, itemstack);
        this.notifyServerUse(world, clickedX, clickedY, clickedZ);
        return true;
    }

    onUseOnBlockServer(world, x, y, z) {
        return this.applyBonemeal(world, x, y, z);
    }

    applyBonemeal(world, x, y, z) {
        const id = world.getBlockAt(x, y, z);
        const block = Block.getById(id);
        if (!block) return false;

        if (block instanceof BlockCrop) {
            const stage = block.getStage(world, x, y, z);
            const max = block.maxStage ?? 7;
            if (stage >= max) return false;
            const next = Math.min(max, stage + 2 + Math.floor(Math.random() * 4));
            world.setBlockDataAt(x, y, z, next);
            return true;
        }

        if (block instanceof BlockSapling) {
            return block.growTree(world, x, y, z);
        }

        if (id === BlockRegistry.GRASS.id) {
            return this.growGrass(world, x, y, z);
        }

        if (block instanceof BlockFlower) {
            return this.spreadFlower(world, x, y, z, id);
        }

        return false;
    }

    growGrass(world, x, y, z) {
        const grassId = BlockRegistry.GRASS.id;
        let placed = 0;

        for (let dx = -2; dx <= 2; dx++) {
            for (let dz = -2; dz <= 2; dz++) {
                if (placed >= 10) return placed > 0;
                if (Math.random() < 0.35) continue;

                const px = x + dx;
                const pz = z + dz;
                for (let py = y + 2; py >= y - 2; py--) {
                    if (world.getBlockAt(px, py, pz) !== 0) continue;
                    if (world.getBlockAt(px, py - 1, pz) !== grassId) continue;
                    if (world.getBlockAt(px, py + 1, pz) !== 0) continue;

                    let plantId = BlockRegistry.GRASS_PLANT.id;
                    if (Math.random() < 0.25) {
                        const flowerKey = FLOWER_IDS[Math.floor(Math.random() * FLOWER_IDS.length)];
                        const flower = BlockRegistry[flowerKey];
                        if (flower) plantId = flower.id;
                    }
                    world.setBlockAt(px, py, pz, plantId);
                    placed++;
                    break;
                }
            }
        }
        return placed > 0;
    }

    spreadFlower(world, x, y, z, id) {
        const grassId = BlockRegistry.GRASS.id;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                if (dx === 0 && dz === 0) continue;
                if (Math.random() < 0.5) continue;
                const px = x + dx;
                const pz = z + dz;
                if (world.getBlockAt(px, y, pz) !== 0) continue;
                if (world.getBlockAt(px, y - 1, pz) !== grassId) continue;
                world.setBlockAt(px, y, pz, id);
                return true;
            }
        }
        return false;
    }

    consume(world, itemstack) {
        const minecraft = world.minecraft;
        if (!minecraft?.player) return;
        if (!minecraft.player.creative && itemstack) {
            itemstack.shrink(1);
        }
        minecraft.player.swingArm();
        if (minecraft.soundManager) {
            minecraft.soundManager.playSound(
                'step.grass',
                minecraft.player.x,
                minecraft.player.y,
                minecraft.player.z,
                1.0,
                1.4
            );
        }
    }

    notifyServerUse(world, x, y, z) {
        if (world.isFieldLocalWorld) return;
        const minecraft = world.minecraft;
        if (!minecraft || !minecraft.playerController ||
            typeof minecraft.playerController.sendBlockPlacementPacket !== 'function') {
            return;
        }
        minecraft.playerController.sendBlockPlacementPacket(
            new BlockPosition(x, y, z),
            255,
            { id: this.id }
        );
    }
}
