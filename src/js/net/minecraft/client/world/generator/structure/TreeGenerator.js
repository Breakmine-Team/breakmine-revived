import {BlockRegistry} from "../../block/BlockRegistry.js";
import Block from "../../block/Block.js";
import BlockRenderType from "../../../../util/BlockRenderType.js";
import BlockLog from "../../block/type/BlockLog.js";
import BlockLogBark from "../../block/type/BlockLogBark.js";
import Generator from "../Generator.js";

// Generates the tree variants from the 1.8.9 world generators:
// oak, birch, jungle, spruce, acacia, dark oak, mega spruce and mega jungle.
export default class TreeGenerator extends Generator {

    constructor(world, seed, woodType = "oak") {
        super(world, seed);

        this.style = woodType;
        const base = woodType.replace('_tall', '').replace('mega_', '');
        this.woodType = base;

        if (base === 'oak') {
            this.logBlock = BlockRegistry.LOG;
            this.leaveBlock = BlockRegistry.LEAVE;
        } else {
            this.logBlock = BlockRegistry[`${base.toUpperCase()}_LOG`] || BlockRegistry.LOG;
            this.leaveBlock = BlockRegistry[`${base.toUpperCase()}_LEAVES`] || BlockRegistry.LEAVE;
        }
    }

    // Reject a tree when another trunk is close by, so two trees never grow
    // into each other and look like one double-wide tree.
    hasNearbyTrunk(x, y, z) {
        for (let dx = -2; dx <= 3; dx++) {
            for (let dz = -2; dz <= 3; dz++) {
                for (let dy = -4; dy <= 8; dy++) {
                    const typeId = this.getBlock(x + dx, y + dy, z + dz);
                    if (typeId === 0) continue;
                    const block = Block.getById(typeId);
                    if (block instanceof BlockLog || block instanceof BlockLogBark) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    generateAtBlock(x, y, z) {
        // Jungle trees grow into each other on purpose, so they skip the
        // nearby-trunk check and form a dense canopy.
        if (this.woodType !== 'jungle' && this.hasNearbyTrunk(x, y, z)) return false;
        switch (this.style) {
            case 'spruce':
            case 'spruce_tall':
                return this.generateSpruce(x, y, z, this.style === 'spruce_tall');
            case 'mega_spruce':
                return this.generateMegaSpruce(x, y, z);
            case 'mega_jungle':
                return this.generateMegaJungle(x, y, z);
            case 'acacia':
                return this.generateAcacia(x, y, z);
            case 'dark_oak':
                return this.generateDarkOak(x, y, z);
            default:
                return this.generateClassic(x, y, z);
        }
    }

    // Grass and flowers do not stop a tree: a trunk grows straight through them.
    isPlant(typeId) {
        if (typeId === 0) return false;
        const block = Block.getById(typeId);
        return block !== null && typeof block.getRenderType === 'function'
            && block.getRenderType() === BlockRenderType.DECORATION;
    }

    isReplaceable(typeId) {
        return typeId === 0
            || typeId === this.leaveBlock.getId()
            || typeId === BlockRegistry.SNOW_LAYER.getId()
            || this.isPlant(typeId);
    }

    isDirtBlock(typeId) {
        return typeId === BlockRegistry.GRASS.getId() || typeId === BlockRegistry.DIRT.getId()
            || typeId === BlockRegistry.PODZOL.getId();
    }

    // Trees turn grass to dirt under the trunk. Podzol stays podzol.
    setGroundDirt(x, y, z) {
        if (this.getBlock(x, y, z) === BlockRegistry.PODZOL.getId()) return;
        this.world.setBlockAt(x, y, z, BlockRegistry.DIRT.getId());
    }

    getBlock(x, y, z) {
        return this.world.getBlockAt(x, y, z);
    }

    setLog(x, y, z) {
        const typeId = this.getBlock(x, y, z);
        if (this.isReplaceable(typeId)) {
            this.world.setBlockAt(x, y, z, this.logBlock.getId());
        }
    }

    setLeaves(x, y, z) {
        const typeId = this.getBlock(x, y, z);
        if (typeId === 0 || typeId === this.leaveBlock.getId() || this.isPlant(typeId)) {
            this.world.setBlockAt(x, y, z, this.leaveBlock.getId());
        }
    }

    checkSpace(x, y, z, height, firstRadius = 0, middleRadius = 1, topRadius = 2) {
        if (y < 1 || y + height + 1 > Generator.TOTAL_HEIGHT) return false;
        for (let dy = 0; dy <= height + 1; dy++) {
            let radius = middleRadius;
            if (dy === 0) radius = firstRadius;
            if (dy >= height - 1) radius = topRadius;
            if (y + dy < 0 || y + dy >= Generator.TOTAL_HEIGHT) return false;
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dz = -radius; dz <= radius; dz++) {
                    if (!this.isReplaceable(this.getBlock(x + dx, y + dy, z + dz))) {
                        return false;
                    }
                }
            }
        }
        return true;
    }

    randomHorizontal() {
        switch (this.random.nextInt(4)) {
            case 0: return [1, 0];
            case 1: return [-1, 0];
            case 2: return [0, 1];
            default: return [0, -1];
        }
    }

    // Oak, birch and jungle share the same leaf shape. The height changes.
    generateClassic(x, y, z) {
        let height = this.random.nextInt(3) + 4;
        if (this.woodType === 'birch') height = this.random.nextInt(3) + 5;
        if (this.woodType === 'jungle') height = this.random.nextInt(7) + 4;

        // Jungle trees only need a free trunk column. Their leaves skip solid
        // blocks, so they can grow on slopes and fill the jungle densely.
        const spaceOk = this.woodType === 'jungle'
            ? this.checkSpace(x, y, z, height, 0, 0, 0)
            : this.checkSpace(x, y, z, height, 0, 1, 2);
        if (!spaceOk) return false;
        if (!this.isDirtBlock(this.getBlock(x, y - 1, z))) return false;
        if (y >= Generator.TOTAL_HEIGHT - height - 1) return false;

        this.setGroundDirt(x, y - 1, z);

        const leafTop = y + height;
        for (let totalY = leafTop - 3; totalY <= leafTop; totalY++) {
            const offsetY = totalY - leafTop;
            const radius = Math.floor(1 - offsetY / 2);
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dz = -radius; dz <= radius; dz++) {
                    if (Math.abs(dx) === radius && Math.abs(dz) === radius
                        && this.random.nextInt(2) !== 0 && offsetY !== 0) {
                        continue;
                    }
                    this.setLeaves(x + dx, totalY, z + dz);
                }
            }
        }

        for (let dy = 0; dy < height; dy++) {
            // Jungle logs can grow through leaves and plants.
            const typeId = this.getBlock(x, y + dy, z);
            if (typeId === 0 || typeId === this.leaveBlock.getId() || this.isPlant(typeId)) {
                this.world.setBlockAt(x, y + dy, z, this.logBlock.getId());
            }
        }
        return true;
    }

    // Spruce from WorldGenTaiga2 (short) and WorldGenTaiga1 (tall).
    generateSpruce(x, y, z, tall) {
        const height = tall ? this.random.nextInt(5) + 7 : this.random.nextInt(4) + 6;
        const trunkBare = Math.min(height - 1, this.random.nextInt(2) + 1);
        const maxRadius = 2 + this.random.nextInt(2);

        if (!this.checkSpace(x, y, z, height, 0, maxRadius, maxRadius)) return false;
        if (!this.isDirtBlock(this.getBlock(x, y - 1, z))) return false;
        if (y >= Generator.TOTAL_HEIGHT - height - 1) return false;

        this.setGroundDirt(x, y - 1, z);

        let radius = this.random.nextInt(2);
        let nextRadius = 1;
        let radiusStep = 0;
        const layers = height - trunkBare;

        for (let layer = 0; layer <= layers; layer++) {
            const layerY = y + height - layer;
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dz = -radius; dz <= radius; dz++) {
                    if (Math.abs(dx) === radius && Math.abs(dz) === radius && radius > 0) continue;
                    this.setLeaves(x + dx, layerY, z + dz);
                }
            }
            if (radius >= nextRadius) {
                radius = radiusStep;
                radiusStep = 1;
                nextRadius++;
                if (nextRadius > maxRadius) nextRadius = maxRadius;
            } else {
                radius++;
            }
        }

        const topCut = this.random.nextInt(3);
        for (let dy = 0; dy < height - topCut; dy++) {
            const typeId = this.getBlock(x, y + dy, z);
            if (typeId === 0 || typeId === this.leaveBlock.getId() || this.isPlant(typeId)) {
                this.world.setBlockAt(x, y + dy, z, this.logBlock.getId());
            }
        }
        return true;
    }

    checkThickTrunkSpace(x, y, z, height, radius) {
        if (y < 1 || y + height + 1 > Generator.TOTAL_HEIGHT) return false;
        for (let sy = 0; sy <= height + 1; sy++) {
            const r = sy === 0 ? 1 : (sy >= height - 1 ? radius : 1);
            for (let dx = -r; dx <= r + 1; dx++) {
                for (let dz = -r; dz <= r + 1; dz++) {
                    if (!this.isReplaceable(this.getBlock(x + dx, y + sy, z + dz))) {
                        return false;
                    }
                }
            }
        }
        return true;
    }

    // Large 2x2 spruce from WorldGenMegaPineTree.
    generateMegaSpruce(x, y, z) {
        const height = this.random.nextInt(7) + 12;
        const radius = 4;
        if (!this.checkThickTrunkSpace(x, y, z, height, radius)) return false;

        for (let ox = 0; ox < 2; ox++) {
            for (let oz = 0; oz < 2; oz++) {
                if (!this.isDirtBlock(this.getBlock(x + ox, y - 1, z + oz))) return false;
            }
        }
        if (y >= Generator.TOTAL_HEIGHT - height - 1) return false;

        for (let ox = 0; ox < 2; ox++) {
            for (let oz = 0; oz < 2; oz++) {
                this.setGroundDirt(x + ox, y - 1, z + oz);
            }
        }

        const maxRadius = this.random.nextInt(2) + 3;
        let layerRadius = 0;
        let grow = 1;
        let shrinkAt = 1;
        let baseLayer = height - 2;

        for (let layer = 0; layer <= baseLayer; layer++) {
            const layerY = y + height - layer;
            for (let dx = -layerRadius; dx <= layerRadius; dx++) {
                for (let dz = -layerRadius; dz <= layerRadius; dz++) {
                    if (Math.abs(dx) === layerRadius && Math.abs(dz) === layerRadius && layerRadius > 0) continue;
                    this.setLeaves(x + dx, layerY, z + dz);
                }
            }
            // Fill the 2x2 canopy centre.
            this.setLeaves(x + 1, layerY, z);
            this.setLeaves(x, layerY, z + 1);
            this.setLeaves(x + 1, layerY, z + 1);

            if (layerRadius >= shrinkAt) {
                layerRadius = grow;
                grow = 1;
                shrinkAt++;
                if (shrinkAt > maxRadius) shrinkAt = maxRadius;
            } else {
                layerRadius++;
            }
        }

        for (let dy = 0; dy < height - this.random.nextInt(4); dy++) {
            for (let ox = 0; ox < 2; ox++) {
                for (let oz = 0; oz < 2; oz++) {
                    this.setLog(x + ox, y + dy, z + oz);
                }
            }
        }
        return true;
    }

    // Large 2x2 jungle tree from WorldGenMegaJungle.
    generateMegaJungle(x, y, z) {
        const height = this.random.nextInt(11) + 10;
        if (!this.checkThickTrunkSpace(x, y, z, height, 4)) return false;

        for (let ox = 0; ox < 2; ox++) {
            for (let oz = 0; oz < 2; oz++) {
                if (!this.isDirtBlock(this.getBlock(x + ox, y - 1, z + oz))) return false;
            }
        }
        if (y >= Generator.TOTAL_HEIGHT - height - 1) return false;

        for (let ox = 0; ox < 2; ox++) {
            for (let oz = 0; oz < 2; oz++) {
                this.setGroundDirt(x + ox, y - 1, z + oz);
            }
        }

        // Side branches with small leaf canopies.
        for (let branchY = y + height - 2 - this.random.nextInt(4); branchY > y + height / 2; branchY -= 2 + this.random.nextInt(4)) {
            const angle = this.random.nextFloat() * Math.PI * 2;
            let bx = x + Math.floor(1.5 + Math.cos(angle) * 4);
            let bz = z + Math.floor(1.5 + Math.sin(angle) * 4);
            for (let i = 0; i < 5; i++) {
                bx = x + Math.floor(1.5 + Math.cos(angle) * i);
                bz = z + Math.floor(1.5 + Math.sin(angle) * i);
                this.world.setBlockAt(bx, branchY - 3 + i / 2, bz, this.logBlock.getId());
            }
            const leafRadius = 1 + this.random.nextInt(2);
            for (let dy = 0; dy <= leafRadius; dy++) {
                this.setLeavesLayer(bx, branchY + dy - 1, bz, Math.max(0, leafRadius - dy));
            }
        }

        // Top canopy.
        for (let dy = -2; dy <= 0; dy++) {
            const r = 2 + 1 - Math.abs(dy);
            this.setLeavesLayer(x, y + height + dy, z, r);
            this.setLeavesLayer(x + 1, y + height + dy, z, r);
            this.setLeavesLayer(x, y + height + dy, z + 1, r);
            this.setLeavesLayer(x + 1, y + height + dy, z + 1, r);
        }

        for (let dy = 0; dy < height; dy++) {
            for (let ox = 0; ox < 2; ox++) {
                for (let oz = 0; oz < 2; oz++) {
                    this.setLog(x + ox, y + dy, z + oz);
                }
            }
        }
        return true;
    }

    setLeavesLayer(centerX, y, centerZ, radius) {
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dz = -radius; dz <= radius; dz++) {
                if (Math.abs(dx) === radius && Math.abs(dz) === radius && radius > 1) continue;
                this.setLeaves(centerX + dx, y, centerZ + dz);
            }
        }
    }

    // Acacia from WorldGenSavannaTree: leaning trunk and flat canopy.
    generateAcacia(x, y, z) {
        const height = this.random.nextInt(3) + this.random.nextInt(3) + 5;
        if (!this.checkSpace(x, y, z, height, 0, 1, 2)) return false;
        if (!this.isDirtBlock(this.getBlock(x, y - 1, z))) return false;
        if (y >= Generator.TOTAL_HEIGHT - height - 1) return false;

        this.setGroundDirt(x, y - 1, z);

        const [dirX, dirZ] = this.randomHorizontal();
        const bendStart = height - this.random.nextInt(4) - 1;
        let bendLeft = 3 - this.random.nextInt(3);
        let tx = x;
        let tz = z;
        let topY = y;

        for (let i = 0; i < height; i++) {
            if (i >= bendStart && bendLeft > 0) {
                tx += dirX;
                tz += dirZ;
                bendLeft--;
            }
            const logY = y + i;
            const typeId = this.getBlock(tx, logY, tz);
            if (this.isReplaceable(typeId)) {
                this.world.setBlockAt(tx, logY, tz, this.logBlock.getId());
                topY = logY;
            }
        }

        this.placeAcaciaCanopy(tx, topY, tz);

        // A second branch gives some acacia trees their forked crown.
        const second = this.randomHorizontal();
        if (second[0] !== dirX || second[1] !== dirZ) {
            const branchStart = bendStart - this.random.nextInt(2) - 1;
            let branchLength = 1 + this.random.nextInt(3);
            let bx = x;
            let bz = z;
            let branchTopY = topY;
            for (let i = branchStart; i < height && branchLength > 0; i++) {
                if (i >= 1) {
                    bx += second[0];
                    bz += second[1];
                    const logY = y + i;
                    if (this.isReplaceable(this.getBlock(bx, logY, bz))) {
                        this.world.setBlockAt(bx, logY, bz, this.logBlock.getId());
                    }
                    branchTopY = logY;
                    branchLength--;
                }
            }
            if (branchLength === 0) {
                for (let dx = -1; dx <= 1; dx++) {
                    for (let dz = -1; dz <= 1; dz++) {
                        this.setLeaves(bx + dx, branchTopY, bz + dz);
                    }
                }
                for (let dx = -2; dx <= 2; dx++) {
                    for (let dz = -2; dz <= 2; dz++) {
                        if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
                        this.setLeaves(bx + dx, branchTopY - 1, bz + dz);
                    }
                }
            }
        }
        return true;
    }

    placeAcaciaCanopy(x, y, z) {
        for (let dx = -3; dx <= 3; dx++) {
            for (let dz = -3; dz <= 3; dz++) {
                if (Math.abs(dx) === 3 && Math.abs(dz) === 3) continue;
                this.setLeaves(x + dx, y, z + dz);
            }
        }
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                this.setLeaves(x + dx, y + 1, z + dz);
            }
        }
        this.setLeaves(x + 2, y + 1, z);
        this.setLeaves(x - 2, y + 1, z);
        this.setLeaves(x, y + 1, z + 2);
        this.setLeaves(x, y + 1, z - 2);
    }

    // Dark oak from WorldGenCanopyTree: 2x2 trunk and a wide round canopy.
    generateDarkOak(x, y, z) {
        const height = this.random.nextInt(3) + this.random.nextInt(2) + 6;
        if (y < 1 || y + height + 1 >= Generator.TOTAL_HEIGHT) return false;

        for (let ox = 0; ox < 2; ox++) {
            for (let oz = 0; oz < 2; oz++) {
                if (!this.isDirtBlock(this.getBlock(x + ox, y - 1, z + oz))) return false;
            }
        }
        if (!this.checkThickTrunkSpace(x, y, z, height, 2)) return false;

        for (let ox = 0; ox < 2; ox++) {
            for (let oz = 0; oz < 2; oz++) {
                this.setGroundDirt(x + ox, y - 1, z + oz);
            }
        }

        const [dirX, dirZ] = this.randomHorizontal();
        const bendStart = height - this.random.nextInt(4);
        let bendLeft = 2 - this.random.nextInt(3);
        let bx = x;
        let bz = z;

        for (let i = 0; i < height; i++) {
            if (i >= bendStart && bendLeft > 0) {
                bx += dirX;
                bz += dirZ;
                bendLeft--;
            }
            for (let ox = 0; ox < 2; ox++) {
                for (let oz = 0; oz < 2; oz++) {
                    const typeId = this.getBlock(bx + ox, y + i, bz + oz);
                    if (this.isReplaceable(typeId)) {
                        this.world.setBlockAt(bx + ox, y + i, bz + oz, this.logBlock.getId());
                    }
                }
            }
        }

        const topY = y + height - 1;
        // Main canopy around the 2x2 trunk centre.
        for (let dx = -2; dx <= 3; dx++) {
            for (let dz = -2; dz <= 3; dz++) {
                const cx = dx - 0.5;
                const cz = dz - 0.5;
                const absX = Math.abs(cx);
                const absZ = Math.abs(cz);
                if (absX <= 2.5 && absZ <= 2.5 && !(absX === 2.5 && absZ === 2.5)) {
                    this.setLeaves(bx + dx, topY, bz + dz);
                }
            }
        }
        // One layer above: 4x4 with corners trimmed.
        for (let dx = -1; dx <= 2; dx++) {
            for (let dz = -1; dz <= 2; dz++) {
                const cx = Math.abs(dx - 0.5);
                const cz = Math.abs(dz - 0.5);
                if (cx === 1.5 && cz === 1.5) continue;
                this.setLeaves(bx + dx, topY + 1, bz + dz);
            }
        }
        if (this.random.nextInt(2) === 0) {
            for (let ox = 0; ox < 2; ox++) {
                for (let oz = 0; oz < 2; oz++) {
                    this.setLeaves(bx + ox, topY + 2, bz + oz);
                }
            }
        }
        // Drop a few leaf clusters below the canopy edge.
        for (let dx = -3; dx <= 4; dx++) {
            for (let dz = -3; dz <= 4; dz++) {
                const cx = Math.abs(dx - 0.5);
                const cz = Math.abs(dz - 0.5);
                if (cx === 3.5 && cz === 3.5) continue;
                if (Math.abs(cx - 2.5) < 0.6 || Math.abs(cz - 2.5) < 0.6) {
                    this.setLeaves(bx + dx, topY - 1, bz + dz);
                }
            }
        }
        return true;
    }
}
