import MuttMuttEntity from './MuttMuttEntity.js';
import Block from '../world/block/Block.js';
import MathHelper from '../../util/MathHelper.js';

const SCAN_OFFSETS = new Map();

function getScanOffsets(radius) {
    let offsets = SCAN_OFFSETS.get(radius);
    if (offsets !== undefined) {
        return offsets;
    }

    offsets = [];
    for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
            const d = dx * dx + dz * dz;
            if (d === 0 || d > radius * radius) {
                continue;
            }
            offsets.push({dx, dz, d});
        }
    }
    offsets.sort((a, b) => a.d - b.d);

    SCAN_OFFSETS.set(radius, offsets);
    return offsets;
}

/**
 * Mutt Mutt variant that picks up a block, carries it for at least 20 seconds
 * and at least 5 blocks away, then puts it down in front of itself.
 * It picks targets and pathfinds to them instead of walking around randomly.
 */
export default class MoverMuttMuttEntity extends MuttMuttEntity {
    static name = 'MoverMuttMuttEntity';
    static NETWORK_TYPE = 'MoverMuttMutt';

    static CARRY_TICKS = 20 * 20;
    static CARRY_DISTANCE = 5;
    static PICK_SEARCH_RADIUS = 6;
    static CARRY_WANDER_RADIUS = 8;
    static MAX_GOAL_PATH_ATTEMPTS = 3;

    constructor(minecraft, world, id, x = 0, y = 0, z = 0) {
        super(minecraft, world, id, x, y, z);

        this.texname = '-hardhat';

        this.carriedBlockId = 0;
        this.carriedBlockData = 0;

        this.carryTicks = 0;
        this.pickupX = 0;
        this.pickupY = 0;
        this.pickupZ = 0;

        this.moveBlockTimer = 10;
        this.goal = null;
        this.goalCooldown = Math.floor(Math.random() * 20);
        this.wanderMode = false;

        this.hasIgnorePickup = false;
        this.ignorePickupX = 0;
        this.ignorePickupY = 0;
        this.ignorePickupZ = 0;
    }

    onLivingUpdate() {
        if (this.remote) {
            this.interpolateRemote();
            return;
        }

        if (this.carriedBlockId !== 0) {
            this.carryTicks++;
        }

        super.onLivingUpdate();

        if (this.isDead) {
            return;
        }

        this.updateBlockMoving();
    }

    clearGoal() {
        this.goal = null;
        this.goalCooldown = 0;
        this.wanderMode = false;
        this.clearPath();
    }

    setIgnorePickup(x, y, z) {
        this.hasIgnorePickup = true;
        this.ignorePickupX = x;
        this.ignorePickupY = y;
        this.ignorePickupZ = z;
    }

    isIgnoredPickup(x, y, z) {
        return this.hasIgnorePickup
            && this.ignorePickupX === x
            && this.ignorePickupY === y
            && this.ignorePickupZ === z;
    }

    updateAI() {
        if (this.isDead) {
            return;
        }

        if (this.carriedBlockId === 0) {
            this.updatePickUpAI();
        } else {
            this.updateCarryAI();
        }
    }

    updatePickUpAI() {
        // Forget the block we just placed once we are far enough away.
        if (this.hasIgnorePickup) {
            const dx = this.x - (this.ignorePickupX + 0.5);
            const dy = this.y - this.ignorePickupY;
            const dz = this.z - (this.ignorePickupZ + 0.5);
            if (dx * dx + dy * dy + dz * dz > 6.25) {
                this.hasIgnorePickup = false;
            }
        }

        if (this.wanderMode) {
            this.updatePickUpWanderAI();
            return;
        }

        if (this.goal !== null) {
            const goal = this.goal;
            if (this.getPickUpCandidate(this.world, goal.blockX, goal.blockY, goal.blockZ) === null) {
                this.clearGoal();
                this.goalCooldown = 10;
            }
        }

        if (this.goal === null) {
            if (this.goalCooldown > 0) {
                this.goalCooldown--;
                this.stopMoving();
                return;
            }

            if (!this.planPickUpGoal()) {
                // No block is available: wander randomly until the next search.
                if (!this.startPickUpWander()) {
                    this.goalCooldown = 40 + Math.floor(Math.random() * 40);
                    this.stopMoving();
                }
                return;
            }
        }

        if (this.path === null || this.pathIndex >= this.path.length) {
            this.stopMoving();
            this.tryPickUpBlockAboveHead();
            if (this.carriedBlockId === 0) {
                this.clearGoal();
                this.goalCooldown = 15 + Math.floor(Math.random() * 15);
            } else {
                this.clearGoal();
            }
            return;
        }

        if (!this.followPath(0.55)) {
            this.stopMoving();
            this.clearGoal();
            this.goalCooldown = 10;
        }
    }

    startPickUpWander() {
        const target = this.pickRandomTarget();
        if (target === null) {
            return false;
        }

        const path = this.findPath(target);
        if (path === null) {
            return false;
        }

        this.wanderMode = true;
        this.goal = null;
        this.path = path;
        this.pathIndex = 0;
        this.resetProgress();
        return true;
    }

    updatePickUpWanderAI() {
        if (this.tryPickUpBlockAboveHead()) {
            this.wanderMode = false;
            return;
        }

        if (this.path === null || this.pathIndex >= this.path.length) {
            this.wanderMode = false;
            this.clearPath();
            this.stopMoving();
            this.goalCooldown = 10 + Math.floor(Math.random() * 20);
            return;
        }

        if (!this.followPath(0.5)) {
            this.wanderMode = false;
            this.clearPath();
            this.stopMoving();
            this.goalCooldown = 10 + Math.floor(Math.random() * 20);
        }
    }

    planPickUpGoal() {
        const world = this.world;
        if (!world || typeof world.getBlockAt !== 'function') {
            return false;
        }

        const baseX = MathHelper.floor(this.x);
        const baseY = MathHelper.floor(this.y + 0.05);
        const baseZ = MathHelper.floor(this.z);
        const offsets = getScanOffsets(MoverMuttMuttEntity.PICK_SEARCH_RADIUS);

        let pathAttempts = 0;

        for (const offset of offsets) {
            const bx = baseX + offset.dx;
            const bz = baseZ + offset.dz;

            for (let dy = 0; dy <= 2; dy++) {
                const by = baseY + dy;
                if (this.getPickUpCandidate(world, bx, by, bz) === null) {
                    continue;
                }

                const stand = this.findPickUpStand(bx, by, bz);
                if (stand === null) {
                    continue;
                }

                pathAttempts++;
                if (pathAttempts > MoverMuttMuttEntity.MAX_GOAL_PATH_ATTEMPTS) {
                    return false;
                }

                const path = this.findPath(stand);
                if (path === null) {
                    continue;
                }

                this.goal = {
                    type: 'pickup',
                    blockX: bx,
                    blockY: by,
                    blockZ: bz,
                    standX: stand.x,
                    standY: stand.y,
                    standZ: stand.z
                };
                this.path = path;
                this.pathIndex = 0;
                this.resetProgress();
                return true;
            }
        }

        return false;
    }

    findPickUpStand(bx, by, bz) {
        let best = null;
        let bestDist = Infinity;

        const consider = (x, y, z) => {
            if (!this.canStandAt(x, y, z)) {
                return;
            }

            const dx = x + 0.5 - this.x;
            const dz = z + 0.5 - this.z;
            const dy = y - this.y;
            const dist = dx * dx + dz * dz + dy * dy * 4;
            if (dist < bestDist) {
                bestDist = dist;
                best = {x, y, z};
            }
        };

        // Stand under the block, or in the 3x3 area next to it.
        consider(bx, by - 1, bz);
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                if (dx === 0 && dz === 0) {
                    continue;
                }
                consider(bx + dx, by, bz + dz);
            }
        }

        return best;
    }

    isFarEnoughFromPickup() {
        const dx = this.x - this.pickupX;
        const dz = this.z - this.pickupZ;
        return dx * dx + dz * dz >= MoverMuttMuttEntity.CARRY_DISTANCE * MoverMuttMuttEntity.CARRY_DISTANCE;
    }

    updateCarryAI() {
        if (this.carryTicks >= MoverMuttMuttEntity.CARRY_TICKS && this.isFarEnoughFromPickup()) {
            this.stopMoving();
            if (this.tryPlaceCarriedBlockFacing()) {
                this.clearGoal();
                this.goalCooldown = 10;
                return;
            }
        }

        if (this.goal === null) {
            if (this.goalCooldown > 0) {
                this.goalCooldown--;
                this.stopMoving();
                return;
            }

            if (!this.planCarryWanderGoal()) {
                this.goalCooldown = 30 + Math.floor(Math.random() * 40);
                this.stopMoving();
                return;
            }
        }

        if (this.path === null || this.pathIndex >= this.path.length) {
            this.clearGoal();
            this.stopMoving();
            this.goalCooldown = 5;
            return;
        }

        if (!this.followPath(0.5)) {
            this.clearGoal();
            this.stopMoving();
            this.goalCooldown = 5;
        }
    }

    planCarryWanderGoal() {
        const world = this.world;
        if (!world || typeof world.getBlockAt !== 'function') {
            return false;
        }

        const baseY = MathHelper.floor(this.y + 0.05);
        const radius = MoverMuttMuttEntity.CARRY_WANDER_RADIUS;
        const minDist = MoverMuttMuttEntity.CARRY_DISTANCE + 0.6;
        const minDistSq = minDist * minDist;

        let dirX = this.x - this.pickupX;
        let dirZ = this.z - this.pickupZ;
        let length = Math.sqrt(dirX * dirX + dirZ * dirZ);
        if (length > 0.001) {
            dirX /= length;
            dirZ /= length;
        } else {
            const angle = Math.random() * Math.PI * 2;
            dirX = Math.cos(angle);
            dirZ = Math.sin(angle);
        }

        const candidates = [];

        for (let attempt = 0; attempt < 24; attempt++) {
            const spread = (Math.random() - 0.5) * 2.0;
            const cos = Math.cos(spread);
            const sin = Math.sin(spread);
            const ax = dirX * cos - dirZ * sin;
            const az = dirX * sin + dirZ * cos;
            const reach = 3 + Math.random() * (radius - 3);
            const x = Math.round(this.x + ax * reach);
            const z = Math.round(this.z + az * reach);

            const awayX = x - this.pickupX;
            const awayZ = z - this.pickupZ;
            const awaySq = awayX * awayX + awayZ * awayZ;
            if (awaySq < minDistSq) {
                continue;
            }

            let standY = null;
            for (let y = baseY + 2; y >= baseY - 4; y--) {
                if (this.canStandAt(x, y, z)) {
                    standY = y;
                    break;
                }
            }
            if (standY === null) {
                continue;
            }

            const dx = x + 0.5 - this.x;
            const dz = z + 0.5 - this.z;
            const nearSq = dx * dx + dz * dz;
            if (nearSq < 4) {
                continue;
            }

            candidates.push({x, y: standY, z, score: -nearSq});
        }

        candidates.sort((a, b) => b.score - a.score);

        let attempts = 0;
        for (const candidate of candidates) {
            attempts++;
            if (attempts > MoverMuttMuttEntity.MAX_GOAL_PATH_ATTEMPTS) {
                break;
            }

            const path = this.findPath(candidate);
            if (path === null) {
                continue;
            }

            this.goal = {type: 'carry', x: candidate.x, y: candidate.y, z: candidate.z};
            this.path = path;
            this.pathIndex = 0;
            this.resetProgress();
            return true;
        }

        return false;
    }

    updateBlockMoving() {
        if (this.moveBlockTimer > 0) {
            this.moveBlockTimer--;
            return;
        }

        if (this.carriedBlockId !== 0) {
            this.moveBlockTimer = 5;
            return;
        }

        if (this.tryPickUpBlockAboveHead()) {
            this.moveBlockTimer = 20;
        } else {
            this.moveBlockTimer = 5;
        }
    }

    tryPickUpBlockAboveHead() {
        const world = this.world;
        if (!world || typeof world.getBlockAt !== 'function') {
            return false;
        }

        const target = this.findPickUpTarget(world);
        if (target === null) {
            return false;
        }

        this.carriedBlockId = target.typeId;
        this.carriedBlockData = target.blockData;
        this.carryTicks = 0;
        this.pickupX = this.x;
        this.pickupY = this.y;
        this.pickupZ = this.z;

        world.setBlockAt(target.x, target.y, target.z, 0, 0);
        this.sendBlockEdit(target.x, target.y, target.z, 0, 0);
        this.wanderMode = false;
        this.clearGoal();
        return true;
    }

    findPickUpTarget(world) {
        const baseX = MathHelper.floor(this.x);
        const baseZ = MathHelper.floor(this.z);
        const headY = MathHelper.floor(this.y + this.height - 0.001);

        // Check the block above the head first, then the 3x3 area
        // around the mutt: the layer above its head and its own body layer.
        for (let radius = 0; radius <= 1; radius++) {
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dz = -radius; dz <= radius; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) {
                        continue;
                    }

                    const x = baseX + dx;
                    const z = baseZ + dz;

                    const above = this.getPickUpCandidate(world, x, headY + 1, z);
                    if (above !== null) {
                        return above;
                    }

                    if (radius === 0) {
                        continue;
                    }

                    const side = this.getPickUpCandidate(world, x, headY, z);
                    if (side !== null) {
                        return side;
                    }
                }
            }
        }

        return null;
    }

    getPickUpCandidate(world, x, y, z) {
        if (this.isIgnoredPickup(x, y, z)) {
            return null;
        }

        const typeId = world.getBlockAt(x, y, z);
        if (!typeId) {
            return null;
        }

        const block = Block.getById(typeId);
        if (block === null || block === undefined) {
            return null;
        }
        if (typeof block.isLiquid === 'function' && block.isLiquid()) {
            return null;
        }
        if (typeof block.hasBlockEntity === 'function' && block.hasBlockEntity()) {
            return null;
        }
        if (typeof block.getHardness === 'function' && block.getHardness() < 0) {
            return null;
        }

        return {
            x: x,
            y: y,
            z: z,
            typeId: typeId,
            blockData: typeof world.getBlockDataAt === 'function'
                ? world.getBlockDataAt(x, y, z) || 0
                : 0
        };
    }

    isPlaceTargetValid(x, y, z) {
        const world = this.world;
        if (!world || typeof world.getBlockAt !== 'function') {
            return false;
        }

        const targetId = world.getBlockAt(x, y, z);
        const targetBlock = Block.getById(targetId);
        const isReplaceable = targetId === 0
            || (targetBlock && typeof targetBlock.isReplaceable === 'function'
                && targetBlock.isReplaceable(world, x, y, z));
        if (!isReplaceable) {
            return false;
        }

        const belowBlock = Block.getById(world.getBlockAt(x, y - 1, z));
        if (!belowBlock || typeof belowBlock.isSolid !== 'function' || !belowBlock.isSolid()) {
            return false;
        }

        const player = this.minecraft ? this.minecraft.player : null;
        if (player && MathHelper.floor(player.x) === x && MathHelper.floor(player.z) === z) {
            const playerY = MathHelper.floor(player.y);
            if (y === playerY || y === playerY + 1) {
                return false;
            }
        }

        return true;
    }

    tryPlaceCarriedBlockFacing() {
        const baseX = MathHelper.floor(this.x);
        const baseY = MathHelper.floor(this.y);
        const baseZ = MathHelper.floor(this.z);

        const yaw = MathHelper.toRadians(this.rotationYaw);
        const lookX = -Math.sin(yaw);
        const lookZ = Math.cos(yaw);

        let dirs;
        if (Math.abs(lookX) >= Math.abs(lookZ)) {
            const sign = lookX >= 0 ? 1 : -1;
            dirs = [[sign, 0], [0, 1], [0, -1], [-sign, 0]];
        } else {
            const sign = lookZ >= 0 ? 1 : -1;
            dirs = [[0, sign], [1, 0], [-1, 0], [0, -sign]];
        }

        for (const [dx, dz] of dirs) {
            if (!this.isPlaceTargetValid(baseX + dx, baseY, baseZ + dz)) {
                continue;
            }

            this.rotationYaw = MathHelper.toDegrees(Math.atan2(-dx, dz));
            return this.tryPlaceCarriedBlock();
        }

        return false;
    }

    tryPlaceCarriedBlock() {
        const world = this.world;
        if (!world || typeof world.getBlockAt !== 'function') {
            return false;
        }

        if (this.carryTicks < MoverMuttMuttEntity.CARRY_TICKS) {
            return false;
        }

        if (!this.isFarEnoughFromPickup()) {
            return false;
        }

        const yaw = MathHelper.toRadians(this.rotationYaw);
        const lookX = -Math.sin(yaw);
        const lookZ = Math.cos(yaw);

        let stepX = 0;
        let stepZ = 0;
        if (Math.abs(lookX) >= Math.abs(lookZ)) {
            stepX = lookX >= 0 ? 1 : -1;
        } else {
            stepZ = lookZ >= 0 ? 1 : -1;
        }

        const x = MathHelper.floor(this.x) + stepX;
        const z = MathHelper.floor(this.z) + stepZ;
        const y = MathHelper.floor(this.y);

        if (!this.isPlaceTargetValid(x, y, z)) {
            return false;
        }

        const blockId = this.carriedBlockId;
        const blockData = this.carriedBlockData;

        world.setBlockAt(x, y, z, blockId, blockData);
        this.sendBlockEdit(x, y, z, blockId, blockData);

        // Do not pick up the block we just placed. Walk away first.
        this.setIgnorePickup(x, y, z);

        this.carriedBlockId = 0;
        this.carriedBlockData = 0;
        this.carryTicks = 0;
        this.clearGoal();
        return true;
    }

    writeNetworkState(state) {
        state.carriedBlockId = Math.max(0, Math.trunc(Number(this.carriedBlockId) || 0));
        state.carriedBlockData = Math.max(0, Math.trunc(Number(this.carriedBlockData) || 0));
        state.carryTicks = Math.max(0, Math.trunc(Number(this.carryTicks) || 0));
        state.pickupX = Number.isFinite(this.pickupX) ? this.pickupX : this.x;
        state.pickupY = Number.isFinite(this.pickupY) ? this.pickupY : this.y;
        state.pickupZ = Number.isFinite(this.pickupZ) ? this.pickupZ : this.z;
    }

    readNetworkState(state) {
        const blockId = Math.trunc(Number(state.carriedBlockId));
        if (Number.isFinite(blockId) && blockId >= 0) {
            this.carriedBlockId = Math.min(4095, blockId);
            const blockData = Math.trunc(Number(state.carriedBlockData));
            this.carriedBlockData = Number.isFinite(blockData)
                ? Math.max(0, Math.min(15, blockData))
                : 0;
            const carryTicks = Math.trunc(Number(state.carryTicks));
            this.carryTicks = Number.isFinite(carryTicks) ? Math.max(0, carryTicks) : 0;
            const pickupX = Number(state.pickupX);
            const pickupY = Number(state.pickupY);
            const pickupZ = Number(state.pickupZ);
            if (Number.isFinite(pickupX) && Number.isFinite(pickupY) && Number.isFinite(pickupZ)) {
                this.pickupX = pickupX;
                this.pickupY = pickupY;
                this.pickupZ = pickupZ;
            }
        } else if (this.remote) {
            this.carriedBlockId = 0;
            this.carriedBlockData = 0;
            this.carryTicks = 0;
        }
    }

    resetSimulationState() {
        super.resetSimulationState();
        this.clearGoal();
        this.goal = null;
        this.goalCooldown = 10;
        this.wanderMode = false;
    }

    sendBlockEdit(x, y, z, blockId, metadata) {
        const minecraft = this.minecraft;
        if (!minecraft || typeof minecraft.isSingleplayer !== 'function' || minecraft.isSingleplayer()) {
            return;
        }

        const controller = minecraft.playerController;
        if (!controller || typeof controller.sendJson !== 'function') {
            return;
        }

        controller.sendJson({
            type: 'moverMuttBlock',
            x: x,
            y: y,
            z: z,
            blockId: blockId,
            metadata: metadata
        });
    }
}
