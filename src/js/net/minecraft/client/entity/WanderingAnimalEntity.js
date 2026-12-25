import EntityLiving from './EntityLiving.js';
import MathHelper from '../../util/MathHelper.js';
import Block from '../world/block/Block.js';
import { BlockRegistry } from '../world/block/BlockRegistry.js';
import BoundingBox from '../../util/BoundingBox.js';

// An animal that wanders by picking a random spot nearby, planning a path over
// the block grid with A*, then walking the waypoints. The grid is small (the
// search is capped), so several animals can be around without costing much.
export default class WanderingAnimalEntity extends EntityLiving {

    static WANDER_RADIUS = 8;
    static MAX_PATH_NODES = 600;

    // Marks passive animals for the natural spawner's population count.
    static IS_ANIMAL = true;

    constructor(minecraft, world, id, x, y, z, width, height, health) {
        super(minecraft, world, id);

        this.x = x;
        this.y = y;
        this.z = z;

        this.width = width;
        this.height = height;

        let halfWidth = this.width / 2;
        this.boundingBox = new BoundingBox(
            x - halfWidth,
            y,
            z - halfWidth,
            x + halfWidth,
            y + this.height,
            z + halfWidth
        );

        this.collision = false;

        this.jumpMovementFactor = 0.02;
        this.speedInAir = 0.02;
        this.stepHeight = 0.5;

        this.fallDistance = 0;

        this.health = health;

        this.path = null;
        this.pathIndex = 0;
        this.aiCooldown = 20 + Math.floor(Math.random() * 60);

        this.progressTimer = 0;
        this.lastProgressX = x;
        this.lastProgressY = y;
        this.lastProgressZ = z;

        this.dropGiven = false;

        this.fleeTicks = 0;
        this.fleeFromX = x;
        this.fleeFromZ = z;
    }

    isInWater() {
        return this.world.getBlockAt(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z)) === BlockRegistry.WATER.getId();
    }

    isHeadInWater() {
        return this.world.getBlockAt(
            Math.floor(this.x),
            Math.floor(this.y + this.getEyeHeight()),
            Math.floor(this.z)
        ) === BlockRegistry.WATER.getId();
    }

    getEyeHeight() {
        return 0.7;
    }

    onLivingUpdate() {
        this.updateAI();

        super.onLivingUpdate();

        if (this.isDead) {
            return;
        }

        if (this.jumping && this.onGround && Math.abs(this.motionY) < 0.001) {
            this.jumping = false;
        }
    }

    // Called when the animal is attacked: it runs away from the attacker for
    // a few seconds before wandering again.
    startFlee(fromX, fromZ) {
        if (Number.isFinite(fromX) && Number.isFinite(fromZ)) {
            this.fleeFromX = fromX;
            this.fleeFromZ = fromZ;
        }

        this.fleeTicks = 20 * 3;
        this.path = null;
        this.pathIndex = 0;
        this.aiCooldown = 0;
        this.progressTimer = 0;
        this.lastProgressX = this.x;
        this.lastProgressY = this.y;
        this.lastProgressZ = this.z;
    }

    planFleePath() {
        const target = this.pickFleeTarget();
        if (target === null) {
            this.finishWander();
            return;
        }

        const path = this.findPath(target);
        if (path === null || path.length === 0) {
            this.finishWander();
            return;
        }

        this.path = path;
        this.pathIndex = 0;
        this.progressTimer = 0;
        this.lastProgressX = this.x;
        this.lastProgressY = this.y;
        this.lastProgressZ = this.z;
    }

    // Picks a standable spot farther away from the attacker.
    pickFleeTarget() {
        let dx = this.x - this.fleeFromX;
        let dz = this.z - this.fleeFromZ;
        let length = Math.sqrt(dx * dx + dz * dz);

        if (length < 1e-4) {
            const angle = Math.random() * Math.PI * 2;
            dx = Math.cos(angle);
            dz = Math.sin(angle);
        } else {
            dx /= length;
            dz /= length;
        }

        const baseY = Math.floor(this.y + 0.05);
        const distance = this.constructor.WANDER_RADIUS + 3;

        let best = null;
        let bestScore = -Infinity;

        for (let attempt = 0; attempt < 24; attempt++) {
            const spread = (Math.random() - 0.5) * 1.4;
            const cos = Math.cos(spread);
            const sin = Math.sin(spread);
            const dirX = dx * cos - dz * sin;
            const dirZ = dx * sin + dz * cos;
            const reach = distance * (0.6 + Math.random() * 0.4);
            const x = Math.round(this.x + dirX * reach);
            const z = Math.round(this.z + dirZ * reach);

            for (let y = baseY + 2; y >= baseY - 4; y--) {
                if (this.canStandAt(x, y, z)) {
                    const awayX = x - this.fleeFromX;
                    const awayZ = z - this.fleeFromZ;
                    const score = awayX * awayX + awayZ * awayZ;
                    if (score > bestScore) {
                        bestScore = score;
                        best = {x, y, z};
                    }
                    break;
                }
            }
        }

        return best;
    }

    updateAI() {
        if (this.isDead) {
            return;
        }

        if (this.fleeTicks > 0) {
            this.fleeTicks--;
        }

        if (this.aiCooldown > 0 && this.fleeTicks <= 0) {
            this.aiCooldown--;
            this.moveForward = 0.0;
            this.jumping = false;
            return;
        }

        if (this.path === null) {
            if (this.fleeTicks > 0) {
                this.planFleePath();
            } else {
                this.startWander();
            }
        }

        if (this.path === null) {
            this.moveForward = 0.0;
            this.jumping = false;
            return;
        }

        const waypoint = this.path[this.pathIndex];
        if (waypoint === undefined) {
            this.finishWander();
            return;
        }

        let dx = waypoint.x + 0.5 - this.x;
        let dz = waypoint.z + 0.5 - this.z;

        // Reaching a waypoint is tested on the horizontal plane; the vertical
        // axis is handled by walking off edges and jumping up steps.
        if (dx * dx + dz * dz < 0.16) {
            this.pathIndex++;
            if (this.pathIndex >= this.path.length) {
                this.finishWander();
                return;
            }

            const next = this.path[this.pathIndex];
            dx = next.x + 0.5 - this.x;
            dz = next.z + 0.5 - this.z;
        }

        this.rotationYaw = MathHelper.toDegrees(Math.atan2(-dx, dz));
        this.moveForward = this.fleeTicks > 0 ? 0.75 : 0.55;

        const groundY = Math.floor(this.y + 0.05);
        const target = this.path[this.pathIndex];
        this.jumping = this.onGround && target.y > groundY;

        if (this.collision && this.onGround && !this.jumping) {
            // A lip in the way (a slab, a one-block rise) is hopped over.
            this.jumping = true;
        }

        this.trackProgress();
    }

    trackProgress() {
        this.progressTimer++;

        if (this.progressTimer < 20) {
            return;
        }

        const dx = this.x - this.lastProgressX;
        const dy = this.y - this.lastProgressY;
        const dz = this.z - this.lastProgressZ;

        // Twenty ticks without moving means the waypoint cannot be reached
        // (a wall, a fence, a hole). Give up on this spot and pick another.
        if (dx * dx + dy * dy + dz * dz < 0.09) {
            this.finishWander();
            this.aiCooldown = 20 + Math.floor(Math.random() * 40);
            return;
        }

        this.lastProgressX = this.x;
        this.lastProgressY = this.y;
        this.lastProgressZ = this.z;
        this.progressTimer = 0;
    }

    startWander() {
        const target = this.pickRandomTarget();
        if (target === null) {
            this.finishWander();
            return;
        }

        const path = this.findPath(target);
        if (path === null || path.length === 0) {
            this.finishWander();
            return;
        }

        this.path = path;
        this.pathIndex = 0;

        this.progressTimer = 0;
        this.lastProgressX = this.x;
        this.lastProgressY = this.y;
        this.lastProgressZ = this.z;
    }

    finishWander() {
        this.path = null;
        this.pathIndex = 0;
        this.moveForward = 0.0;
        this.jumping = false;

        if (this.fleeTicks > 0) {
            this.progressTimer = 0;
            return;
        }

        this.aiCooldown = 40 + Math.floor(Math.random() * 120);
    }

    pickRandomTarget() {
        const baseX = Math.floor(this.x);
        const baseY = Math.floor(this.y + 0.05);
        const baseZ = Math.floor(this.z);
        const radius = this.constructor.WANDER_RADIUS;

        for (let attempt = 0; attempt < 24; attempt++) {
            const x = baseX + Math.floor(Math.random() * (radius * 2 + 1)) - radius;
            const z = baseZ + Math.floor(Math.random() * (radius * 2 + 1)) - radius;

            for (let y = baseY + 2; y >= baseY - 4; y--) {
                if (this.canStandAt(x, y, z)) {
                    return {x, y, z};
                }
            }
        }

        return null;
    }

    // A* over standable block cells. Moves are cardinal or diagonal, and a
    // one-block rise is allowed (the walker jumps it); drops go down at most
    // three blocks.
    findPath(target) {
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
                return this.buildPath(current);
            }

            for (const [dx, dz] of directions) {
                const diagonal = dx !== 0 && dz !== 0;

                // Diagonals only run on one level, and only when neither
                // adjacent side cell is blocked (no corner cutting).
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
        }

        return null;
    }

    buildPath(node) {
        const path = [];

        let current = node;
        while (current !== null) {
            path.push({x: current.x, y: current.y, z: current.z});
            current = current.parent;
        }

        path.reverse();

        // The first cell is where the animal already stands.
        if (path.length > 1) {
            path.shift();
        }

        return path;
    }

    canStandAt(x, y, z) {
        const ground = Block.getById(this.world.getBlockAt(x, y - 1, z));
        if (!ground || !ground.isSolid() || ground.isLiquid()) {
            return false;
        }

        return this.isPassableAt(x, y, z) && this.isPassableAt(x, y + 1, z);
    }

    isPassableAt(x, y, z) {
        const block = Block.getById(this.world.getBlockAt(x, y, z));
        if (!block) {
            return true;
        }
        return !block.isSolid() && !block.isLava();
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
        return this.fleeTicks > 0 ? 0.19 : 0.1;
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

    // Animals bob at the surface instead of walking the lake bed.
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

    damageEntity(amount, attackerName, blockable = true, fromX = null, fromZ = null) {
        if (this.isDead) {
            return;
        }

        super.damageEntity(amount, attackerName, blockable);

        if (this.isDead) {
            return;
        }

        let sourceX = fromX;
        let sourceZ = fromZ;
        if (!Number.isFinite(sourceX) || !Number.isFinite(sourceZ)) {
            const attacker = this.minecraft && this.minecraft.player;
            if (!attacker) {
                return;
            }
            sourceX = attacker.x;
            sourceZ = attacker.z;
        }

        this.startFlee(sourceX, sourceZ);
    }

    // Subclasses spawn their drops here.
    dropLoot() {
    }

    die() {
        this.isDead = true;

        if (!this.dropGiven) {
            this.dropGiven = true;
            this.dropLoot();
        }

        if (this.world && typeof this.world.removeEntityById === 'function') {
            this.world.removeEntityById(this.id);
        }
    }
}
