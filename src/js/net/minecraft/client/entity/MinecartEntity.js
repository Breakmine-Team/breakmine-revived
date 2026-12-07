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

// Carts are made by a client, so the reporter's prefix keeps the ids of two
// clients apart before the counter does.
const CART_SYNC_PREFIX = "cart:" + Math.random().toString(36).slice(2, 8) + ":";
let nextCartSyncNumber = 0;

// Folds an angle into the half turn either side of zero, which is what the
// corner maths needs to compare positions on a circle.
function wrapAngle(angle) {
    let wrapped = angle % FULL_TURN;
    if (wrapped > Math.PI) {
        wrapped -= FULL_TURN;
    } else if (wrapped < -Math.PI) {
        wrapped += FULL_TURN;
    }
    return wrapped;
}

// A cart that follows the rail under it. Rails are read from the block below
// the cart's feet; the cart sits on the rail surface, snaps to the line of the
// rail it is on, and takes its speed from its own motion along that line. With
// no rail under it, it falls like any other loose object.
//
// A player can ride one: the cart keeps running its rail physics and the rider
// is held at the seat, which is the surface of the cart's floor, two pixels
// above the rail.
export default class MinecartEntity extends Entity {

    static SAVE_TYPE_ID = 4;

    constructor(minecraft, world, id, x, y, z, yaw = 0) {
        super(minecraft, world, id);

        this.width = 0.9;
        this.height = 0.7;
        this.stepHeight = 0;

        // Where a rider's feet go: the cart's floor is two pixels above the
        // rail surface the entity stands on.
        this.seatHeight = 2 / 16;

        // The player riding along, or null.
        this.passenger = null;

        this.tickCount = 0;
        this.health = HEALTH;

        // The id other clients file this cart under, and where it should be on
        // a client that is only drawing it.
        this.syncId = CART_SYNC_PREFIX + (++nextCartSyncNumber).toString(36);
        this.remote = false;

        // Whether somebody is in the cart, as its owner last reported it, and
        // who is waiting to board once a claim comes back.
        this.hasRider = false;
        this.pendingPassenger = null;
        this.targetX = x;
        this.targetY = y;
        this.targetZ = z;
        this.targetYaw = yaw;

        this.setPositionAndRotation(x, y, z, yaw, 0);
    }

    // Seat a player. Only one at a time, only if the cart is still here, and
    // only if they are not already riding something.
    board(player) {
        const alreadySeated = typeof player?.isSitting === "function" && player.isSitting() === true;
        if (this.isDead || this.passenger !== null || !player || alreadySeated) {
            return false;
        }

        // Somebody else's cart: ask for the simulation to move to this client
        // and take the seat as soon as the server says it did.
        if (this.remote) {
            return this.hasRider ? false : this.claim(player);
        }

        this.passenger = player;
        player.ridingEntity = this;

        // Everyone else has to be told they are sitting down now.
        if (typeof player.sendSeatState === "function") {
            player.sendSeatState();
        }

        return true;
    }

    // Ask the server for this cart. The client that has it now keeps driving it
    // until the answer arrives, then stops.
    claim(player) {
        this.pendingPassenger = player;
        this.sendCartSync({type: "cart:claim", id: this.syncId});
        return true;
    }

    // The cart is ours to simulate now: pick it up where its last owner left it
    // and seat whoever asked for it.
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

    // Another client simulates this cart now, so stop running it here and let
    // go of anyone sitting in it.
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

    // Hand the rider back to their own feet: their dismount knows how to step
    // them out of the cart and releases both sides of the link.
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

    // The rider's keys: forward and back nudge the cart along the rail it is
    // sitting on, and sneaking steps back off.
    applyRiderInput(forward, sneaking) {
        if (sneaking) {
            this.ejectPassenger();
            return;
        }

        if (forward === 0) {
            return;
        }

        const info = BlockRail.findRailUnder(this.world, this)?.info;

        // A bend has no single axis to push along; the cart is already being
        // carried round it, so the keys do nothing there.
        if (info?.axis !== "x" && info?.axis !== "z") {
            return;
        }

        // Forward drives the way the cart is already rolling, so holding it
        // speeds the cart up and back slows it down. A cart standing still goes
        // the way the rider is looking.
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

    // The client that simulates a cart is the only one that talks about it.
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
            // A lost report only leaves the other clients a step behind for a
            // moment; the next one catches them up.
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

    // Another client's cart, as it last reported itself. This copy is never
    // simulated, so it only stores where it should be.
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

        // The seat was taken while we were asking for the cart: drop the wait so
        // a later report cannot seat us somewhere we no longer asked for.
        if (this.hasRider) {
            this.pendingPassenger = null;
        }
    }

    // Reports arrive ten times a second at best, so slide towards the last one
    // rather than snapping onto it.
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

        // Ten reports a second look smooth on the other clients without
        // chattering on the wire.
        if (this.tickCount % 2 === 0) {
            this.syncToServer();
        }
    }

    // Walking into a cart nudges it along, which is how one gets moving on a
    // flat stretch of rail.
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

        // A bend positions the cart itself, along its own circle, so it returns
        // here rather than being moved a second time by the straight-line code
        // below.
        if (info.kind === "corner") {
            this.followCorner(railX, railY, railZ, info);
            return;
        }
        // Only motion along the rail survives; a straight rail keeps the
        // sign, a slope also feeds gravity into the speed.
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

        // Keep the cart on the middle of the rail line.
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

    // A sloped rail climbs a whole block from one end of its cell to the other.
    getSurfaceHeight(rail, info, x, z) {
        const base = rail.y + RAIL_HEIGHT;
        if (info.kind !== "slope") {
            return base;
        }

        const local = info.axis === "x" ? x - rail.x : z - rail.z;
        const progress = info.up > 0 ? local : 1 - local;
        return base + MathHelper.clamp(progress, 0, 1);
    }

    // A bend is a quarter circle of radius half a block, centred on the cell
    // corner the two arms meet at, running from the middle of one arm's edge to
    // the middle of the other's. Keeping the cart on that circle makes it swing
    // round the bend instead of cutting diagonally across the cell, and the
    // circle's tangent is the direction it faces, so it turns gradually rather
    // than snapping square.
    followCorner(railX, railY, railZ, info) {
        const RADIUS = 0.5;
        const centreX = railX + (info.x > 0 ? 1 : 0);
        const centreZ = railZ + (info.z > 0 ? 1 : 0);

        const startAngle = Math.atan2(railZ + 0.5 - centreZ, railX + (info.x > 0 ? 1 : 0) - centreX);
        const endAngle = Math.atan2(railZ + (info.z > 0 ? 1 : 0) - centreZ, railX + 0.5 - centreX);
        const span = wrapAngle(endAngle - startAngle);

        const progress = wrapAngle(Math.atan2(this.z - centreZ, this.x - centreX) - startAngle);
        const speed = Math.hypot(this.motionX, this.motionZ);

        // Round the bend the way the cart is already travelling: the tangent of
        // the circle at its position, compared with its motion.
        const tangent = this.motionX * (centreZ - this.z) + this.motionZ * (this.x - centreX);
        const direction = tangent < 0 ? -1 : 1;

        // The arc runs between progress 0 and span, and which of those two the
        // cart leaves by depends on the way round it is going.
        const exit = direction === Math.sign(span) ? span : 0;
        const overshoots = direction * (progress + direction * speed / RADIUS - exit) > 0;
        const angle = startAngle + (overshoots ? exit : progress + direction * speed / RADIUS);

        let nextX = centreX + RADIUS * Math.cos(angle);
        let nextZ = centreZ + RADIUS * Math.sin(angle);

        if (overshoots) {
            // The rest of the step carries straight on out along the arm, which
            // is where the bend's tangent points.
            const leftover = Math.max(0, speed - Math.abs(exit - progress) * RADIUS);
            nextX += -Math.sin(angle) * direction * leftover;
            nextZ += Math.cos(angle) * direction * leftover;
        }

        // The heading is the circle's tangent rather than the chord that one
        // step actually covers, so the cart leaves the bend square on the next
        // rail with its whole speed still along it.
        this.motionX = -Math.sin(angle) * direction * speed;
        this.motionZ = Math.cos(angle) * direction * speed;

        // A bend is level, so the cart keeps the rail surface height.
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

    // Carts can be punched apart; breaking one hands the cart back as an item.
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

        // A dropped item is a client-side object here, so only singleplayer
        // gets one; elsewhere the cart simply disappears.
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
