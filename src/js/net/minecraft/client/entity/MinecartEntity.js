import Entity from "./Entity.js";
import Block from "../world/block/Block.js";
import BlockRail from "../world/block/type/BlockRail.js";
import { BlockRegistry } from "../world/block/BlockRegistry.js";
import ItemEntity from "./ItemEntity.js";
import MathHelper from "../../util/MathHelper.js";

const GRAVITY = 0.04;
const AIR_DRAG = 0.98;
const RAIL_FRICTION = 0.997;
const SLOPE_ACCELERATION = 0.0075;
const HEALTH = 4;
const MAX_SPEED = 0.4;
const PUSH_ACCELERATION = 0.05;
const RAIL_HEIGHT = 1 / 16;

const FULL_TURN = Math.PI * 2;

const CART_SYNC_PREFIX = "cart:" + Math.random().toString(36).slice(2, 8) + ":";
let nextCartSyncNumber = 0;

function wrapAngle(angle) {
    let wrapped = angle % FULL_TURN;
    if (wrapped > Math.PI) {
        wrapped -= FULL_TURN;
    } else if (wrapped < -Math.PI) {
        wrapped += FULL_TURN;
    }
    return wrapped;
}

export default class MinecartEntity extends Entity {

    static SAVE_TYPE_ID = 4;

    constructor(minecraft, world, id, x, y, z, yaw = 0) {
        super(minecraft, world, id);

        this.width = 0.9;
        this.height = 0.7;
        this.stepHeight = 0;

        this.seatHeight = 2 / 16;

        this.passenger = null;

        this.tickCount = 0;
        this.health = HEALTH;

        this.syncId = CART_SYNC_PREFIX + (++nextCartSyncNumber).toString(36);
        this.remote = false;

        this.hasRider = false;
        this.pendingPassenger = null;
        this.targetX = x;
        this.targetY = y;
        this.targetZ = z;
        this.targetYaw = yaw;

        this.setPositionAndRotation(x, y, z, yaw, 0);
    }

    board(player) {
        const alreadySeated = typeof player?.isSitting === "function" && player.isSitting() === true;
        if (this.isDead || this.passenger !== null || !player || alreadySeated) {
            return false;
        }

        if (this.remote) {
            return this.hasRider ? false : this.claim(player);
        }

        this.passenger = player;
        player.ridingEntity = this;

        if (typeof player.sendSeatState === "function") {
            player.sendSeatState();
        }

        return true;
    }

    claim(player) {
        this.pendingPassenger = player;
        this.sendCartSync({type: "cart:claim", id: this.syncId});
        return true;
    }

    takeControl() {
        const rider = this.pendingPassenger;
        this.pendingPassenger = null;

        this.remote = false;
        this.setPositionAndRotation(this.targetX, this.targetY, this.targetZ, this.targetYaw, 0);
        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
        this.onGround = true;

        if (rider) {
            this.board(rider);
        }
    }

    releaseControl() {
        if (this.remote) {
            return;
        }

        this.ejectPassenger();
        this.passenger = null;

        this.remote = true;
        this.hasRider = false;
        this.pendingPassenger = null;
        this.targetX = this.x;
        this.targetY = this.y;
        this.targetZ = this.z;
        this.targetYaw = this.rotationYaw;
    }

    ejectPassenger() {
        const passenger = this.passenger;
        if (passenger === null) {
            return;
        }

        if (typeof passenger.dismount === "function") {
            passenger.dismount();
            return;
        }

        this.passenger = null;
        passenger.ridingEntity = null;
    }

    applyRiderInput(forward, sneaking) {
        if (sneaking) {
            this.ejectPassenger();
            return;
        }

        if (forward === 0) {
            return;
        }

        const info = BlockRail.findRailUnder(this.world, this)?.info;

        if (info?.axis !== "x" && info?.axis !== "z") {
            return;
        }

        const speed = Math.hypot(this.motionX, this.motionZ);
        const look = this.passenger && typeof this.passenger.getLook === "function"
            ? this.passenger.getLook(1.0)
            : {x: 1.0, z: 0.0};
        const rolling = info.axis === "x" ? this.motionX : this.motionZ;
        const facing = info.axis === "x" ? look.x : look.z;
        const direction = speed > 0.005
            ? Math.sign(rolling) || 1
            : Math.sign(facing) || 1;

        const push = Math.sign(forward) * direction * PUSH_ACCELERATION;
        if (info.axis === "x") {
            this.motionX += push;
        } else {
            this.motionZ += push;
        }

        this.clampSpeed();
    }

    getNetworkManager() {
        const controller = this.minecraft?.playerController;
        const handler = controller && typeof controller.getNetworkHandler === "function"
            ? controller.getNetworkHandler()
            : null;
        const manager = handler && typeof handler.getNetworkManager === "function"
            ? handler.getNetworkManager()
            : null;

        return manager && typeof manager.sendJson === "function" ? manager : null;
    }

    sendCartSync(payload) {
        if (this.minecraft?.isSingleplayer?.() === true) {
            return;
        }

        const manager = this.getNetworkManager();
        if (manager === null) {
            return;
        }

        try {
            manager.sendJson(payload);
        } catch (error) {
        }
    }

    syncToServer() {
        this.sendCartSync({
            type: "cart:state",
            id: this.syncId,
            x: this.x,
            y: this.y,
            z: this.z,
            yaw: this.rotationYaw,
            occupant: this.passenger !== null
        });
    }

    applySyncState(state) {
        this.remote = true;

        const x = Number(state.x);
        const y = Number(state.y);
        const z = Number(state.z);

        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
            return;
        }

        this.targetX = x;
        this.targetY = y;
        this.targetZ = z;

        const yaw = Number(state.yaw);
        if (Number.isFinite(yaw)) {
            this.targetYaw = yaw;
        }

        this.hasRider = state.occupant === true;

        if (this.hasRider) {
            this.pendingPassenger = null;
        }
    }

    followSyncState() {
        const k = 0.4;

        this.setPosition(
            this.x + (this.targetX - this.x) * k,
            this.y + (this.targetY - this.y) * k,
            this.z + (this.targetZ - this.z) * k
        );

        let delta = this.targetYaw - this.rotationYaw;
        while (delta < -180) delta += 360;
        while (delta >= 180) delta -= 360;

        this.setRotation(this.rotationYaw + delta * k, 0);
    }

    onEntityUpdate() {
        super.onEntityUpdate();

        if (this.isDead) {
            return;
        }

        this.tickCount++;

        if (this.remote) {
            this.followSyncState();
            return;
        }

        this.pushAwayFromPlayer();

        const rail = BlockRail.findRailUnder(this.world, this);
        if (rail !== null) {
            this.updateOnRail(rail);
        } else {
            this.updateInAir();
        }

        this.faceMotion();

        if (this.tickCount % 2 === 0) {
            this.syncToServer();
        }
    }

    pushAwayFromPlayer() {
        const player = this.minecraft?.player;
        if (!player || player.isDead || !player.boundingBox || this.passenger !== null) {
            return;
        }
        if (!this.boundingBox.grow(0.1, 0.1, 0.1).intersects(player.boundingBox)) {
            return;
        }

        const dx = this.x - player.x;
        const dz = this.z - player.z;
        if (Math.abs(dx) >= Math.abs(dz)) {
            if (dx !== 0) {
                this.motionX += Math.sign(dx) * PUSH_ACCELERATION;
            }
        } else if (dz !== 0) {
            this.motionZ += Math.sign(dz) * PUSH_ACCELERATION;
        }

        this.clampSpeed();
    }

    updateOnRail(rail) {
        const {x: railX, y: railY, z: railZ, info} = rail;

        this.onGround = true;
        this.motionY = 0;

        if (info.kind === "corner") {
            this.followCorner(railX, railY, railZ, info);
            return;
        }
        this.motionX = info.axis === "x" ? this.motionX : 0;
        this.motionZ = info.axis === "z" ? this.motionZ : 0;

        if (info.kind === "slope") {
            const acceleration = -info.up * SLOPE_ACCELERATION;
            if (info.axis === "x") {
                this.motionX += acceleration;
            } else {
                this.motionZ += acceleration;
            }
        }

        this.motionX *= RAIL_FRICTION;
        this.motionZ *= RAIL_FRICTION;
        this.clampSpeed();

        let nextX = this.x + this.motionX;
        let nextZ = this.z + this.motionZ;

        if (info.axis === "x") {
            nextZ += (railZ + 0.5 - nextZ) * 0.5;
        } else {
            nextX += (railX + 0.5 - nextX) * 0.5;
        }

        const surfaceY = this.getSurfaceHeight(rail, info, nextX, nextZ);

        if (this.isBlocked(nextX, surfaceY, nextZ)) {
            this.motionX = 0;
            this.motionZ = 0;
            return;
        }

        this.setPosition(nextX, surfaceY, nextZ);
    }

    getSurfaceHeight(rail, info, x, z) {
        const base = rail.y + RAIL_HEIGHT;
        if (info.kind !== "slope") {
            return base;
        }

        const local = info.axis === "x" ? x - rail.x : z - rail.z;
        const progress = info.up > 0 ? local : 1 - local;
        return base + MathHelper.clamp(progress, 0, 1);
    }

    followCorner(railX, railY, railZ, info) {
        const RADIUS = 0.5;
        const centreX = railX + (info.x > 0 ? 1 : 0);
        const centreZ = railZ + (info.z > 0 ? 1 : 0);

        const startAngle = Math.atan2(railZ + 0.5 - centreZ, railX + (info.x > 0 ? 1 : 0) - centreX);
        const endAngle = Math.atan2(railZ + (info.z > 0 ? 1 : 0) - centreZ, railX + 0.5 - centreX);
        const span = wrapAngle(endAngle - startAngle);

        const progress = wrapAngle(Math.atan2(this.z - centreZ, this.x - centreX) - startAngle);
        const speed = Math.hypot(this.motionX, this.motionZ);

        const tangent = this.motionX * (centreZ - this.z) + this.motionZ * (this.x - centreX);
        const direction = tangent < 0 ? -1 : 1;

        const exit = direction === Math.sign(span) ? span : 0;
        const overshoots = direction * (progress + direction * speed / RADIUS - exit) > 0;
        const angle = startAngle + (overshoots ? exit : progress + direction * speed / RADIUS);

        let nextX = centreX + RADIUS * Math.cos(angle);
        let nextZ = centreZ + RADIUS * Math.sin(angle);

        if (overshoots) {
            const leftover = Math.max(0, speed - Math.abs(exit - progress) * RADIUS);
            nextX += -Math.sin(angle) * direction * leftover;
            nextZ += Math.cos(angle) * direction * leftover;
        }

        this.motionX = -Math.sin(angle) * direction * speed;
        this.motionZ = Math.cos(angle) * direction * speed;

        const surfaceY = railY + RAIL_HEIGHT;
        if (this.isBlocked(nextX, surfaceY, nextZ)) {
            this.motionX = 0;
            this.motionZ = 0;
            return;
        }

        this.setPosition(nextX, surfaceY, nextZ);
    }

    isBlocked(x, y, z) {
        const block = Block.getById(
            this.world.getBlockAt(MathHelper.floor(x), MathHelper.floor(y + 0.35), MathHelper.floor(z))
        );
        return block !== null && block.isSolid();
    }

    updateInAir() {
        this.motionY -= GRAVITY;
        this.motionX *= AIR_DRAG;
        this.motionZ *= AIR_DRAG;

        if (Math.abs(this.motionY) > 1.0) {
            this.motionY = Math.sign(this.motionY);
        }

        this.moveCollide(this.motionX, this.motionY, this.motionZ);

        if (this.onGround) {
            this.motionX *= 0.7;
            this.motionZ *= 0.7;
        }
    }

    clampSpeed() {
        const speed = Math.hypot(this.motionX, this.motionZ);
        if (speed <= MAX_SPEED) {
            return;
        }

        const scale = MAX_SPEED / speed;
        this.motionX *= scale;
        this.motionZ *= scale;
    }

    damageEntity(amount) {
        if (this.isDead) {
            return;
        }

        this.health -= Math.max(1, Number(amount) || 1);
        if (this.health <= 0) {
            this.breakCart();
        }
    }

    breakCart() {
        if (this.isDead) {
            return;
        }

        this.ejectPassenger();

        this.sendCartSync({type: "cart:remove", id: this.syncId});

        this.isDead = true;
        if (typeof this.world.removeEntityById === "function") {
            this.world.removeEntityById(this.id);
        }

        const itemId = BlockRegistry.ITEM_MINECART?.id;
        if (itemId === undefined) {
            return;
        }

        if (typeof this.minecraft?.isSingleplayer === "function"
            && this.minecraft.isSingleplayer()
            && typeof this.world.addEntity === "function") {
            this.world.addEntity(new ItemEntity(
                this.minecraft, this.world, itemId,
                this.x, this.y + 0.2, this.z
            ));
        }
    }

    faceMotion() {
        if (Math.abs(this.motionX) < 0.001 && Math.abs(this.motionZ) < 0.001) {
            return;
        }
        const yaw = -Math.atan2(this.motionX, this.motionZ) * 180 / Math.PI;
        this.setRotation(yaw, 0);
    }
}
