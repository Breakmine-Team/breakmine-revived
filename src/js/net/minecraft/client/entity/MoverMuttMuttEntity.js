import MuttMuttEntity from './MuttMuttEntity.js';
import MoverMuttGroup from './MoverMuttGroup.js';
import Block from '../world/block/Block.js';
import { BlockRegistry } from '../world/block/BlockRegistry.js';
import MathHelper from '../../util/MathHelper.js';
import ItemEntity from './ItemEntity.js';
import ClientDropItemPacket from '../network/packet/play/client/ClientDropItemPacket.js';

let blockedPickupIds = null;

function getBlockedPickupIds() {
    if (blockedPickupIds === null) {
        blockedPickupIds = new Set([
            BlockRegistry.BEDROCK.getId(),
            BlockRegistry.OBSIDIAN.getId(),
            BlockRegistry.CRYING_OBSIDIAN.getId(),
            BlockRegistry.SAND.getId(),
            BlockRegistry.RED_SAND.getId(),
            BlockRegistry.GRAVEL.getId(),
            BlockRegistry.MUTT_SCAFFOLDING.getId()
        ]);
    }
    return blockedPickupIds;
}

const TAUNT_SOUND_FILES = ['taunt1.wav', 'taunt2.wav', 'taunt3.wav', 'taunt4.wav'];
const RECENT_PLACEMENT_BONUS = 1000;
const WANTED_BLOCK_BONUS = 500;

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

export default class MoverMuttMuttEntity extends MuttMuttEntity {
    static name = 'MoverMuttMuttEntity';
    static NETWORK_TYPE = 'MoverMuttMutt';
    static MAX_HEALTH = 10;

    static CARRY_TICKS = 20 * 20;
    static CARRY_DISTANCE = 5;
    static PICK_SEARCH_RADIUS = 64;
    static CARRY_WANDER_RADIUS = 8;
    static MAX_GOAL_PATH_ATTEMPTS = 3;
    static MAX_SEARCH_CANDIDATES = 32;
    static SEARCH_BATCH = 500;
    static MAX_PATH_NODES = 900;

    constructor(minecraft, world, id, x = 0, y = 0, z = 0) {
        super(minecraft, world, id, x, y, z);

        this.texname = '-hardhat';
        this.health = MoverMuttMuttEntity.MAX_HEALTH;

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

        this.group = null;
        this.groupTask = null;
        this.groupRole = null;
        this.groupCooldown = 0;
        this.searchState = null;

        this.failedPickups = new Map();
        this.lastSafeX = x;
        this.lastSafeY = y;
        this.lastSafeZ = z;
    }

    die() {
        if (!this.remote && this.carriedBlockId !== 0) {
            const blockId = this.carriedBlockId;
            this.carriedBlockId = 0;
            this.carriedBlockData = 0;
            this.carryTicks = 0;

            const minecraft = this.minecraft;
            if (minecraft && this.world) {
                const isSingle = typeof minecraft.isSingleplayer !== 'function' || minecraft.isSingleplayer();
                if (isSingle && typeof this.world.addEntity === 'function') {
                    this.world.addEntity(new ItemEntity(
                        minecraft, this.world, blockId,
                        this.x, this.y + 0.4, this.z
                    ));
                } else if (!isSingle) {
                    const handler = minecraft.playerController?.getNetworkHandler?.();
                    if (handler && typeof handler.sendPacket === 'function') {
                        handler.sendPacket(new ClientDropItemPacket(
                            blockId,
                            Math.floor(this.x), Math.floor(this.y + 0.4), Math.floor(this.z)
                        ));
                    }
                }
            }
        }
        super.die();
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

        if (this.onGround && this.y > 0.5) {
            const bx = MathHelper.floor(this.x);
            const by = MathHelper.floor(this.y - 0.05);
            const bz = MathHelper.floor(this.z);
            const ground = Block.getById(this.world.getBlockAt(bx, by, bz));
            if (ground && typeof ground.isSolid === 'function' && ground.isSolid()) {
                this.lastSafeX = this.x;
                this.lastSafeY = this.y;
                this.lastSafeZ = this.z;
            }
        }

        this.checkVoidRecovery();

        if (!this.group) {
            this.updateBlockMoving();
        }
    }

    checkVoidRecovery() {
        if (this.remote || !Number.isFinite(this.x) || !Number.isFinite(this.y) || !Number.isFinite(this.z)) {
            return;
        }
        const inVoid = this.y <= 0.06;
        const fellTooFar = this.lastSafeY > 1 && this.y < this.lastSafeY - 20;
        if (!inVoid && !fellTooFar) {
            return;
        }

        let targetX = this.lastSafeX;
        let targetY = this.lastSafeY;
        let targetZ = this.lastSafeZ;
        if (!Number.isFinite(targetX) || !Number.isFinite(targetY) || !Number.isFinite(targetZ) || targetY <= 1) {
            const bx = MathHelper.floor(this.x);
            const bz = MathHelper.floor(this.z);
            const surface = this.world && typeof this.world.getHeightAt === 'function'
                ? this.world.getHeightAt(bx, bz)
                : 0;
            targetX = bx + 0.5;
            targetZ = bz + 0.5;
            targetY = surface > 0 ? surface + 1 : 80;
        }

        if (this.group && this.groupTask) {
            this.group.releaseTask(this, true);
        } else {
            this.clearGoal();
        }
        this.setPositionAndRotation(targetX, targetY, targetZ, this.rotationYaw, 0);
        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
        this.fallDistance = 0;
        this.onGround = true;
        this.lastSafeX = targetX;
        this.lastSafeY = targetY;
        this.lastSafeZ = targetZ;
    }

    clearGoal() {
        this.goal = null;
        this.goalCooldown = 0;
        this.wanderMode = false;
        this.searchState = null;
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

    isMobGriefingAllowed() {
        const world = this.world;
        if (!world) {
            return true;
        }
        if (world.allowMobGriefing === false) {
            return false;
        }
        return world.minecraft?.serverRules?.allowMobGriefing !== false;
    }

    updateAI() {
        if (this.isDead) {
            return;
        }

        if (!this.isMobGriefingAllowed()) {
            this.wanderFreely();
            return;
        }

        if (this.updateGroupAI()) {
            return;
        }

        if (this.carriedBlockId === 0) {
            this.updatePickUpAI();
        } else {
            this.updateCarryAI();
        }
    }

    updateGroupAI() {
        const group = MoverMuttGroup.tryJoin(this);
        if (group === null) {
            if (this.group) {
                this.group = null;
                this.groupTask = null;
                this.groupRole = null;
                this.groupCooldown = 0;
                this.clearGoal();
            }
            return false;
        }

        this.group = group;
        group.tickMember(this);
        return true;
    }

    playTauntSound() {
        if (TAUNT_SOUND_FILES.length === 0) {
            return;
        }
        const file = TAUNT_SOUND_FILES[Math.floor(Math.random() * TAUNT_SOUND_FILES.length)];
        this.playMuttSound(file, 1.4, 0.9 + Math.random() * 0.2);
    }

    isCloseToPlayer(x, y, z, radius = 8) {
        const player = this.minecraft?.player || (this.world && this.world.minecraft ? this.world.minecraft.player : null);
        if (!player) {
            return false;
        }
        const dx = x + 0.5 - player.x;
        const dy = y + 0.5 - (player.y + 0.9);
        const dz = z + 0.5 - player.z;
        return dx * dx + dy * dy + dz * dz <= radius * radius;
    }

    wanderFreely() {
        this.searchState = null;
        if (this.path === null) {
            if (this.aiTimer > 0) {
                this.aiTimer--;
                this.stopMoving();
                return;
            }
            this.startWander();
            return;
        }
        if (!this.followPath(0.5)) {
            this.finishWander();
        }
    }

    canStandAt(x, y, z) {
        const ground = Block.getById(this.world.getBlockAt(x, y - 1, z));
        if (!ground) {
            return false;
        }
        const standable = (typeof ground.isSolid === 'function' && ground.isSolid())
            || ground.isScaffolding === true;
        if (!standable) {
            return false;
        }
        if ((typeof ground.isLiquid === 'function' && ground.isLiquid())
            || (typeof ground.isLava === 'function' && ground.isLava())) {
            return false;
        }
        return this.isPassableAt(x, y, z);
    }

    followPath(speed) {
        let waypoint = this.path[this.pathIndex];
        if (waypoint === undefined) {
            return false;
        }

        let dx = waypoint.x + 0.5 - this.x;
        let dz = waypoint.z + 0.5 - this.z;
        let groundY = Math.floor(this.y + 0.05);

        if (dx * dx + dz * dz < 0.16 && waypoint.y <= groundY) {
            this.pathIndex++;
            if (this.pathIndex >= this.path.length) {
                return false;
            }

            waypoint = this.path[this.pathIndex];
            dx = waypoint.x + 0.5 - this.x;
            dz = waypoint.z + 0.5 - this.z;
            groundY = Math.floor(this.y + 0.05);
        }

        if (Math.abs(dx) < 0.05 && Math.abs(dz) < 0.05) {
            this.moveForward = 0.0;
        } else {
            this.rotationYaw = MathHelper.toDegrees(Math.atan2(-dx, dz));
            this.moveForward = speed;
        }

        this.updateJumpForWaypoint(waypoint);

        if (!this.checkProgress()) {
            if (this.path && this.path.target) {
                this.markTargetFailed(this.path.target);
            }
            return false;
        }
        return true;
    }

    updatePickUpAI() {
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

            const result = this.ensurePickUpSearch(null, MoverMuttMuttEntity.PICK_SEARCH_RADIUS);
            if (result === 'pending') {
                this.stopMoving();
                return;
            }
            if (result === 'empty') {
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

    ensurePickUpSearch(preferredIds = null, radius = MoverMuttMuttEntity.PICK_SEARCH_RADIUS) {
        const world = this.world;
        if (!world || typeof world.getBlockAt !== 'function') {
            this.searchState = null;
            return 'empty';
        }

        if (!this.searchState) {
            this.searchState = {
                preferredIds: preferredIds || null,
                offsets: getScanOffsets(radius),
                index: 0,
                baseX: MathHelper.floor(this.x),
                baseY: MathHelper.floor(this.y + 0.05),
                baseZ: MathHelper.floor(this.z),
                candidates: []
            };
        }

        const state = this.searchState;
        const end = Math.min(state.offsets.length, state.index + MoverMuttMuttEntity.SEARCH_BATCH);

        const consider = (candidate, offset) => {
            if (candidate === null) {
                return;
            }
            const key = candidate.x + "," + candidate.y + "," + candidate.z;
            const failedUntil = this.failedPickups.get(key);
            if (failedUntil !== undefined) {
                if (failedUntil > this.ticksExisted) {
                    return;
                }
                this.failedPickups.delete(key);
            }
            let score = offset.d;
            if (candidate.recent) {
                score -= RECENT_PLACEMENT_BONUS;
            }
            if (state.preferredIds && state.preferredIds.has(candidate.typeId)) {
                score -= WANTED_BLOCK_BONUS;
            }
            if (candidate.recent || (state.preferredIds && state.preferredIds.has(candidate.typeId))) {
                state.priorityFound = true;
            }
            this.addSearchCandidate(state, { candidate, score, distance: offset.d });
        };

        for (; state.index < end; state.index++) {
            if (state.priorityFound) {
                state.index = state.offsets.length;
                break;
            }
            const offset = state.offsets[state.index];
            const bx = state.baseX + offset.dx;
            const bz = state.baseZ + offset.dz;
            const surfaceY = typeof world.getHeightAt === 'function' ? world.getHeightAt(bx, bz) : 0;

            for (let dy = 0; dy <= 2; dy++) {
                const by = state.baseY + dy;
                if (surfaceY > 0 && by >= surfaceY && by <= surfaceY + 1) {
                    continue;
                }
                consider(this.getPickUpCandidate(world, bx, by, bz), offset);
            }

            if (surfaceY > 0) {
                consider(this.getPickUpCandidate(world, bx, surfaceY, bz), offset);
                consider(this.getPickUpCandidate(world, bx, surfaceY + 1, bz), offset);
            }
        }

        if (state.priorityFound && state.index < state.offsets.length) {
            state.index = state.offsets.length;
        }
        if (state.index < state.offsets.length) {
            return 'pending';
        }

        this.searchState = null;
        const planned = this.planPickUpFromCandidates(state.candidates);
        if (this.failedPickups.size > 128) {
            for (const [key, until] of this.failedPickups) {
                if (until <= this.ticksExisted) {
                    this.failedPickups.delete(key);
                }
            }
        }
        return planned ? 'found' : 'empty';
    }

    addSearchCandidate(state, entry) {
        const candidates = state.candidates;
        const limit = MoverMuttMuttEntity.MAX_SEARCH_CANDIDATES;

        if (candidates.length < limit) {
            candidates.push(entry);
            return;
        }

        let worstIndex = 0;
        for (let i = 1; i < candidates.length; i++) {
            const a = candidates[i];
            const b = candidates[worstIndex];
            if (a.score > b.score || (a.score === b.score && a.distance > b.distance)) {
                worstIndex = i;
            }
        }

        const worst = candidates[worstIndex];
        if (entry.score < worst.score || (entry.score === worst.score && entry.distance < worst.distance)) {
            candidates[worstIndex] = entry;
        }
    }

    planPickUpGoal(preferredIds = null, radius = MoverMuttMuttEntity.PICK_SEARCH_RADIUS) {
        const previous = this.searchState;
        this.searchState = null;
        let result = this.ensurePickUpSearch(preferredIds, radius);
        while (result === 'pending') {
            result = this.ensurePickUpSearch(preferredIds, radius);
        }
        this.searchState = previous;
        return result === 'found';
    }

    planPickUpFromCandidates(candidates) {
        if (candidates.length === 0) {
            return false;
        }

        candidates.sort((a, b) => (a.score - b.score) || (a.distance - b.distance));

        let pathAttempts = 0;
        for (const entry of candidates) {
            const candidate = entry.candidate;
            const bx = candidate.x;
            const by = candidate.y;
            const bz = candidate.z;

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
                this.failedPickups.set(bx + "," + by + "," + bz, this.ticksExisted + 400);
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

    tryPickUpBlockAboveHead(preferredIds = null) {
        const world = this.world;
        if (!world || typeof world.getBlockAt !== 'function') {
            return false;
        }
        if (!this.isMobGriefingAllowed()) {
            return false;
        }

        const target = this.findPickUpTarget(world, preferredIds);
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
        if (target.recent && this.isCloseToPlayer(target.x, target.y, target.z)) {
            this.playTauntSound();
        }
        return true;
    }

    findPickUpTarget(world, preferredIds = null) {
        const baseX = MathHelper.floor(this.x);
        const baseZ = MathHelper.floor(this.z);
        const headY = MathHelper.floor(this.y + this.height - 0.001);
        let best = null;
        let bestRank = Infinity;

        const consider = (candidate) => {
            if (candidate === null) {
                return false;
            }
            let rank = 2;
            if (preferredIds && preferredIds.has(candidate.typeId)) {
                rank = 1;
            }
            if (candidate.recent) {
                rank = 0;
            }
            if (rank < bestRank) {
                bestRank = rank;
                best = candidate;
            }
            return rank === 0;
        };

        for (let radius = 0; radius <= 1; radius++) {
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dz = -radius; dz <= radius; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) {
                        continue;
                    }

                    const x = baseX + dx;
                    const z = baseZ + dz;

                    if (consider(this.getPickUpCandidate(world, x, headY + 1, z))) {
                        return best;
                    }

                    if (radius === 0) {
                        continue;
                    }

                    if (consider(this.getPickUpCandidate(world, x, headY, z))) {
                        return best;
                    }
                }
            }
        }

        return best;
    }

    getPickUpCandidate(world, x, y, z) {
        if (this.isIgnoredPickup(x, y, z)) {
            return null;
        }

        if (this.group && typeof this.group.isProtectedBlock === 'function'
            && this.group.isProtectedBlock(x, y, z)) {
            return null;
        }

        const typeId = world.getBlockAt(x, y, z);
        if (!typeId) {
            return null;
        }

        if (getBlockedPickupIds().has(typeId)) {
            return null;
        }

        const block = Block.getById(typeId);
        if (block === null || block === undefined) {
            return null;
        }
        if (typeof block.isLiquid === 'function' && block.isLiquid()) {
            return null;
        }
        if (typeof block.isLava === 'function' && block.isLava()) {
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
                : 0,
            recent: typeof world.isRecentPlayerPlacement === 'function'
                && world.isRecentPlayerPlacement(x, y, z)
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
        this.group = null;
        this.groupTask = null;
        this.groupRole = null;
        this.groupCooldown = 0;
        this.failedPickups.clear();
        this.failedPaths.clear();
        this.lastSafeX = this.x;
        this.lastSafeY = this.y;
        this.lastSafeZ = this.z;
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
