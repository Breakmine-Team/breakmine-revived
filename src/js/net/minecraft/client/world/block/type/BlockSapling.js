import BlockFlower from "./BlockFlower.js";
import Block from "../Block.js";
import { BlockRegistry } from "../BlockRegistry.js";
import ItemEntity from "../../../entity/ItemEntity.js";
import TreeGenerator from "../../generator/structure/TreeGenerator.js";

export default class BlockSapling extends BlockFlower {

    constructor(id, textureSlotId, woodType, name) {
        const texture = `sapling_${woodType === 'dark_oak' ? 'roofed_oak' : woodType}`;
        super(id, textureSlotId, texture, name);
        this.woodType = woodType;
        this.description = name;
    }

    isDirtGround(typeId) {
        return typeId === BlockRegistry.GRASS.id || typeId === BlockRegistry.DIRT.id
            || typeId === BlockRegistry.PODZOL.id;
    }

    canPlaceAt(world, x, y, z) {
        if (y <= 0) return false;
        return this.isDirtGround(world.getBlockAt(x, y - 1, z));
    }

    onBlockAdded(world, x, y, z) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onBlockPlaced(world, x, y, z, face) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onBlockTick(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) return;

        if (!this.isDirtGround(world.getBlockAt(x, y - 1, z))) {
            this.breakWithDrop(world, x, y, z);
            return;
        }

        // The first tick only starts the growth timer, so a placed sapling
        // does not grow right away.
        const age = world.getBlockDataAt(x, y, z) & 0xF;
        if (age === 0) {
            world.setBlockDataAt(x, y, z, 1);
            world.scheduleBlockTick(x, y, z, 600 + Math.floor(Math.random() * 600));
            return;
        }

        if (Math.random() < 0.35 && this.growTree(world, x, y, z)) {
            return;
        }
        world.scheduleBlockTick(x, y, z, 240 + Math.floor(Math.random() * 480));
    }

    // Returns true when a tree was placed. Uses the same generators as the
    // world generator, so grown trees match natural ones.
    growTree(world, x, y, z) {
        const styles = [];
        if (this.woodType === 'jungle') {
            if (Math.random() < 0.4) styles.push('mega_jungle');
            styles.push('jungle');
        } else {
            styles.push(this.woodType);
        }

        for (const style of styles) {
            const seed = Math.floor(Math.random() * 0x7fffffff);
            const tree = new TreeGenerator(world, seed, style);
            if (tree.generateAtBlock(x, y, z)) {
                return true;
            }
        }
        return false;
    }

    breakWithDrop(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) return;
        world.setBlockAt(x, y, z, 0);

        if (typeof world.dropItem === 'function') {
            world.dropItem(this.id, x, y, z);
        } else if (world.minecraft?.worldRenderer && typeof world.addEntity === 'function') {
            world.addEntity(new ItemEntity(world.minecraft, world, this.id, x, y, z));
        }
    }
}
