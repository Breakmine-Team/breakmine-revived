import EntityLiving from './EntityLiving.js';
import BoundingBox from '../../util/BoundingBox.js'
import MathHelper from '../../util/MathHelper.js';
import Block from '../world/block/Block.js';
import { BlockRegistry } from '../world/block/BlockRegistry.js';

const AMBIENT_SOUND_FILES = ['mutt1.wav', 'mutt2.wav'];
const RARE_SOUND_FILE = 'ooo.wav';
const PAIN_SOUND_FILE = 'muttpain.wav';
const RARE_SOUND_CHANCE = 0.15;

export default class MuttMuttEntity extends EntityLiving {
    static name = 'MuttMuttEntity';

    static NETWORK_TYPE = 'MuttMutt';
    static WANDER_RADIUS = 8;
    static MAX_PATH_NODES = 250;
    static SYNC_INTERVAL = 10;
    static REMOTE_BLEND = 0.45;
    static REMOTE_SNAP_DISTANCE = 2.5;

    constructor(minecraft, world, id, x = 0, y = 0, z = 0) {
        super(minecraft, world, id);

        this.syncId = MuttMuttEntity.makeSyncId();
        this.remote = false;
        this.ownerEid = null;
        this.remoteTarget = null;

        this.x = x;
        this.y = y;
        this.z = z;

        this.width = (1/16)*8;
        this.height = (1/16)*13;
        this.stepHeight = 0.5;

        this.aiTimer = 20 + Math.floor(Math.random() * 40);
        this.jumpMovementFactor = 0.02;
        this.fallDistance = 0;

        this.ambientSoundTimer = 60 + Math.floor(Math.random() * 140);

        this.path = null;
        this.pathIndex = 0;
        this.failedPaths = new Map();
        this.progressTimer = 0;
        this.lastProgressX = x;
        this.lastProgressY = y;
        this.lastProgressZ = z;

        let width = this.width / 2;
        this.boundingBox = new BoundingBox(
            x - width,
            y,
            z - width,
            x + width,
            y + this.height,
            z + width
        );
    }

    isInWater() {
        return this.world.getBlockAt(MathHelper.floor(this.x), MathHelper.floor(this.y), MathHelper.floor(this.z)) === BlockRegistry.WATER.getId();
    }

    onLivingUpdate() {
        if (this.remote) {
            this.interpolateRemote();
            return;
        }

        if (this.ticksExisted === 1
            || this.ticksExisted % MuttMuttEntity.SYNC_INTERVAL === 0) {
            this.sendNetworkState();
        }

        this.updateAI();
        this.updateAmbientSound();
        super.onLivingUpdate();
    }

    updateAmbientSound() {
        if (this.isDead) {
            return;
        }

        if (this.ambientSoundTimer > 0) {
            this.ambientSoundTimer--;
            return;
        }

        this.ambientSoundTimer = 100 + Math.floor(Math.random() * 160);
        const file = Math.random() < RARE_SOUND_CHANCE
            ? RARE_SOUND_FILE
            : AMBIENT_SOUND_FILES[Math.floor(Math.random() * AMBIENT_SOUND_FILES.length)];
        this.playMuttSound(file, 1.2, 0.85 + Math.random() * 0.3);
    }

    playHurtSound(damage) {
        if (!(damage > 0) || this === this.minecraft?.player) {
            return;
        }
        this.playMuttSound(PAIN_SOUND_FILE, 1.5, 0.9 + Math.random() * 0.2);
    }

    playMuttSound(file, volume, pitch) {
        const soundManager = this.minecraft?.soundManager;
        if (!soundManager || typeof soundManager.playSoundFile !== 'function') {
            return;
        }
        soundManager.playSoundFile(
            'mob.muttmutt.' + file,
            'sound/mob/muttmutt/' + file,
            this.x,
            this.y + 0.5,
            this.z,
            volume,
            pitch
        );
    }

    die() {
        if (!this.remote) {
            this.sendNetworkState({type: 'mutt:remove', id: this.syncId});
        }
        this.isDead = true;
        if (this.world && typeof this.world.removeEntityById === 'function') {
            this.world.removeEntityById(this.id);
        }
    }

    jump() {
        this.motionY = 0.42;
    }

    getBlockSlipperiness() {
        if (!this.onGround) {
            return 1.0;
        }

        const block = Block.getById(this.world.getBlockAt(
            MathHelper.floor(this.x),
            MathHelper.floor(this.y - 0.2),
            MathHelper.floor(this.z)
        ));

        if (block && block.slipperiness !== undefined) {
            return block.slipperiness;
        }

        return 0.6;
    }

    getAIMoveSpeed() {
        return 0.1;
    }

    moveRelative(forward, up, strafe, friction) {
        let distance = strafe * strafe + up * up + forward * forward;

        if (distance < 0.0001) {
            return;
        }

        distance = Math.sqrt(distance);
        if (distance < 1.0) {
            distance = 1.0;
        }

        distance = friction / distance;
        strafe *= distance;
        up *= distance;
        forward *= distance;

        const yawRadians = MathHelper.toRadians(this.rotationYaw + 180);
        const sin = Math.sin(yawRadians);
        const cos = Math.cos(yawRadians);

        this.motionX += strafe * cos - forward * sin;
        this.motionY += up;
        this.motionZ += forward * cos + strafe * sin;
    }

    travel(forward, vertical, strafe) {
        const slipperinessIn = this.getBlockSlipperiness() * 0.91;
        const acceleration = 0.16277136 / (slipperinessIn * slipperinessIn * slipperinessIn);
        const friction = this.onGround ? this.getAIMoveSpeed() * acceleration : this.jumpMovementFactor;

        this.moveRelative(forward, vertical, strafe, friction);

        const slipperiness = this.getBlockSlipperiness() * 0.91;

        this.collision = this.moveCollide(-this.motionX, this.motionY, -this.motionZ);

        this.motionY -= 0.08;
        this.motionX *= slipperiness;
        this.motionY *= 0.98;
        this.motionZ *= slipperiness;

        if (this.onGround) {
            this.fallDistance = 0;
        } else if (this.motionY < 0) {
            this.fallDistance -= this.motionY;
        }
    }

    travelInWater(forward, vertical, strafe) {
        this.moveRelative(forward, vertical, strafe, 0.02);

        this.collision = this.moveCollide(-this.motionX, this.motionY, -this.motionZ);

        this.motionX *= 0.8;
        this.motionZ *= 0.8;

        if (this.isHeadInWater()) {
            this.motionY = Math.min(0.08, this.motionY + 0.04);
        } else {
            this.motionY *= 0.8;
        }
    }

    isHeadInWater() {
        return this.world.getBlockAt(
            MathHelper.floor(this.x),
            MathHelper.floor(this.y + this.height),
            MathHelper.floor(this.z)
        ) === BlockRegistry.WATER.getId();
    }

    updateAI() {
        if (this.isDead) {
            return;
        }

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

    stopMoving() {
        this.moveForward = 0.0;
        this.jumping = false;
    }

    clearPath() {
        this.path = null;
        this.pathIndex = 0;
    }

    resetProgress() {
        this.progressTimer = 0;
        this.lastProgressX = this.x;
        this.lastProgressY = this.y;
        this.lastProgressZ = this.z;
    }

    startWander() {
        const target = this.pickRandomTarget();
        if (target === null) {
            this.finishWander();
            return;
        }

        const path = this.findPath(target);
        if (path === null) {
            this.finishWander();
            return;
        }

        this.path = path;
        this.pathIndex = 0;
        this.resetProgress();
    }

    finishWander() {
        this.clearPath();
        this.stopMoving();
        this.aiTimer = 40 + Math.floor(Math.random() * 120);
    }

    pickRandomTarget() {
        const baseX = Math.floor(this.x);
        const baseY = Math.floor(this.y + 0.05);
        const baseZ = Math.floor(this.z);
        const radius = this.constructor.WANDER_RADIUS;

        for (let attempt = 0; attempt < 24; attempt++) {
            const x = baseX + Math.floor(Math.random() * (radius * 2 + 1)) - radius;
            const z = baseZ + Math.floor(Math.random() * (radius * 2 + 1)) - radius;

            if (x === baseX && z === baseZ) {
                continue;
            }

            for (let y = baseY + 2; y >= baseY - 4; y--) {
                if (this.canStandAt(x, y, z)) {
                    return {x, y, z};
                }
            }
        }

        return null;
    }

    markTargetFailed(target) {
        if (!target || !this.failedPaths) {
            return;
        }
        this.failedPaths.set(
            target.x + ',' + target.y + ',' + target.z,
            this.ticksExisted + 200
        );
        if (this.failedPaths.size > 64) {
            for (const [key, until] of this.failedPaths) {
                if (until <= this.ticksExisted) {
                    this.failedPaths.delete(key);
                }
            }
        }
    }

    findPath(target) {
        const targetKey = target.x + ',' + target.y + ',' + target.z;
        const failedUntil = this.failedPaths ? this.failedPaths.get(targetKey) : undefined;
        if (failedUntil !== undefined) {
            if (failedUntil > this.ticksExisted) {
                return null;
            }
            this.failedPaths.delete(targetKey);
        }

        const startX = Math.floor(this.x);
        const startY = Math.floor(this.y + 0.05);
        const startZ = Math.floor(this.z);

        const keyOf = (x, y, z) => x + ',' + y + ',' + z;

        const start = {
            x: startX,
            y: startY,
            z: startZ,
            g: 0,
            f: Math.abs(startX - target.x) + Math.abs(startY - target.y) + Math.abs(startZ - target.z),
            parent: null
        };

        const nodes = new Map();
        nodes.set(keyOf(startX, startY, startZ), start);

        const open = [start];
        const directions = [
            [1, 0], [-1, 0], [0, 1], [0, -1],
            [1, 1], [1, -1], [-1, 1], [-1, -1]
        ];

        let expansions = 0;

        while (open.length > 0 && expansions < this.constructor.MAX_PATH_NODES) {
            let bestIndex = 0;
            for (let i = 1; i < open.length; i++) {
                if (open[i].f < open[bestIndex].f) {
                    bestIndex = i;
                }
            }

            const current = open.splice(bestIndex, 1)[0];
            expansions++;

            if (current.x === target.x && current.y === target.y && current.z === target.z) {
                const path = this.buildPath(current);
                path.target = { x: target.x, y: target.y, z: target.z };
                return path;
            }

            for (const [dx, dz] of directions) {
                const diagonal = dx !== 0 && dz !== 0;
                const steps = diagonal ? [0] : [0, 1, -1];

                for (const dy of steps) {
                    const nx = current.x + dx;
                    const ny = current.y + dy;
                    const nz = current.z + dz;

                    if (!this.canStandAt(nx, ny, nz)) {
                        continue;
                    }

                    if (diagonal && (
                        !this.isPassableAt(current.x + dx, current.y, current.z) ||
                        !this.isPassableAt(current.x, current.y, current.z + dz)
                    )) {
                        continue;
                    }

                    const cost = (diagonal ? 1.414 : 1.0) + Math.abs(dy) * 0.6;
                    const g = current.g + cost;
                    const key = keyOf(nx, ny, nz);
                    const existing = nodes.get(key);

                    if (existing !== undefined && existing.g <= g) {
                        continue;
                    }

                    const node = existing !== undefined ? existing : {x: nx, y: ny, z: nz, parent: null};
                    node.x = nx;
                    node.y = ny;
                    node.z = nz;
                    node.g = g;
                    node.f = g + Math.abs(nx - target.x) + Math.abs(ny - target.y) + Math.abs(nz - target.z);
                    node.parent = current;

                    if (existing === undefined) {
                        nodes.set(key, node);
                        open.push(node);
                    }
                }
            }

            if (this.canClimbScaffoldAt(current.x, current.y, current.z)) {
                const nx = current.x;
                const ny = current.y + 1;
                const nz = current.z;
                if (this.canStandAt(nx, ny, nz)) {
                    const g = current.g + 1.0;
                    const key = keyOf(nx, ny, nz);
                    const existing = nodes.get(key);
                    if (existing === undefined || existing.g > g) {
                        const node = existing !== undefined ? existing : {x: nx, y: ny, z: nz, parent: null};
                        node.x = nx;
                        node.y = ny;
                        node.z = nz;
                        node.g = g;
                        node.f = g + Math.abs(nx - target.x) + Math.abs(ny - target.y) + Math.abs(nz - target.z);
                        node.parent = current;
                        if (existing === undefined) {
                            nodes.set(key, node);
                            open.push(node);
                        }
                    }
                }
            }
        }

        return null;
    }

    canClimbScaffoldAt(x, y, z) {
        const block = Block.getById(this.world.getBlockAt(x, y, z));
        return block !== null && block !== undefined && block.isScaffolding === true;
    }

    buildPath(node) {
        const path = [];

        let current = node;
        while (current !== null) {
            path.push({x: current.x, y: current.y, z: current.z});
            current = current.parent;
        }

        path.reverse();

        if (path.length > 1) {
            path.shift();
        }

        return path;
    }

    followPath(speed) {
        let waypoint = this.path[this.pathIndex];
        if (waypoint === undefined) {
            return false;
        }

        let dx = waypoint.x + 0.5 - this.x;
        let dz = waypoint.z + 0.5 - this.z;

        if (dx * dx + dz * dz < 0.16) {
            this.pathIndex++;
            if (this.pathIndex >= this.path.length) {
                return false;
            }

            waypoint = this.path[this.pathIndex];
            dx = waypoint.x + 0.5 - this.x;
            dz = waypoint.z + 0.5 - this.z;
        }

        this.rotationYaw = MathHelper.toDegrees(Math.atan2(-dx, dz));
        this.moveForward = speed;

        this.updateJumpForWaypoint(waypoint);

        if (!this.checkProgress()) {
            if (this.path && this.path.target) {
                this.markTargetFailed(this.path.target);
            }
            return false;
        }
        return true;
    }

    updateJumpForWaypoint(waypoint) {
        this.jumping = false;
        if (!this.onGround) {
            return;
        }

        const groundY = Math.floor(this.y + 0.05);
        const stepUp = waypoint.y - groundY;
        if (stepUp <= 0 || stepUp > 1) {
            return;
        }

        const headY = Math.floor(this.y + this.height + 0.1);
        if (!this.isPassableAt(MathHelper.floor(this.x), headY, MathHelper.floor(this.z))) {
            return;
        }

        this.jumping = true;
    }

    checkProgress() {
        this.progressTimer++;

        if (this.progressTimer < 20) {
            return true;
        }

        const dx = this.x - this.lastProgressX;
        const dy = this.y - this.lastProgressY;
        const dz = this.z - this.lastProgressZ;

        const climbed = dy > 0.75;
        if (dx * dx + dz * dz < 0.09 && !climbed) {
            return false;
        }

        this.lastProgressX = this.x;
        this.lastProgressY = this.y;
        this.lastProgressZ = this.z;
        this.progressTimer = 0;
        return true;
    }

    canStandAt(x, y, z) {
        const ground = Block.getById(this.world.getBlockAt(x, y - 1, z));
        if (!ground || !ground.isSolid() || ground.isLiquid()) {
            return false;
        }

        return this.isPassableAt(x, y, z);
    }

    isPassableAt(x, y, z) {
        const block = Block.getById(this.world.getBlockAt(x, y, z));
        if (!block) {
            return true;
        }
        return !block.isSolid() && !block.isLava();
    }

    static makeSyncId() {
        return 'mutt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    }

    resetSimulationState() {
        this.stopMoving();
        this.clearPath();
        this.motionX = 0.0;
        this.motionY = 0.0;
        this.motionZ = 0.0;
        this.jumping = false;
        this.aiTimer = 20 + Math.floor(Math.random() * 40);
    }

    adoptLocalSimulation() {
        if (!this.remote) {
            return;
        }

        const target = this.remoteTarget;
        if (target !== null) {
            this.setPositionAndRotation(target.x, target.y, target.z, target.yaw, 0.0);
        }

        this.remote = false;
        this.remoteTarget = null;
        this.resetSimulationState();
    }

    releaseToReplay() {
        if (this.remote) {
            return;
        }

        this.remoteTarget = {
            x: this.x,
            y: this.y,
            z: this.z,
            yaw: this.rotationYaw
        };
        this.remote = true;
        this.resetSimulationState();
    }

    interpolateRemote() {
        const target = this.remoteTarget;
        if (target === null) {
            return;
        }

        const dx = target.x - this.x;
        const dy = target.y - this.y;
        const dz = target.z - this.z;
        const snap = MuttMuttEntity.REMOTE_SNAP_DISTANCE;

        if (dx * dx + dy * dy + dz * dz > snap * snap) {
            this.x = target.x;
            this.y = target.y;
            this.z = target.z;
            this.rotationYaw = target.yaw;
        } else {
            const blend = MuttMuttEntity.REMOTE_BLEND;
            this.x += dx * blend;
            this.y += dy * blend;
            this.z += dz * blend;

            let yawDiff = target.yaw - this.rotationYaw;
            while (yawDiff > 180.0) yawDiff -= 360.0;
            while (yawDiff < -180.0) yawDiff += 360.0;
            this.rotationYaw += yawDiff * blend;
        }

        this.motionX = 0.0;
        this.motionY = 0.0;
        this.motionZ = 0.0;
        this.rotationYawHead = this.rotationYaw;
        this.setPosition(this.x, this.y, this.z);

        const movedX = this.x - this.prevX;
        const movedZ = this.z - this.prevZ;
        let distance = Math.sqrt(movedX * movedX + movedZ * movedZ) * 4.0;
        if (distance > 1.0) {
            distance = 1.0;
        }
        this.prevLimbSwingStrength = this.limbSwingStrength;
        this.limbSwingStrength += (distance - this.limbSwingStrength) * 0.4;
        this.limbSwingProgress += this.limbSwingStrength;
    }

    writeNetworkState(state) {
    }

    readNetworkState(state) {
    }

    serializeState() {
        const round = (value) => Math.round(value * 10000) / 10000;
        const state = {
            id: this.syncId,
            muttType: this.constructor.NETWORK_TYPE || MuttMuttEntity.NETWORK_TYPE,
            x: round(this.x),
            y: round(this.y),
            z: round(this.z),
            yaw: round(this.rotationYaw),
            health: this.health
        };
        this.writeNetworkState(state);
        return state;
    }

    applyRemoteState(state, snap = false) {
        if (!state || typeof state !== 'object') {
            return;
        }

        const x = Number(state.x);
        const y = Number(state.y);
        const z = Number(state.z);
        if (![x, y, z].every((value) => Number.isFinite(value))) {
            return;
        }

        const yaw = Number(state.yaw);
        this.remoteTarget = {
            x: x,
            y: y,
            z: z,
            yaw: Number.isFinite(yaw) ? yaw : this.rotationYaw
        };

        const health = Number(state.health);
        if (Number.isFinite(health)) {
            this.health = Math.max(1, Math.min(1000, health));
        }

        this.readNetworkState(state);

        if (snap) {
            this.setPositionAndRotation(x, y, z, this.remoteTarget.yaw, 0.0);
        }
    }

    getNetworkManager() {
        const controller = this.minecraft && this.minecraft.playerController;
        const handler = controller && typeof controller.getNetworkHandler === 'function'
            ? controller.getNetworkHandler()
            : null;
        const manager = handler && typeof handler.getNetworkManager === 'function'
            ? handler.getNetworkManager()
            : null;

        return manager && typeof manager.sendJson === 'function' ? manager : null;
    }

    sendNetworkState(payload = null) {
        if (this.remote) {
            return;
        }

        const manager = this.getNetworkManager();
        if (manager === null) {
            return;
        }
        if (typeof manager.isConnected === 'function' && !manager.isConnected()) {
            return;
        }

        try {
            if (payload !== null) {
                manager.sendJson(payload);
                return;
            }
            manager.sendJson({type: 'mutt:state', ...this.serializeState()});
        } catch (error) {
        }
    }
}
