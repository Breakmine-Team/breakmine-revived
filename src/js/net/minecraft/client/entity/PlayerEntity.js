import EntityLiving from "./EntityLiving.js";
import Block from "../world/block/Block.js";
import MathHelper from "../../util/MathHelper.js";
import Keyboard from "../../util/Keyboard.js";
import Vector3 from "../../util/Vector3.js";
import {BlockRegistry} from "../world/block/BlockRegistry.js";
import InventoryPlayer from "../inventory/inventory/InventoryPlayer.js";
import GuiDeath from "../gui/screens/GuiDeath.js";
import BlockPosition from "../../util/BlockPosition.js";

export default class PlayerEntity extends EntityLiving {

    static name = "PlayerEntity";

    constructor(minecraft, world, id) {
        super(minecraft, world, id);

        this.inventory = new InventoryPlayer();
        this.inventory.setInventoryChangeListener(() => this.handleInventoryChanged());
        this.username = "Player";
        this.uuid = null;

        this.creative = true;
        this.spectator = false;
        this.health = 20;
        this.isDead = false;

        // Air supply: about 15 seconds underwater before damage starts.
        this.maxAirSupply = 300;
        this.airSupply = this.maxAirSupply;

        this.typeOfDeath = 'hit the ground too hard';

        this.fallDistance = 0;
        this.wasOnGround = false;

        this.collision = false;

        this.jumpMovementFactor = 0.02;
        this.speedInAir = 0.02;
        this.flySpeed = 0.05;
        this.stepHeight = 0.5;

        this.flyToggleTimer = 0;
        this.sprintToggleTimer = 0;

        this.sprinting = false;
        this.flying = false;
        this.blocking = false;

        this.prevFovModifier = 0;
        this.fovModifier = 0;
        this.timeFovChanged = 0;

        this.renderArmPitch = 0;
        this.renderArmYaw = 0;

        this.prevRenderArmPitch = 0;
        this.prevRenderArmYaw = 0;

        this.cameraYaw = 0;
        this.cameraPitch = 0;
        this.prevCameraYaw = 0;
        this.prevCameraPitch = 0;

        this.width = 0.6;
        this.height = 1.8;

        // The ragdoll this player is currently limp as, or null.
        this.ragdollBody = null;

        // The minecart this player is sitting in, or null.
        this.ridingEntity = null;

        // The chair this player is sitting in, or null. A seat is plain data:
        // where the sitter is held, which way they face, and the cell that has
        // to stay a chair for the seat to keep them.
        this.seat = null;

        // How another player's client reported them sitting. Only their own
        // client simulates a seat, so this is just what we draw them with.
        this.remoteSeat = null;

        // Sleeping in a bed, with the bed cells saved so the player lies on it
        // until they wake up or the bed is broken.
        this.sleeping = false;
        this.sleepBed = null;
        this.sleepTimer = 0;

        // The Boat Core contraption this player is steering, or null.
        this.boatContraption = null;

        // Shown above the hotbar while the helm is held, like the CCTV overlay.
        this.boatStatusText = "Controlling Boat, shift to exit";

        // Walking input while steering: the keys drive the boat, not the player.
        this.steerForward = 0.0;
        this.steerStrafe = 0.0;

        // Last input relayed to the client that simulates the boat, so only
        // changes and a heartbeat go over the network.
        this.lastBoatInput = null;
    }

    handleInventoryChanged() {
        if (!this.minecraft || !this.minecraft.isInGame()) {
            return;
        }

        if (this.minecraft.isSingleplayer()) {
            return;
        }

        const networkController = this.minecraft.playerController;
        const networkHandler = networkController?.getNetworkHandler?.();
        const networkManager = networkHandler?.getNetworkManager?.();
        if (!networkManager || typeof networkManager.sendJson !== 'function') {
            return;
        }

        networkManager.sendJson({
            type: 'inventory',
            username: this.username,
            inventory: this.inventory.toNetworkState()
        });
    }

    getArmorPoints() {
        let points = 0;
        for (let slot = 36; slot <= 39; slot++) {
            const stack = this.inventory?.getItemInSlot(slot);
            if (!stack || stack.isEmpty()) continue;
            const item = Block.getById(stack.getType());
            if (item && typeof item.armorPoints === 'number') {
                points += item.armorPoints;
            }
        }
        return points;
    }

    sendHealthUpdate() {
        if (!this.minecraft || !this.minecraft.isInGame()) {
            return;
        }

        if (this.minecraft.isSingleplayer()) {
            return;
        }

        const networkController = this.minecraft.playerController;
        const networkHandler = networkController?.getNetworkHandler?.();
        const networkManager = networkHandler?.getNetworkManager?.();
        if (!networkManager || typeof networkManager.sendJson !== 'function') {
            return;
        }

        networkManager.sendJson({
            type: 'health',
            username: this.username,
            health: this.health
        });
    }

    respawn() {
        let spawn = this.world.getSpawn();
        this.setPosition(spawn.x, spawn.y, spawn.z);
    }

    
    turn(motionX, motionY, sensitivityPercent = this.minecraft.settings.getMouseSensitivity()) {
        let sensitivity = sensitivityPercent / 500;
        this.rotationYaw = this.rotationYaw + motionX * sensitivity;
        this.rotationPitch = this.rotationPitch - motionY * sensitivity;

        if (this.rotationPitch < -90.0) {
            this.rotationPitch = -90.0;
        }

        if (this.rotationPitch > 90.0) {
            this.rotationPitch = 90.0;
        }
    }

    onUpdate() {
        if (this.minecraft.loadingScreen !== null) {
            return;
        }
        super.onUpdate();
    }

    followRagdollBody() {
        const box = this.ragdollBody && this.ragdollBody.boundingBox;
        if (!box) {
            return;
        }

        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
        this.fallDistance = 0;
        this.onGround = true;

        this.setPosition(
            (box.minX + box.maxX) * 0.5,
            box.minY,
            (box.minZ + box.maxZ) * 0.5
        );
    }

    // Seated either in a cart or on a chair, by this client or another one; the
    // model draws its sitting pose for all of them.
    isSitting() {
        return this.ridingEntity !== null || this.seat !== null || this.remoteSeat !== null;
    }

    // Another client's sitter. We are not simulating them, only drawing them
    // seated, and square to their chair when they are on one.
    applyRemoteSeat(state) {
        if (!state || state.sitting !== true) {
            this.remoteSeat = null;
            return;
        }

        const yaw = Number(state.yaw);
        this.remoteSeat = {
            yaw: Number.isFinite(yaw) ? yaw : null,
            cart: state.cart === true,
            slot: Number.isFinite(Number(state.slot)) ? Math.floor(Number(state.slot)) : 0,
            cell: PlayerEntity.readSeatCell(state.block)
        };
    }

    static readSeatCell(block) {
        if (!block || typeof block !== "object") {
            return null;
        }

        const x = Math.floor(Number(block.x));
        const y = Math.floor(Number(block.y));
        const z = Math.floor(Number(block.z));

        return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)
            ? {x, y, z}
            : null;
    }

    // Which seat of which chair this player holds, whichever client reported
    // it. Null when they are not on a chair.
    getSeatCell() {
        const seat = this.seat ?? this.remoteSeat;
        const cell = seat?.cell;

        if (!cell) {
            return null;
        }

        return {x: cell.x, y: cell.y, z: cell.z, slot: seat.slot ?? 0};
    }

    // The few numbers other clients need to draw this player seated: seated and
    // facing the chair, or sitting in a cart and left to face where they look.
    // Null while they are on their feet.
    getSeatState() {
        if (this.seat !== null) {
            const cell = this.seat.cell;
            return {
                sitting: true,
                cart: false,
                yaw: Math.round(this.seat.yaw * 10) / 10,
                block: cell ? {x: cell.x, y: cell.y, z: cell.z} : null,
                slot: this.seat.slot
            };
        }

        if (this.ridingEntity !== null) {
            return {sitting: true, cart: true, yaw: null, block: null, slot: 0};
        }

        return null;
    }

    // Seating is simulated by this client alone, so the server is told and
    // passes it on to everyone else.
    sendSeatState() {
        if (!this.minecraft || typeof this.minecraft.isInGame !== 'function'
            || !this.minecraft.isInGame() || this.minecraft.isSingleplayer?.() === true) {
            return;
        }

        const networkHandler = this.minecraft.playerController?.getNetworkHandler?.();
        const manager = networkHandler?.getNetworkManager?.();
        if (!manager || typeof manager.sendJson !== 'function') {
            return;
        }

        try {
            manager.sendJson({type: 'seat:state', seat: this.getSeatState()});
        } catch (error) {
            // A dropped report only leaves this player drawn standing until the
            // heartbeat sends the next one.
        }
    }

    isSleeping() {
        return this.sleeping;
    }

    static isSleepTime(time) {
        const t = ((Number(time) || 0) % 24000 + 24000) % 24000;
        return t >= 12541 && t <= 23458;
    }

    sleepAt(bed) {
        if (!bed || this.sleeping || this.isDead || this.spectator
            || this.ragdollBody !== null) {
            return false;
        }

        if (this.seat !== null) {
            this.standUp();
        }

        const facing = bed.facing & 3;
        const yaw = facing * 90;
        const [dx, dz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][facing];

        this.sleeping = true;
        this.sleepTimer = 0;
        this.sleepBed = {
            footX: bed.footX,
            footY: bed.y,
            footZ: bed.footZ,
            headX: bed.footX + dx,
            headZ: bed.footZ + dz,
            yaw
        };

        this.rotationYaw = yaw;
        this.rotationPitch = 0;
        this.renderYawOffset = yaw;
        this.prevRenderYawOffset = yaw;
        this.rotationYawHead = yaw;
        this.prevRotationYawHead = yaw;
        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
        this.fallDistance = 0;

        this.followSleeping();

        const time = this.world.time || 0;
        if (PlayerEntity.isSleepTime(time)) {
            const morning = (Math.floor(time / 24000) + 1) * 24000;
            this.skipToMorning(morning);
        }

        return true;
    }

    followSleeping() {
        const sleep = this.sleepBed;
        if (sleep === null) {
            return;
        }

        const footBlock = BlockRegistry.BED;
        const headBlock = BlockRegistry.BED_HEAD;
        const isBed = (id) => id === (footBlock && footBlock.id) || id === (headBlock && headBlock.id);
        const footId = this.world.getBlockAt(sleep.footX, sleep.footY, sleep.footZ);
        const headId = this.world.getBlockAt(sleep.headX, sleep.footY, sleep.headZ);

        if (!isBed(footId) || !isBed(headId)) {
            this.wakeUp(false);
            return;
        }

        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
        this.fallDistance = 0;
        this.onGround = true;

        // The model is turned flat in the renderer; this height puts the bed
        // surface under the body.
        this.setPosition(
            sleep.footX + 0.5,
            sleep.footY + 9 / 16 - 1.15,
            sleep.footZ + 0.5
        );
    }

    wakeUp(placeOnBed = true) {
        if (!this.sleeping) {
            return;
        }

        const sleep = this.sleepBed;
        this.sleeping = false;
        this.sleepBed = null;
        this.sleepTimer = 0;

        if (sleep && placeOnBed) {
            this.motionX = 0;
            this.motionY = 0;
            this.motionZ = 0;
            this.fallDistance = 0;
            this.onGround = true;
            this.setPosition(
                sleep.footX + 0.5,
                sleep.footY + 9 / 16 + 0.05,
                sleep.footZ + 0.5
            );
        }
    }

    skipToMorning(morning) {
        const mc = this.minecraft;
        if (!mc) {
            return;
        }

        if (typeof mc.isSingleplayer === 'function' && mc.isSingleplayer()) {
            this.world.time = morning;
            return;
        }

        const manager = mc.playerController?.getNetworkHandler?.()?.getNetworkManager?.();
        if (manager && typeof manager.sendJson === 'function') {
            manager.sendJson({type: 'sleep', time: morning});
        }
    }

    // Sit on a chair: the player stops walking and is pinned to the seat until
    // they sneak back up.
    sitAt(seat) {
        if (this.seat !== null) {
            return false;
        }

        this.seat = {
            x: seat.x,
            y: seat.y,
            z: seat.z,
            yaw: seat.yaw,
            blockId: seat.blockId ?? 0,
            cell: seat.cell ?? null,
            slot: seat.slot ?? 0
        };

        // Turn the body to the seat at once, so the first frame does not swing
        // it round from wherever the player was walking.
        this.renderYawOffset = this.seat.yaw;
        this.prevRenderYawOffset = this.seat.yaw;
        this.rotationYawHead = this.seat.yaw;
        this.prevRotationYawHead = this.seat.yaw;

        this.followSeat();
        this.sendSeatState();

        return true;
    }

    // Hold the sitter on the seat, body square to it and head free to look
    // around as far as a neck turns.
    followSeat() {
        const seat = this.seat;
        if (seat === null) {
            return;
        }

        // The chair was broken or swapped out from under us: get up.
        const cell = seat.cell;
        if (cell !== null && this.world.getBlockAt(cell.x, cell.y, cell.z) !== seat.blockId) {
            this.standUp();
            return;
        }

        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
        this.fallDistance = 0;
        this.onGround = true;

        const look = MathHelper.wrapAngleTo180(this.rotationYaw - seat.yaw);
        this.rotationYawHead = seat.yaw + MathHelper.clamp(look, -60, 60);

        this.setPosition(seat.x, seat.y, seat.z);
    }

    // Step off the chair in front of it; the next tick's movement settles the
    // player onto the floor.
    standUp() {
        const seat = this.seat;
        if (seat === null) {
            return;
        }

        this.seat = null;

        // Looking along yaw is (-sin, cos), which is the way to step off.
        const radians = MathHelper.toRadians(seat.yaw);
        const forwardX = -Math.sin(radians);
        const forwardZ = Math.cos(radians);

        this.setPosition(seat.x + forwardX * 0.85, seat.y, seat.z + forwardZ * 0.85);
        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
        this.onGround = true;

        this.sendSeatState();
    }

    // Held at the seat of whatever is carrying the player, and kept level with
    // it, so the cart's own rail motion is the only motion there is.
    followRidingEntity() {
        const cart = this.ridingEntity;
        if (cart === null) {
            return;
        }

        if (cart.isDead) {
            this.dismount();
            return;
        }

        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
        this.fallDistance = 0;
        this.onGround = true;

        this.setPosition(cart.x, cart.y + cart.seatHeight, cart.z);
    }

    // Step out of the cart in the direction the player is looking. The next
    // tick's movement settles them onto the ground.
    dismount() {
        const cart = this.ridingEntity;
        if (cart === null) {
            return;
        }

        this.ridingEntity = null;
        if (cart.passenger === this) {
            cart.passenger = null;
        }

        const look = this.getLook(1.0);
        const length = Math.hypot(look.x, look.z);
        const sideX = length > 0.001 ? look.x / length : 1.0;
        const sideZ = length > 0.001 ? look.z / length : 0.0;

        this.setPosition(cart.x + sideX * 0.9, cart.y + 0.1, cart.z + sideZ * 0.9);
        this.motionX = sideX * 0.1;
        this.motionY = 0;
        this.motionZ = sideZ * 0.1;
        this.onGround = true;

        this.sendSeatState();
    }

    isBlocking() {
        return this.blocking === true;
    }

    // Another player's blocking comes from their own client, just like seats.
    applyRemoteBlocking(blocking) {
        if (this === this.minecraft.player) {
            return;
        }
        this.blocking = blocking === true;
    }

    sendBlockingState() {
        if (!this.minecraft || typeof this.minecraft.isInGame !== 'function'
            || !this.minecraft.isInGame() || this.minecraft.isSingleplayer?.() === true) {
            return;
        }

        const manager = this.minecraft.playerController?.getNetworkHandler?.()?.getNetworkManager?.();
        if (!manager || typeof manager.sendJson !== 'function') {
            return;
        }

        try {
            manager.sendJson({type: 'blocking:state', blocking: this.blocking === true});
        } catch (error) {
            // A dropped report only leaves the pose missing until the next change.
        }
    }

    updateBlocking() {
        if (this !== this.minecraft.player) {
            return;
        }

        const window = this.minecraft.window;
        const rightHeld = !!(window && window.mouseButtons && window.mouseButtons[2]);
        const inGame = this.minecraft.currentScreen === null && !this.isDead;

        let hasSword = false;
        if (inGame && rightHeld) {
            const main = this.inventory.getItemInSelectedSlot();
            if (main && !main.isEmpty() && Block.getById(main.getType())?.toolType === 'sword') {
                hasSword = true;
            }
            const offhand = this.inventory.getItemInSlot(40);
            if (!hasSword && offhand && !offhand.isEmpty()
                && Block.getById(offhand.getType())?.toolType === 'sword') {
                hasSword = true;
            }
        }

        if (hasSword !== this.blocking) {
            this.blocking = hasSword;
            this.sendBlockingState();
        }
    }

    onLivingUpdate() {
        this.updateBlocking();

        if (this.sleeping) {
            if (this === this.minecraft.player) {
                this.updateKeyboardInput();
                this.sleepTimer++;

                if (this.isSneaking() || this.jumping
                    || (this.sleepTimer > 20 && !PlayerEntity.isSleepTime(this.world.time || 0))) {
                    this.wakeUp();
                    return;
                }
            } else {
                this.sleepTimer++;
            }

            this.rotationYawHead = this.rotationYaw;
            this.followSleeping();
            return;
        }

        // Repeating the seat report while seated repairs one lost on the way.
        if (this === this.minecraft.player
            && (this.seat !== null || this.ridingEntity !== null)
            && this.ticksExisted % 20 === 0) {
            this.sendSeatState();
        }

        // Limp: no walking, gravity or fall damage. The camera and the player
        // follow the ragdoll instead, so the view lies on the floor and tumbles
        // with the body.
        if (this.ragdollBody !== null) {
            this.rotationYawHead = this.rotationYaw;
            this.followRagdollBody();
            return;
        }

        // Sitting on a chair: the seat holds the player, so walking, gravity
        // and fall damage are off, and the body stays square to the chair while
        // the head follows the camera. Sneaking gets up.
        if (this.seat !== null) {
            // No walking bob carries into the seat: the camera settles where the
            // last step left it instead of replaying that step every frame.
            this.prevCameraYaw = this.cameraYaw;
            this.prevCameraPitch = this.cameraPitch;

            if (this === this.minecraft.player) {
                this.updateKeyboardInput();

                if (this.isSneaking()) {
                    this.standUp();
                    return;
                }
            }

            this.followSeat();
            return;
        }

        // Riding: the cart carries the player, so walking, gravity and fall
        // damage are all off and the rider is held at the cart's seat. The
        // keys go to the cart instead: forward and back nudge it along, sneaking
        // steps off.
        if (this.ridingEntity !== null) {
            this.rotationYawHead = this.rotationYaw;

            if (this === this.minecraft.player) {
                this.updateKeyboardInput();
                this.ridingEntity.applyRiderInput(this.moveForward, this.isSneaking());
            }

            this.followRidingEntity();
            return;
        }

        this.prevCameraYaw = this.cameraYaw;
        this.prevCameraPitch = this.cameraPitch;

        if (this.sprintToggleTimer > 0) {
            --this.sprintToggleTimer;
        }
        if (this.flyToggleTimer > 0) {
            --this.flyToggleTimer;
        }

        let prevMoveForward = this.moveForward;
        let prevJumping = this.jumping;

        if (this === this.minecraft.player) {
            this.updateKeyboardInput();
            this.updateBoatControl();

            if (this.boatContraption !== null) {
                // At the helm the keys steer the contraption, so the player
                // stays put on deck and the input is passed on instead.
                this.steerForward = this.moveForward;
                this.steerStrafe = this.moveStrafing;
                this.moveForward = 0;
                this.moveStrafing = 0;
                this.jumping = false;
                this.sendBoatInput();
            } else {
                this.steerForward = 0;
                this.steerStrafe = 0;
                this.lastBoatInput = null;
            }
        }

        if (!prevJumping && this.jumping) {
            if (this.flyToggleTimer === 0) {
                this.flyToggleTimer = 7;
            } else {
                if (this.creative || this.spectator) {
                    this.flying = this.spectator || !this.flying;
                    this.flyToggleTimer = 0;
                    this.updateFOVModifier();
                }
            }
        }

        if (prevMoveForward === 0 && this.moveForward > 0) {
            if (this.sprintToggleTimer === 0) {
                this.sprintToggleTimer = 7;
            } else {
                this.sprinting = true;
                this.sprintToggleTimer = 0;

                this.updateFOVModifier();
            }
        }

        if (this.sprinting && (this.moveForward <= 0 || this.collision || this.isSneaking())) {
            this.sprinting = false;

            this.updateFOVModifier();
        }

        if (this === this.minecraft.player) {
            const turntableSpin = this.getTurntableSpin();
            if (turntableSpin !== 0) {
                this.rotationYaw -= turntableSpin;
            }
        }

        super.onLivingUpdate();

        this.jumpMovementFactor = this.speedInAir;

        if (this.sprinting) {
            this.jumpMovementFactor = this.jumpMovementFactor + this.speedInAir * 0.3;
        }

        let speedXZ = Math.sqrt(this.motionX * this.motionX + this.motionZ * this.motionZ);
        let speedY = (Math.atan(-this.motionY * 0.2) * 15.0);

        if (speedXZ > 0.1) {
            speedXZ = 0.1;
        }
        if (!this.onGround || this.health <= 0.0) {
            speedXZ = 0.0;
        }
        if (this.onGround || this.health <= 0.0) {
            speedY = 0.0;
        }
        this.cameraYaw += (speedXZ - this.cameraYaw) * 0.4;
        this.cameraPitch += (speedY - this.cameraPitch) * 0.8;

        this.updateLavaDamage();
        this.updateAirSupply();
    }

    // Drowning: the air bar drains while the head is under water. When it runs
    // out the player takes damage, then it refills to empty and drains again.
    updateAirSupply() {
        if (this !== this.minecraft.player || this.creative || this.spectator || this.isDead) {
            return;
        }

        if (!this.isHeadInWater()) {
            this.airSupply = this.maxAirSupply;
            return;
        }

        if (this.airSupply > 0) {
            this.airSupply--;
            return;
        }

        this.airSupply--;
        if (this.airSupply <= -20) {
            this.airSupply = 0;
            this.typeOfDeath = 'drowned';
            this.damageEntitySimple(2);
            this.minecraft.soundManager.playSoundMono('random.hit', 1.0, 1.0);
        }
    }

    // Lava burns whoever swims in it, every ten ticks. This cannot live in
    // travel(): a player in lava moves through travelInLava instead, so the
    // check there never ran and lava dealt no damage at all.
    updateLavaDamage() {
        if (this !== this.minecraft.player || this.creative || this.spectator
            || this.isDead || this.hurtTime !== 0 || !this.isInLava()) {
            return;
        }

        this.damageEntitySimple(2);
        this.minecraft.soundManager.playSoundMono('random.fire_hurt', 1.0, 1.0);
        this.typeOfDeath = 'tried to swim in lava';
    }

    // A helm lasts until the pilot lets go: right clicking the core again,
    // sneaking, dying, or the boat going away. Standing on the hull is not
    // required, so the core can be worked from the dock or the shore.
    updateBoatControl() {
        const boat = this.boatContraption;

        if (boat === null) {
            this.setBoatStatusText(false);
            return;
        }

        if (this.isDead || boat.pilot !== this || !boat.isSteerableAt(this)) {
            this.leaveBoat();
            return;
        }

        this.setBoatStatusText(true);
    }

    // The helm hint sits where the CCTV one does, just above the hotbar. It is
    // only cleared if it is still ours, so an unrelated status stays put.
    setBoatStatusText(visible) {
        const overlay = this.minecraft ? this.minecraft.ingameOverlay : null;

        if (!overlay || typeof overlay.setStatusText !== "function") {
            return;
        }

        if (visible) {
            overlay.setStatusText(this.boatStatusText);
        } else if (typeof overlay.getStatusText === "function"
            && overlay.getStatusText() === this.boatStatusText) {
            overlay.clearStatusText();
        }
    }

    // Take the helm of a boat contraption: from then on the movement keys steer
    // it instead of the player.
    boardBoat(contraption) {
        if (!contraption || typeof contraption.isSteerableAt !== "function"
            || !contraption.isSteerableAt(this)) {
            return false;
        }

        this.leaveBoat();

        this.boatContraption = contraption;
        contraption.pilot = this;

        this.setBoatStatusText(true);

        return true;
    }

    leaveBoat() {
        const boat = this.boatContraption;

        if (boat !== null) {
            if (boat.pilot === this) {
                boat.pilot = null;
            }

            // The client that simulates the boat stops it when the keys stop
            // arriving, but say so at once instead of letting it coast.
            if (boat.remote) {
                this.sendBoatControl(boat, 0.0, 0.0, this.rotationYaw);
            }

            this.boatContraption = null;
        }

        this.lastBoatInput = null;
        this.setBoatStatusText(false);
    }

    // A body another client simulates cannot be pushed from here, so the keys
    // are relayed to the client that owns the simulation. Sent on change and as
    // a heartbeat, since the owner forgets input it stops hearing.
    sendBoatInput() {
        const boat = this.boatContraption;

        if (boat === null || !boat.remote) {
            return;
        }

        const forward = this.steerForward || 0.0;
        const strafe = this.steerStrafe || 0.0;
        const yaw = Math.round(this.rotationYaw * 10) / 10;
        const signature = forward + "|" + strafe + "|" + yaw;

        if (signature === this.lastBoatInput && this.ticksExisted % 4 !== 0) {
            return;
        }

        this.lastBoatInput = signature;
        this.sendBoatControl(boat, forward, strafe, yaw);
    }

    sendBoatControl(boat, forward, strafe, yaw) {
        const manager = typeof boat.getNetworkManager === "function"
            ? boat.getNetworkManager()
            : null;

        if (manager === null) {
            return;
        }

        try {
            manager.sendJson({
                type: "contraption:control",
                id: boat.syncId,
                forward: forward,
                strafe: strafe,
                yaw: yaw
            });
        } catch (error) {
            // A dropped packet only means the boat coasts for a moment.
        }
    }

    isInWater() {
        return this.world.getBlockAt(this.getBlockPosX(), this.getBlockPosY(), this.getBlockPosZ()) === BlockRegistry.WATER.getId();
    }

    isOnLadder() {
        const ladderDetectionPadding = 0.05;
        const minX = MathHelper.floor(this.boundingBox.minX - ladderDetectionPadding);
        const maxX = MathHelper.floor(this.boundingBox.maxX + ladderDetectionPadding);
        const minY = MathHelper.floor(this.boundingBox.minY);
        const maxY = MathHelper.floor(this.boundingBox.maxY - 1e-6);
        const minZ = MathHelper.floor(this.boundingBox.minZ - ladderDetectionPadding);
        const maxZ = MathHelper.floor(this.boundingBox.maxZ + ladderDetectionPadding);

        for (let x = minX; x <= maxX; x++) {
            for (let y = minY; y <= maxY; y++) {
                for (let z = minZ; z <= maxZ; z++) {
                    const block = Block.getById(this.world.getBlockAt(x, y, z));
                    if (block?.isClimbable?.()) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    isInLava() {
        return this.world.getBlockAt(this.getBlockPosX(), this.getBlockPosY(), this.getBlockPosZ()) === BlockRegistry.LAVA.getId();
    }

    isHeadInLava() {
        let cameraPosition = this.world.minecraft.worldRenderer.camera.position;
        return this.world.getBlockAt(
            Math.floor(cameraPosition.x),
            Math.floor(cameraPosition.y + 0.12),
            Math.floor(cameraPosition.z)
        ) === BlockRegistry.LAVA.getId()
    }

    isHeadInWater() {
        let cameraPosition = this.world.minecraft.worldRenderer.camera.position;
        return this.world.getBlockAt(
            Math.floor(cameraPosition.x),
            Math.floor(cameraPosition.y + 0.12),
            Math.floor(cameraPosition.z)
        ) === BlockRegistry.WATER.getId()
    }

    jump() {
        this.motionY = 0.42;

        if (this.sprinting) {
            let radiansYaw = MathHelper.toRadians(this.rotationYaw + 180);
            this.motionX -= Math.sin(radiansYaw) * 0.2;
            this.motionZ += Math.cos(radiansYaw) * 0.2;
        }
    }

    travelFlying(forward, vertical, strafe) {
        if (this.isSneaking()) {
            this.moveStrafing = strafe / 0.3;
            this.moveForward = forward / 0.3;
            this.motionY -= this.flySpeed * 3.0;
        }

        if (this.jumping) {
            this.motionY += this.flySpeed * 3.0;
        }

        let prevMotionY = this.motionY;
        let prevJumpMovementFactor = this.jumpMovementFactor;
        this.jumpMovementFactor = this.flySpeed * (this.sprinting ? 2 : 1);

        this.travel(forward, vertical, strafe);

        this.motionY = prevMotionY * 0.6;
        this.jumpMovementFactor = prevJumpMovementFactor;

        if (this.onGround && !this.spectator) {
            this.flying = false;
        }
    }

    travelInLava(forward, vertical, strafe) {
        let friction = 0.02;

        this.moveRelative(forward, vertical, strafe, friction);
        this.collision = this.moveCollide(-this.motionX, this.motionY, -this.motionZ);

        this.motionX *= 0.5;
        this.motionY *= 0.5;
        this.motionZ *= 0.5;
        this.motionY -= 0.02;

        this.fallDistance = 0;
        this.wasOnGround = false;
    }

    travelInWater(forward, vertical, strafe) {
        let slipperiness = 0.8;
        let friction = 0.02;

        this.moveRelative(forward, vertical, strafe, friction);
        this.collision = this.moveCollide(-this.motionX, this.motionY, -this.motionZ);

        this.motionX *= slipperiness;
        this.motionY *= 0.8;
        this.motionZ *= slipperiness;
        this.motionY -= 0.02;

        this.fallDistance = 0;
        this.wasOnGround = false;
    }

    travel(forward, vertical, strafe) {
        let isSlow = this.onGround && this.isSneaking();

        let prevX = this.x;
        let prevZ = this.z;

        if (this === this.world.minecraft.player) {
            const isOnLadder = !this.spectator && this.isOnLadder();
            let prevSlipperiness = this.getBlockSlipperiness() * 0.91;

            let value = 0.16277136 / (prevSlipperiness * prevSlipperiness * prevSlipperiness);
            let friction;

            if (this.onGround) {
                friction = this.getAIMoveSpeed() * value;
            } else {
                friction = this.jumpMovementFactor;
            }

            this.moveRelative(forward, vertical, strafe, friction);
            if (isOnLadder) {
                this.motionY = this.jumping ? 0.15 : this.isSneaking() ? -0.15 : 0;
            }

            let slipperiness = this.getBlockSlipperiness() * 0.91;

            if (this.spectator) {
                this.boundingBox.move(-this.motionX, this.motionY, -this.motionZ);
                this.x = (this.boundingBox.minX + this.boundingBox.maxX) / 2.0;
                this.y = this.boundingBox.minY;
                this.z = (this.boundingBox.minZ + this.boundingBox.maxZ) / 2.0;
                this.onGround = false;
                this.collision = false;
            } else {
                this.collision = this.moveCollide(-this.motionX, this.motionY, -this.motionZ);
            }

            if (!this.flying && !isOnLadder) {
                this.motionY -= 0.08;
            }

            this.motionX *= slipperiness;
            this.motionY *= 0.98;
            this.motionZ *= slipperiness;

            if (isOnLadder) {
                this.fallDistance = 0;
            }
            if (!this.creative && !this.spectator && !this.isDead) {
                if (isOnLadder) {
                    this.wasOnGround = this.onGround;
                } else if (!this.onGround) {
                    if (this.motionY < 0) {
                        this.fallDistance -= this.motionY;
                    }
                } else if (this.wasOnGround !== this.onGround && !this.wasOnGround) {
                    if (this.fallDistance > 3) {
                        let damage = this.fallDistance - 3;
                        this.damageEntitySimple(Math.abs(damage), false);

                        this.minecraft.soundManager.playSoundMono('random.hit', 1.0, 1.0);

                        if (this.fallDistance > 5) {
                            this.minecraft.soundManager.playSoundMono('random.fallbig', 1.0, 1.0);
                        } else {
                            this.minecraft.soundManager.playSoundMono('random.fallsmall', 1.0, 1.0);
                        }

                        this.typeOfDeath = 'hit the ground too hard';
                    }
                    this.fallDistance = 0;
                }
                this.wasOnGround = this.onGround;
            }

            if (this.health <= 0 && !this.isDead) {
                this.health = 0;
                this.isDead = true;
                this.die();
            }
        }

        if (!isSlow) {
            let blockX = MathHelper.floor(this.x);
            let blockY = MathHelper.floor(this.y - 0.2);
            let blockZ = MathHelper.floor(this.z);
            let typeId = this.world.getBlockAt(blockX, blockY, blockZ);

            let distanceX = this.x - prevX;
            let distanceZ = this.z - prevZ;

            this.distanceWalked += Math.sqrt(distanceX * distanceX + distanceZ * distanceZ) * 0.6;
            if (this.distanceWalked > this.nextStepDistance && typeId !== 0) {
                this.nextStepDistance = this.distanceWalked + 1;

                let block = Block.getById(typeId);
                if (block !== null) {
                    let sound = block.getSound();

                    if (!block.isLiquid()) {
                        this.minecraft.soundManager.playSound(sound.getStepSound(), this.x, this.y, this.z, 0.15, sound.getPitch());
                    }
                }
            }
        }
    }

    getBlockSlipperiness() {
        if (!this.onGround) {
            return 1.0;
        }

        let blockX = MathHelper.floor(this.x);
        let blockY = MathHelper.floor(this.y - 0.2);
        let blockZ = MathHelper.floor(this.z);
        let blockId = this.world.getBlockAt(blockX, blockY, blockZ);
        let block = Block.getById(blockId);

        if (block && block.slipperiness !== undefined) {
            return block.slipperiness;
        }

        return 0.6;
    }

    getAIMoveSpeed() {
        return this.sprinting ? 0.13 : 0.1;
    }

    moveRelative(forward, up, strafe, friction) {
        let distance = strafe * strafe + up * up + forward * forward;

        if (distance >= 0.0001) {
            distance = Math.sqrt(distance);

            if (distance < 1.0) {
                distance = 1.0;
            }

            distance = friction / distance;
            strafe = strafe * distance;
            up = up * distance;
            forward = forward * distance;

            let yawRadians = MathHelper.toRadians(this.rotationYaw + 180);
            let sin = Math.sin(yawRadians);
            let cos = Math.cos(yawRadians);

            this.motionX += strafe * cos - forward * sin;
            this.motionY += up;
            this.motionZ += forward * cos + strafe * sin;
        }
    }

    clearMovementInput() {
        this.moveForward = 0;
        this.moveStrafing = 0;
        this.jumping = false;
        this.sprinting = false;
    }

    updateKeyboardInput() {
        let moveForward = 0.0;
        let moveStrafe = 0.0;

        let jumping = false;
        let sneaking = false;

        const movementLocked = this.minecraft.isMovementProhibited?.() === true;

        if (this.minecraft.hasInGameFocus() && !movementLocked) {
            if (this.minecraft.settings.tvmode) {
                let looking = Keyboard.isKeyDown("Enter");

                if (looking) {
                    let yawDelta = 0;
                    let pitchDelta = 0;
                    if (Keyboard.isKeyDown("ArrowLeft")) yawDelta -= 4.0;
                    if (Keyboard.isKeyDown("ArrowRight")) yawDelta += 4.0;
                    if (Keyboard.isKeyDown("ArrowUp")) pitchDelta += 4.0;
                    if (Keyboard.isKeyDown("ArrowDown")) pitchDelta -= 4.0;
                    if (yawDelta !== 0 || pitchDelta !== 0) {
                        this.turn(yawDelta, pitchDelta);
                    }
                } else {
                    if (Keyboard.isKeyDown("ArrowUp")) moveForward++;
                    if (Keyboard.isKeyDown("ArrowDown")) moveForward--;
                    if (Keyboard.isKeyDown("ArrowLeft")) moveStrafe++;
                    if (Keyboard.isKeyDown("ArrowRight")) moveStrafe--;
                }

                if (Keyboard.isKeyDown(this.minecraft.settings.keyJump)) jumping = true;
                if (Keyboard.isKeyDown(this.minecraft.settings.keyCrouching)) sneaking = true;
            } else {
                if (Keyboard.isKeyDown("KeyR")) {
                }
                if (Keyboard.isKeyDown(this.minecraft.settings.keyForward)) {
                    moveForward++;
                }
                if (Keyboard.isKeyDown(this.minecraft.settings.keyBack)) {
                    moveForward--;
                }
                if (Keyboard.isKeyDown(this.minecraft.settings.keyLeft)) {
                    moveStrafe++;
                }
                if (Keyboard.isKeyDown(this.minecraft.settings.keyRight)) {
                    moveStrafe--;
                }
                if (Keyboard.isKeyDown(this.minecraft.settings.keyJump)) {
                    jumping = true;
                }
                if (Keyboard.isKeyDown(this.minecraft.settings.keySprinting)) {
                    if (this.moveForward > 0 && !this.isSneaking() && !this.sprinting && this.motionX !== 0 && this.motionZ !== 0) {
                        this.sprinting = true;

                        this.updateFOVModifier();
                    }
                }
                if (Keyboard.isKeyDown(this.minecraft.settings.keyCrouching)) {
                    sneaking = true;
                }
            }

            if (sneaking) {
                moveStrafe = moveStrafe * 0.3;
                moveForward = moveForward * 0.3;
            }

            // Pre-1.9 blocking slows the player more than sneaking does.
            if (this.blocking) {
                moveStrafe = moveStrafe * 0.2;
                moveForward = moveForward * 0.2;
            }
        }

        this.moveForward = moveForward;
        this.moveStrafing = moveStrafe;

        this.jumping = jumping;
        this.setSneaking(sneaking);
    }

    // A seated body turns with its chair, whatever way the rider looks.
    updateBodyRotation() {
        if (this.seat !== null) {
            this.renderYawOffset = this.seat.yaw;
            return;
        }

        // A chair sitter drawn here holds the facing their own client reported,
        // with their head staying inside a normal neck turn of it. In a cart the
        // body keeps following the cart's motion as usual.
        if (this.remoteSeat !== null && this.remoteSeat.yaw !== null) {
            const look = MathHelper.wrapAngleTo180(this.rotationYawHead - this.remoteSeat.yaw);
            this.rotationYawHead = this.remoteSeat.yaw + MathHelper.clamp(look, -60, 60);
            this.renderYawOffset = this.remoteSeat.yaw;
            return;
        }

        super.updateBodyRotation();
    }

    getEyeHeight() {
        // Sitting in a cart or on a chair puts the eyes lower than standing on
        // the ground, since the legs are no longer holding the body up.
        if (this.ridingEntity !== null || this.seat !== null) {
            return 1.1;
        }

        // A limp player looks out from just above their body. That is standing
        // height while the body is still upright after the ragdoll toggle, and
        // sinks to the floor as the body falls over.
        if (this.sleeping) {
            return 2.0;
        }

        const box = this.ragdollBody && this.ragdollBody.boundingBox;
        if (box) {
            return Math.max(0.2, Math.min(1.62, box.maxY - this.y + 0.12));
        }

        return this.isSneaking() ? 1.50 : 1.62;
    }

    updateFOVModifier() {
        let value = 1.0;

        if (this.sprinting) {
            value += 1;
        }

        if (this.flying) {
            value *= 1.1;
        }

        this.setFOVModifier((value - 1.0) * 10);
    }


    setFOVModifier(fov) {
        this.prevFovModifier = this.fovModifier;
        this.fovModifier = fov;
        this.timeFovChanged = Date.now();
    }

    getFOVModifier() {
        let timePassed = Date.now() - this.timeFovChanged;
        let distance = this.prevFovModifier - this.fovModifier;
        let duration = 100;
        let progress = distance / duration * timePassed;
        return timePassed > duration ? this.fovModifier : this.prevFovModifier - progress;
    }

    getBlockPosX() {
        return this.x - (this.x < 0 ? 1 : 0);
    }

    getBlockPosY() {
        return this.y - (this.y < 0 ? 1 : 0);
    }

    getBlockPosZ() {
        return this.z - (this.z < 0 ? 1 : 0);
    }

    getPositionEyes(partialTicks) {
        if (partialTicks === 1.0) {
            return new Vector3(this.x, this.y + this.getEyeHeight(), this.z);
        } else {
            let x = this.prevX + (this.x - this.prevX) * partialTicks;
            let y = this.prevY + (this.y - this.prevY) * partialTicks + this.getEyeHeight();
            let z = this.prevZ + (this.z - this.prevZ) * partialTicks;
            return new Vector3(x, y, z);
        }
    }

    die() {
        this.dismount();
        this.standUp();
        this.wakeUp(false);

        if (this === this.minecraft.player) {
            // A limp body is not a death: stop following it before the corpse with
            // the items takes its place, otherwise respawning would snap back.
            if (typeof this.minecraft.endPlayerRagdoll === 'function') {
                this.minecraft.endPlayerRagdoll();
            }

            // The body stays behind as a ragdoll holding everything the player
            // was carrying, and respawning does not keep a second copy.
            if (typeof this.minecraft.spawnPlayerCorpse === 'function') {
                this.minecraft.spawnPlayerCorpse(this);
            }

            this.minecraft.displayScreen(new GuiDeath(this));
            if (!this.minecraft.isSingleplayer()) {
                try {
                    const nm = this.minecraft.playerController?.getNetworkHandler?.()?.getNetworkManager?.();
                    if (nm) nm.sendJson({ type: 'death', username: this.username, message: this.typeOfDeath });
                } catch (e) {}
            }
        }
    }

    respawn() {
        // Leave the death camera before moving to the spawn point.
        if (typeof this.minecraft.endPlayerRagdoll === 'function') {
            this.minecraft.endPlayerRagdoll();
        }

        this.health = 20;
        this.isDead = false;
        this.airSupply = this.maxAirSupply;
        this.sleeping = false;
        this.sleepBed = null;
        this.sleepTimer = 0;
        this.ragdollBody = null;
        this.seat = null;
        this.remoteSeat = null;
        this.sendHealthUpdate();

        this.fallDistance = 0;
        this.wasOnGround = false;

        let spawnX = 0;
        let spawnY = 64;
        let spawnZ = 0;

        if (this.world.spawn && this.world.spawn.x !== undefined) {
            spawnX = this.world.spawn.x;
            spawnY = this.world.spawn.y;
            spawnZ = this.world.spawn.z;
        } else if (this.world.spawnX !== undefined) {
            spawnX = this.world.spawnX;
            spawnY = this.world.spawnY;
            spawnZ = this.world.spawnZ;
        }

        // Respawning is a teleport: snap the previous position as well, or the
        // camera interpolates the whole distance from where the player died.
        this.setPositionAndRotation(spawnX, spawnY, spawnZ, this.rotationYaw, this.rotationPitch);

        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;
    }

    
    getLook(partialTicks) {
        return this.getVectorForRotation(this.rotationPitch, this.rotationYaw);
    }

    
    getVectorForRotation(pitch, yaw) {
        let z = Math.cos(-yaw * 0.017453292 - Math.PI);
        let x = Math.sin(-yaw * 0.017453292 - Math.PI);
        let xz = -Math.cos(-pitch * 0.017453292);
        let y = Math.sin(-pitch * 0.017453292);
        return new Vector3(x * xz, y, z * xz);
    }

    

    rayTrace(blockReachDistance, partialTicks) {
        let from = this.getPositionEyes(partialTicks);
        let direction = this.getLook(partialTicks);
        let to = from.addVector(direction.x * blockReachDistance, direction.y * blockReachDistance, direction.z * blockReachDistance);

        let blockHit = this.world.rayTraceBlocks(from, to);
        let reachPoint = null;
        if (blockHit) {
            reachPoint = blockHit.fieldCell
                ? blockHit.vector
                : new Vector3(blockHit.x, blockHit.y, blockHit.z);
        }
        let currentReach = reachPoint ? from.distanceTo(reachPoint) : blockReachDistance;


        return blockHit;
    }

    
    getTurntableSpin() {
        const world = this.world;
        if (!world || typeof world.getBlockAt !== 'function') {
            return 0;
        }

        const x = Math.floor(this.x);
        const y = Math.floor(this.y - 0.1);
        const z = Math.floor(this.z);

        const block = Block.getById(world.getBlockAt(x, y, z));
        if (!block || typeof block.getTurntableSpin !== 'function') {
            return 0;
        }

        return block.getTurntableSpin(world, x, y, z);
    }

    isSprinting() {
        return this.sprinting;
    }
}