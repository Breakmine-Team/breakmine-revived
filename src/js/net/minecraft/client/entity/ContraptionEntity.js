import Entity from "./Entity.js";
import ContraptionBody from "../physics/ContraptionBody.js";
import OffGridBlockField from "../render/OffGridBlockField.js";
import Block from "../world/block/Block.js";
import PaintPalette from "../world/block/PaintPalette.js";
import BlockBoatCore from "../world/block/type/BlockBoatCore.js";
import BlockBalancer from "../world/block/type/BlockBalancer.js";
import BlockTire from "../world/block/type/BlockTire.js";
import BlockPropeller from "../world/block/type/BlockPropeller.js";
import BlockPosition from "../../util/BlockPosition.js";
import { OFF_GRID_WORLD_HEIGHT } from "../../util/OffGridConstants.js";
import * as THREE from "../../../../../../libraries/three.module.js";

export default class ContraptionEntity extends Entity {

    static SLEEP_TICKS = 20;
    static SLEEP_LINEAR_SPEED = 0.02;
    static SLEEP_ANGULAR_SPEED = 0.03;

    static VOID_Y = -32;

    static RAD_TO_DEG = 180.0 / Math.PI;

    static TREAD_PER_RPM = 2.0 * Math.PI * BlockTire.RADIUS / (20 * 60);

    static yawTurn(fromQuat, toQuat) {
        const relative = toQuat.clone().multiply(fromQuat.clone().invert());

        if (relative.w < 0.0) {
            relative.set(-relative.x, -relative.y, -relative.z, -relative.w);
        }

        return -2.0 * Math.atan2(relative.y, relative.w) * ContraptionEntity.RAD_TO_DEG;
    }

    static SYNC_INTERVAL = 20;

    static REMOTE_ACTIVE_RANGE = 96;

    static POSE_SYNC_INTERVAL = 2;

    static REMOTE_BLEND = 0.35;
    static REMOTE_SNAP_DISTANCE = 2.0;
    static REMOTE_SNAP_ANGLE = 0.7;

    static HOLD_DISTANCE = 3.0;

    static MIN_HOLD_DISTANCE = 1.0;
    static MAX_HOLD_DISTANCE = 8.0;

    static HOLD_SCROLL_STEP = 0.5;

    static WATER_DENSITY = 2.0;

    static WATER_VERTICAL_DRAG = 0.55;
    static WATER_HORIZONTAL_DRAG = 0.9;
    static WATER_ANGULAR_DRAG = 0.7;

    static MAX_WET_SPIN = 0.05;

    static MAX_FLOAT_SPEED = 0.06;
    static MAX_SINK_SPEED = 0.35;

    constructor(minecraft, world, blocks, x, y, z, options = null) {
        super(minecraft, world, -2);

        this.remote = !!(options && options.remote);
        this.syncId = options && options.syncId
            ? String(options.syncId)
            : ContraptionEntity.makeSyncId();

        this.cells = blocks.map((block) => ({
            x: block.x,
            y: block.y,
            z: block.z,
            id: block.id,
            data: block.data || 0,
            paint: ContraptionEntity.normalizeCellPaint(block.paint)
        }));
        this.boatCores = this.findBoatCores(this.cells);
        this.balancers = this.findBalancers(this.cells);
        this.tires = this.findTires(this.cells);
        this.propellers = this.findPropellers(this.cells);

        this.center = ContraptionEntity.centerOfMass(this.cells);

        this.heldByPlayer = false;

        this.pilot = null;

        this.wheelDriveSign = 0;

        this.riderSupport = null;

        this.remotePilot = null;

        this.inWater = false;

        this.hasRemotePose = false;
        this.remoteTargetPos = null;
        this.remoteTargetQuat = null;
        this.remoteFar = false;

        this.body = new ContraptionBody(this.createBodyCells(this.cells, this.center));
        this.body.pos.set(x, y, z);
        this.body.prevPos.copy(this.body.pos);
        this.body.prevQuat.copy(this.body.quat);

        this.width = Math.max(0.5, this.body.size.x);
        this.height = Math.max(0.5, this.body.size.y);

        this.asleep = false;
        this.quietTicks = 0;

        this.brightness = world && typeof world.getLightBrightness === "function"
            ? world.getLightBrightness(Math.floor(x), Math.floor(y), Math.floor(z))
            : 1.0;

        this.lightingBrightness = this.brightness;

        this.field = this.createField(minecraft, world);
        this.syncFieldPose(false);

        this.setPositionAndRotation(x, y, z, 0.0, 0.0);
        this.updateBoundingBox();

        this.initRenderer();
    }

    static makeSyncId() {
        return "contraption-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    }

    static isFiniteVector(vector) {
        return !!vector && [vector.x, vector.y, vector.z].every((value) =>
            typeof value === "number" && Number.isFinite(value));
    }

    static getBlockMass(id) {
        const block = Block.getById(id);
        const mass = block === null ? 1.0 : block.mass;
        return Number.isFinite(mass) && mass > 0.0 ? mass : 1.0;
    }

    static centerOfMass(cells) {
        let mass = 0.0;
        let x = 0.0;
        let y = 0.0;
        let z = 0.0;

        for (const cell of cells) {
            const cellMass = ContraptionEntity.getBlockMass(cell.id);

            mass += cellMass;
            x += (cell.x + 0.5) * cellMass;
            y += (cell.y + 0.5) * cellMass;
            z += (cell.z + 0.5) * cellMass;
        }

        if (!(mass > 0.0)) {
            return { x: 0.0, y: 0.0, z: 0.0 };
        }

        return { x: x / mass, y: y / mass, z: z / mass };
    }

    static normalizeCellPaint(value) {
        const index = Math.trunc(Number(value) || 0);
        return index > 0 && index < PaintPalette.size && !PaintPalette.isUndyed(index) ? index : 0;
    }

    static fromNetworkState(minecraft, world, state, remote = true) {
        if (!state || !Array.isArray(state.cells) || state.cells.length === 0) {
            return null;
        }

        const cells = [];
        for (const cell of state.cells) {
            if (!cell || typeof cell !== "object") {
                return null;
            }

            const x = Math.trunc(Number(cell.x));
            const y = Math.trunc(Number(cell.y));
            const z = Math.trunc(Number(cell.z));
            const id = Math.trunc(Number(cell.id));
            const data = Math.trunc(Number(cell.data) || 0);

            if (![x, y, z, id].every((value) => Number.isInteger(value)) || id <= 0) {
                return null;
            }

            cells.push({
                x: x,
                y: y,
                z: z,
                id: id,
                data: Math.max(0, Math.min(15, data)),
                paint: ContraptionEntity.normalizeCellPaint(cell.paint)
            });
        }

        if (!ContraptionEntity.isFiniteVector(state.center) || !ContraptionEntity.isFiniteVector(state.pos)) {
            return null;
        }

        const contraption = new ContraptionEntity(
            minecraft, world, cells,
            state.center.x, state.center.y, state.center.z,
            {remote: remote, syncId: state.id}
        );

        contraption.applyRemoteState(state);

        return contraption;
    }

    findBoatCores(cells) {
        return cells.filter((cell) => {
            const block = Block.getById(cell.id);
            return block !== null && block.isBoatCore === true;
        });
    }

    findTires(cells) {
        return cells.filter((cell) => {
            const block = Block.getById(cell.id);
            return block !== null && block.isTire === true;
        });
    }

    findPropellers(cells) {
        return cells.filter((cell) => {
            const block = Block.getById(cell.id);
            return block !== null && block.isPropeller === true;
        });
    }

    findBalancers(cells) {
        return cells.filter((cell) => {
            const block = Block.getById(cell.id);
            return block !== null && block.isBalancer === true;
        });
    }

    createBodyCells(cells, center) {
        return cells.map((cell) => {
            const block = Block.getById(cell.id);

            return {
                x: cell.x,
                y: cell.y,
                z: cell.z,
                id: cell.id,
                data: cell.data,
                mass: ContraptionEntity.getBlockMass(cell.id),
                suspension: block !== null && block.isSuspension === true,
                wheel: block !== null && block.isTire === true,
                wheelDrop: block !== null && block.isTire === true ? BlockTire.WHEEL_DROP : 0.0,
                axle: (Number(cell.data) & 7) === 4 || (Number(cell.data) & 7) === 5
                    ? new THREE.Vector3(1.0, 0.0, 0.0)
                    : new THREE.Vector3(0.0, 0.0, 1.0),
                offset: new THREE.Vector3(
                    cell.x + 0.5 - center.x,
                    cell.y + 0.5 - center.y,
                    cell.z + 0.5 - center.z
                )
            };
        });
    }

    createField(minecraft, world) {
        const field = new OffGridBlockField(minecraft);

        field._suppressCellSync = true;
        field.isolateNeighbors = true;

        field.exactCollision = true;

        field.acceptsRemoteWrites = false;
        field.bind(world, true);

        field.applyNetworkSnapshot(
            this.cells.map((cell) => ({
                x: cell.x,
                y: cell.y,
                z: cell.z,
                typeId: cell.id,
                data: cell.data,
                paint: cell.paint || 0
            })),
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: 0 },
            { x: this.center.x, y: this.center.y, z: this.center.z }
        );

        field.interpolateRotation = (partialTicks) => {
            const pose = this.getInterpolatedPose(partialTicks);
            field.group.quaternion.copy(pose.quaternion);
            field.group.position.copy(pose.position);
            field.group.updateMatrix();
            field.group.updateMatrixWorld(true);
        };

        field.getInterpolatedPoseTransform = (partialTicks) => {
            const pose = this.getInterpolatedPose(partialTicks);
            const euler = new THREE.Euler().setFromQuaternion(pose.quaternion, "XYZ");

            return {
                position: {
                    x: pose.position.x,
                    y: pose.position.y,
                    z: pose.position.z
                },
                rotation: {
                    x: euler.x,
                    y: euler.y,
                    z: euler.z
                }
            };
        };

        field.onCellEdit = (x, y, z, typeId, data, fromNetwork) =>
            this.rebuildFromField(fromNetwork === true);

        field.contraption = this;

        return field;
    }

    syncFieldPose(interpolate = true) {
        if (this.field === null) {
            return;
        }

        const euler = new THREE.Euler().setFromQuaternion(this.body.quat, "XYZ");

        const offset = {
            x: this.body.pos.x - this.center.x,
            y: this.body.pos.y - this.center.y,
            z: this.body.pos.z - this.center.z
        };

        this.field.rotation = {
            x: euler.x * ContraptionEntity.RAD_TO_DEG,
            y: euler.y * ContraptionEntity.RAD_TO_DEG,
            z: euler.z * ContraptionEntity.RAD_TO_DEG
        };
        this.field.previousOffset = interpolate
            ? { ...this.field.offset }
            : { ...offset };
        this.field.offset = offset;
        this.field.pivot = { x: this.center.x, y: this.center.y, z: this.center.z };

        this.field.applyTransform();
    }

    getInterpolatedPose(partialTicks) {
        const blend = Number.isFinite(partialTicks)
            ? Math.max(0.0, Math.min(1.0, partialTicks))
            : 1.0;

        const quaternion = this.body.prevQuat.clone().slerp(this.body.quat, blend);
        const position = this.body.prevPos.clone().lerp(this.body.pos, blend);

        const pivot = new THREE.Vector3(this.center.x, this.center.y, this.center.z)
            .applyQuaternion(quaternion);

        position.sub(pivot);

        return { quaternion: quaternion, position: position };
    }

    onEntityUpdate() {
        super.onEntityUpdate();

        if (this.isDead) {
            return;
        }

        if (this.remotePilot !== null && --this.remotePilot.ticksLeft <= 0) {
            this.remotePilot = null;
        }

        if (this.remote) {
            this.updateRemoteActivity();
            if (this.remoteFar) {
                return;
            }
        }

        this.updateLighting();

        if (this.heldByPlayer) {
            this.syncFieldPose();
            this.updateBoundingBox();
            return;
        }

        if (this.remote) {
            this.body.prevPos.copy(this.body.pos);
            this.body.prevQuat.copy(this.body.quat);
            this.interpolateRemote();
            this.updateWheelSpin();
            this.updatePropellerSpin();
            this.syncFieldPose();
            this.updateBoundingBox();
            this.carryRiders();
            return;
        }

        if (this.asleep && this.ticksExisted % 5 === 0 && !this.hasSupportBelow()) {
            this.wake();
        }

        this.body.prevPos.copy(this.body.pos);
        this.body.prevQuat.copy(this.body.quat);

        this.updatePilot();

        this.body.drive.set(0.0, 0.0, 0.0);

        if (this.applyWaterPhysics()) {
            this.asleep = false;
            this.quietTicks = 0;
        } else {
            this.driveWheels();
            this.drivePoweredWheels();
        }

        if (!this.asleep) {
            this.body.step((region) => this.world.getCollisionBoxes(
                region,
                this.collidesWithOffGridField,
                { downward: true, sneaking: false, ignoreOffGridField: this.field }
            ));

            this.updateSleepState();
        }

        this.updateWheelSpin();
        this.updatePropellerSpin();
        this.syncFieldPose();
        this.updateBoundingBox();
        this.carryRiders();

        if (this.ticksExisted === 1 || this.ticksExisted % ContraptionEntity.SYNC_INTERVAL === 0) {
            this.sendNetworkState();
        } else if (!this.asleep && this.ticksExisted % ContraptionEntity.POSE_SYNC_INTERVAL === 0) {
            this.sendNetworkState(this.serializePoseState());
        }

        if (this.y < ContraptionEntity.VOID_Y) {
            this.isDead = true;
            this.sendNetworkState({type: "contraption:remove", id: this.syncId});
            this.world.removeEntityById(this.id);
        }
    }

    isRemoteInRange() {
        const player = this.minecraft ? this.minecraft.player : null;
        if (!player) return true;
        if (this.world && this.world !== player.world) return true;

        const dx = player.x - this.body.pos.x;
        const dy = player.y - this.body.pos.y;
        const dz = player.z - this.body.pos.z;
        const range = ContraptionEntity.REMOTE_ACTIVE_RANGE;
        return dx * dx + dy * dy + dz * dz <= range * range;
    }

    updateRemoteActivity() {
        if (!this.remote) return;

        const inRange = this.isRemoteInRange();
        const far = !inRange;

        if (far === this.remoteFar) {
            return;
        }

        this.remoteFar = far;

        if (this.field !== null && this.field.group !== undefined) {
            this.field.group.visible = inRange;
        }

        if (inRange) {
            if (this.remoteTargetPos !== null) {
                this.body.pos.copy(this.remoteTargetPos);
            }
            if (this.remoteTargetQuat !== null) {
                this.body.quat.copy(this.remoteTargetQuat);
            }
            this.body.prevPos.copy(this.body.pos);
            this.body.prevQuat.copy(this.body.quat);
            this.syncFieldPose();
            this.updateBoundingBox();
        }
    }

    updateLighting() {
        if (this.remoteFar) {
            return;
        }
        if (this.field === null || this.world === null || this.field.regions.size === 0) {
            return;
        }

        if (this.ticksExisted % 20 !== 0) {
            return;
        }

        const brightness = typeof this.world.getLightBrightness === "function"
            ? this.world.getLightBrightness(
                Math.floor(this.body.pos.x),
                Math.floor(this.body.pos.y),
                Math.floor(this.body.pos.z)
            )
            : 1.0;

        if (Math.abs(brightness - this.lightingBrightness) < 0.02) {
            return;
        }

        this.brightness = brightness;
        this.lightingBrightness = brightness;
        this.field.rebuildAll();
    }

    updateBoundingBox() {
        this.boundingBox = this.body.computeBounds();
        this.x = this.body.pos.x;
        this.y = this.body.pos.y;
        this.z = this.body.pos.z;
    }

    cellWorldPoint(cell) {
        return new THREE.Vector3(
            cell.x + 0.5 - this.center.x,
            cell.y + 0.5 - this.center.y,
            cell.z + 0.5 - this.center.z
        ).applyQuaternion(this.body.quat).add(this.body.pos);
    }

    applyWaterPhysics() {
        if (this.world === null || this.world === undefined
            || typeof this.world.getBlockAt !== "function") {
            this.inWater = false;
            return false;
        }

        let submerged = 0.0;

        const liftOffset = new THREE.Vector3();

        for (const cell of this.cells) {
            const depth = this.cellSubmersion(cell);

            if (depth <= 0.0) {
                continue;
            }

            submerged += depth;

            liftOffset.addScaledVector(this.cellWorldPoint(cell).sub(this.body.pos), depth);
        }

        if (submerged <= 0.0) {
            this.inWater = false;
            return false;
        }

        this.inWater = true;

        liftOffset.multiplyScalar(1.0 / submerged);

        const wetness = Math.min(1.0, submerged / this.cells.length);

        this.body.vel.y *= ContraptionEntity.WATER_VERTICAL_DRAG;

        const horizontal = 1.0 - (1.0 - ContraptionEntity.WATER_HORIZONTAL_DRAG) * wetness;
        this.body.vel.x *= horizontal;
        this.body.vel.z *= horizontal;

        this.body.angVel.multiplyScalar(
            1.0 - (1.0 - ContraptionEntity.WATER_ANGULAR_DRAG) * wetness
        );

        const lift = ContraptionEntity.WATER_DENSITY
            * ContraptionBody.GRAVITY * submerged;

        this.body.applyImpulse(liftOffset, new THREE.Vector3(0.0, lift, 0.0));

        const spin = this.body.angVel.length();
        if (spin > ContraptionEntity.MAX_WET_SPIN) {
            this.body.angVel.multiplyScalar(ContraptionEntity.MAX_WET_SPIN / spin);
        }

        if (this.body.vel.y > ContraptionEntity.MAX_FLOAT_SPEED) {
            this.body.vel.y = ContraptionEntity.MAX_FLOAT_SPEED;
        } else if (this.body.vel.y < -ContraptionEntity.MAX_SINK_SPEED) {
            this.body.vel.y = -ContraptionEntity.MAX_SINK_SPEED;
        }

        this.drivePoweredPropellers();

        if (this.boatCores.length > 0) {
            this.driveBoat();
        }

        this.applyBalancer();

        return true;
    }

    applyBalancer() {
        if (this.balancers.length === 0) {
            return;
        }

        const up = new THREE.Vector3(0.0, 1.0, 0.0).applyQuaternion(this.body.quat);

        const axis = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0.0, 1.0, 0.0));
        const tilt = axis.length();

        if (tilt > 1e-4) {
            this.body.angVel.addScaledVector(axis.normalize(), tilt * BlockBalancer.RIGHTING);
        } else if (up.y < 0.0) {
            axis.set(1.0, 0.0, 0.0).applyQuaternion(this.body.quat).normalize();
            this.body.angVel.addScaledVector(axis, BlockBalancer.RIGHTING);
        }

        this.body.angVel.x *= BlockBalancer.TILT_DAMPING;
        this.body.angVel.z *= BlockBalancer.TILT_DAMPING;
    }

    cellSubmersion(cell) {
        const centre = this.cellWorldPoint(cell);

        let highestWet = -Infinity;

        for (const offsetY of [-0.49, -0.17, 0.17, 0.49]) {
            const y = centre.y + offsetY;

            if (this.isWaterAt(centre.x, y, centre.z)) {
                highestWet = y;
            }
        }

        if (highestWet === -Infinity) {
            return 0.0;
        }

        const surface = Math.floor(highestWet) + 1.0;
        const bottom = centre.y - 0.5;

        return Math.min(1.0, Math.max(0.0, surface - bottom));
    }

    steerInput() {
        let forward = 0.0;
        let turn = 0.0;
        let yaw = null;

        if (this.pilot !== null) {
            forward = this.pilot.steerForward;
            turn = this.pilot.steerStrafe;
            yaw = this.pilot.rotationYaw;
        } else if (this.remotePilot !== null) {
            forward = this.remotePilot.forward;
            turn = this.remotePilot.strafe;
            yaw = this.remotePilot.yaw;
        } else {
            return null;
        }

        forward = Number.isFinite(forward) ? Math.max(-1.0, Math.min(1.0, forward)) : 0.0;
        turn = Number.isFinite(turn) ? Math.max(-1.0, Math.min(1.0, turn)) : 0.0;

        if (!Number.isFinite(yaw)) {
            return null;
        }

        return {forward: forward, turn: turn, yaw: yaw};
    }

    driveBoat() {
        const input = this.steerInput();
        if (input === null) {
            return;
        }

        const forward = input.forward;
        const turn = input.turn;
        const yaw = input.yaw;

        if (Math.abs(forward) > 1e-4) {
            const radians = (yaw + 180.0) * Math.PI / 180.0;
            const sin = Math.sin(radians);
            const cos = Math.cos(radians);

            this.body.vel.x += forward * sin * BlockBoatCore.STEER_THRUST;
            this.body.vel.z += -forward * cos * BlockBoatCore.STEER_THRUST;

            const speed = Math.hypot(this.body.vel.x, this.body.vel.z);
            if (speed > BlockBoatCore.MAX_STEER_SPEED) {
                const limit = BlockBoatCore.MAX_STEER_SPEED / speed;
                this.body.vel.x *= limit;
                this.body.vel.z *= limit;
            }
        }

        if (Math.abs(turn) > 1e-4) {
            this.body.angVel.y += turn * BlockBoatCore.STEER_TURN;
        }
    }

    driveWheels() {
        const input = this.steerInput();

        if (input === null || Math.abs(input.forward) < 1e-4) {
            this.wheelDriveSign = 0;
        }

        if (this.tires.length === 0 || this.boatCores.length === 0 || !this.body.touching) {
            return;
        }

        if (input === null) {
            return;
        }

        if (Math.abs(input.forward) < 1e-4 && Math.abs(input.turn) < 1e-4) {
            return;
        }

        this.wake();

        if (Math.abs(input.forward) > 1e-4) {
            const axis = this.driveAxis().applyQuaternion(this.body.quat);
            axis.y = 0.0;

            const flat = axis.length();
            if (flat > 1e-4) {
                axis.multiplyScalar(1.0 / flat);

                if (this.wheelDriveSign === 0) {
                    const radians = (input.yaw + 180.0) * Math.PI / 180.0;
                    const look = Math.sin(radians) * axis.x - Math.cos(radians) * axis.z;

                    this.wheelDriveSign = look < 0.0 ? -1 : 1;
                }

                const speed = input.forward * BlockBoatCore.MAX_WHEEL_SPEED * this.wheelDriveSign;

                this.body.drive.set(axis.x * speed, 0.0, axis.z * speed);
            }
        }

        if (Math.abs(input.turn) > 1e-4) {
            this.body.angVel.y += input.turn * BlockBoatCore.STEER_TURN;
        }

        const spin = this.body.angVel.y;
        if (Math.abs(spin) > BlockBoatCore.MAX_WHEEL_TURN) {
            this.body.angVel.y = Math.sign(spin) * BlockBoatCore.MAX_WHEEL_TURN;
        }
    }

    drivePoweredWheels() {
        if (this.field === null || this.tires.length === 0 || !this.body.touching) {
            return;
        }

        if (this.body.drive.lengthSq() > 0.0) {
            return;
        }

        const tick = this.world !== null && this.world !== undefined ? this.world.ticks : 0;

        let alongX = 0.0;
        let alongZ = 0.0;
        let powered = 0;

        for (const cell of this.tires) {
            const block = Block.getById(cell.id);
            if (block === null || typeof block.getShaftRpm !== "function") {
                continue;
            }

            const rpm = block.getShaftRpm(this.field, cell.x, cell.y, cell.z, tick);
            if (!(rpm > 0.0)) {
                continue;
            }

            const direction = block.getShaftDirection(this.field, cell.x, cell.y, cell.z, tick) < 0
                ? -1.0
                : 1.0;
            const speed = rpm * ContraptionEntity.TREAD_PER_RPM * direction;
            const facing = (cell.data || 0) & 7;

            if (facing === 4 || facing === 5) {
                alongZ += speed;
            } else {
                alongX -= speed;
            }

            powered++;
        }

        if (powered === 0) {
            return;
        }

        this.body.drive.set(alongX / powered, 0.0, alongZ / powered);

        this.wake();
    }

    driveAxis() {
        let alongX = 0;
        let alongZ = 0;

        for (const cell of this.tires) {
            const facing = (cell.data || 0) & 7;

            if (facing === 4 || facing === 5) {
                alongZ++;
            } else {
                alongX++;
            }
        }

        return alongX >= alongZ
            ? new THREE.Vector3(1.0, 0.0, 0.0)
            : new THREE.Vector3(0.0, 0.0, 1.0);
    }

    updateWheelSpin() {
        if (this.field === null || this.tires.length === 0) {
            return;
        }

        const velocity = this.body.vel;
        if (Math.abs(velocity.x) + Math.abs(velocity.z) < 1e-5) {
            return;
        }

        const local = velocity.clone().applyQuaternion(this.body.quat.clone().invert());

        for (const cell of this.tires) {
            const facing = (cell.data || 0) & 7;
            const rolled = facing === 4 || facing === 5
                ? local.z / BlockTire.RADIUS
                : -local.x / BlockTire.RADIUS;

            this.field.advanceWheelAngle(cell.x, cell.y, cell.z, rolled * ContraptionEntity.RAD_TO_DEG);
        }
    }

    updatePropellerSpin() {
        if (this.field === null || this.propellers.length === 0) {
            return;
        }

        const tick = this.world !== null && this.world !== undefined ? this.world.ticks : 0;
        const local = this.body.vel.clone().applyQuaternion(this.body.quat.clone().invert());

        for (const cell of this.propellers) {
            const axis = (cell.data || 0) & 3;
            const flow = axis === 1 ? local.x : axis === 2 ? local.z : local.y;

            const block = Block.getById(cell.id);

            let rpm = 0.0;
            let direction = 1.0;

            if (block !== null && typeof block.getShaftRpm === "function") {
                rpm = block.getShaftRpm(this.field, cell.x, cell.y, cell.z, tick);
                direction = block.getShaftDirection(this.field, cell.x, cell.y, cell.z, tick) < 0
                    ? -1.0
                    : 1.0;
            }

            const degrees = rpm > 0.0
                ? rpm * 360.0 / 1200.0 * direction
                : -flow / BlockPropeller.RADIUS * ContraptionEntity.RAD_TO_DEG;

            this.field.advanceWheelAngle(cell.x, cell.y, cell.z, degrees);
        }
    }

    drivePoweredPropellers() {
        if (this.field === null || this.propellers.length === 0) {
            return;
        }

        const tick = this.world !== null && this.world !== undefined ? this.world.ticks : 0;

        let pushX = 0.0;
        let pushY = 0.0;
        let pushZ = 0.0;
        let powered = 0;

        for (const cell of this.propellers) {
            const block = Block.getById(cell.id);
            if (block === null || typeof block.getShaftRpm !== "function") {
                continue;
            }

            const rpm = block.getShaftRpm(this.field, cell.x, cell.y, cell.z, tick);
            if (!(rpm > 0.0)) {
                continue;
            }

            const direction = block.getShaftDirection(this.field, cell.x, cell.y, cell.z, tick) < 0
                ? -1.0
                : 1.0;
            const thrust = rpm * BlockPropeller.THRUST_PER_RPM * direction;
            const axis = (cell.data || 0) & 3;

            if (axis === 1) {
                pushX += thrust;
            } else if (axis === 2) {
                pushZ += thrust;
            } else {
                pushY += thrust;
            }

            powered++;
        }

        if (powered === 0) {
            return;
        }

        const push = new THREE.Vector3(pushX, pushY, pushZ).multiplyScalar(1.0 / powered);
        if (push.lengthSq() < 1e-12) {
            return;
        }

        const heading = push.clone().normalize();
        this.body.vel.add(push);

        const along = this.body.vel.dot(heading);
        const limit = BlockPropeller.MAX_DRIVE_SPEED;
        if (Math.abs(along) > limit) {
            this.body.vel.addScaledVector(heading, Math.sign(along) * limit - along);
        }
    }

    applyRemoteControl(payload) {
        if (this.remote || !payload) {
            return;
        }

        const forward = Number(payload.forward);
        const strafe = Number(payload.strafe);
        const yaw = Number(payload.yaw);

        if (!Number.isFinite(forward) || !Number.isFinite(strafe)) {
            return;
        }

        this.remotePilot = {
            forward: Math.max(-1.0, Math.min(1.0, forward)),
            strafe: Math.max(-1.0, Math.min(1.0, strafe)),
            yaw: Number.isFinite(yaw) ? yaw : 0.0,
            ticksLeft: 20
        };

        this.wake();
    }

    updatePilot() {
        if (this.pilot !== null
            && (this.pilot.isDead || this.pilot.boatContraption !== this)) {
            this.pilot = null;
        }
    }

    isSteerableAt(player) {
        if (this.isDead || this.heldByPlayer || this.boatCores.length === 0) {
            return false;
        }

        return player.isSneaking() !== true;
    }

    cellTopY(cell) {
        return cell.y + 1.0 - this.center.y;
    }

    supportCellFor(local) {
        const support = this.riderSupport;

        if (support !== null) {
            const cell = this.cells.find((candidate) =>
                candidate.x === support.x && candidate.y === support.y && candidate.z === support.z);

            if (cell !== undefined) {
                const top = this.cellTopY(cell);

                if (Math.abs(local.x - (cell.x + 0.5 - this.center.x)) <= 0.9
                    && Math.abs(local.z - (cell.z + 0.5 - this.center.z)) <= 0.9
                    && local.y >= top - 1.5
                    && local.y <= top + 0.9) {
                    return cell;
                }
            }

            this.riderSupport = null;
        }

        let best = null;
        let bestDistance = Infinity;

        for (const cell of this.cells) {
            if (Math.abs(local.x - (cell.x + 0.5 - this.center.x)) > 0.55) {
                continue;
            }
            if (Math.abs(local.z - (cell.z + 0.5 - this.center.z)) > 0.55) {
                continue;
            }

            const top = this.cellTopY(cell);
            const distance = Math.abs(local.y - top);

            if (local.y < top - 0.6 || local.y > top + 0.25 || distance >= bestDistance) {
                continue;
            }

            best = cell;
            bestDistance = distance;
        }

        this.riderSupport = best === null
            ? null
            : { x: best.x, y: best.y, z: best.z };

        return best;
    }

    carryRiders(fromPos = this.body.prevPos, fromQuat = this.body.prevQuat) {
        const player = this.minecraft ? this.minecraft.player : null;

        if (!player || player.isDead || this.heldByPlayer) {
            this.riderSupport = null;
            return;
        }

        const local = new THREE.Vector3(
            player.x - fromPos.x,
            player.y - fromPos.y,
            player.z - fromPos.z
        ).applyQuaternion(fromQuat.clone().invert());

        const support = this.supportCellFor(local);

        if (support === null) {
            return;
        }

        const turned = ContraptionEntity.yawTurn(fromQuat, this.body.quat);
        if (turned !== 0.0 && Number.isFinite(player.rotationYaw)) {
            player.rotationYaw += turned;
        }

        const deckTop = this.cellTopY(support);

        const lift = local.y < deckTop;
        if (lift) {
            local.y = deckTop;
        }

        const target = local.applyQuaternion(this.body.quat).add(this.body.pos);

        const move = this.clampRiderMove(player, target);

        if (Math.abs(move.x) + Math.abs(move.y) + Math.abs(move.z) < 1e-6) {
            return;
        }

        player.setPosition(
            player.x + move.x,
            player.y + move.y,
            player.z + move.z
        );

        if (lift && move.y > 0.0 && player.motionY < 0.0) {
            player.motionY = 0.0;
        }
    }

    clampRiderMove(player, target) {
        const move = {
            x: target.x - player.x,
            y: target.y - player.y,
            z: target.z - player.z
        };

        if (this.world === null || this.world === undefined
            || typeof this.world.getCollisionBoxes !== "function") {
            return move;
        }

        const box = player.boundingBox;

        if (!box) {
            return move;
        }

        const overlapsX = (other) => other.minX < box.maxX && other.maxX > box.minX;
        const overlapsZ = (other) => other.minZ < box.maxZ && other.maxZ > box.minZ;

        if (move.y > 0.0) {
            for (const other of this.world.getCollisionBoxes(box.expand(0.0, move.y, 0.0), false)) {
                if (!overlapsX(other) || !overlapsZ(other) || other.minY < box.maxY) {
                    continue;
                }

                move.y = Math.min(move.y, other.minY - box.maxY);
            }
        } else if (move.y < 0.0) {
            for (const other of this.world.getCollisionBoxes(box.expand(0.0, move.y, 0.0), false)) {
                if (!overlapsX(other) || !overlapsZ(other) || other.maxY > box.minY) {
                    continue;
                }

                move.y = Math.max(move.y, other.maxY - box.minY);
            }
        }

        if (move.x !== 0.0) {
            for (const other of this.world.getCollisionBoxes(box.expand(move.x, move.y, 0.0), false)) {
                move.x = other.clipXCollide(box, move.x);
            }
        }

        if (move.z !== 0.0) {
            const moved = box.offset(move.x, move.y, 0.0);

            for (const other of this.world.getCollisionBoxes(moved.expand(0.0, 0.0, move.z), false)) {
                move.z = other.clipZCollide(moved, move.z);
            }
        }

        return move;
    }

    isWaterAt(x, y, z) {
        const block = Block.getById(this.world.getBlockAt(
            Math.floor(x), Math.floor(y), Math.floor(z)
        ));

        return block !== null && block.isLiquid() && !block.isLava();
    }

    beginHold() {
        this.heldByPlayer = true;
        this.asleep = true;
        this.quietTicks = 0;
        this.body.sleep();

        this.body.prevPos.copy(this.body.pos);
        this.body.prevQuat.copy(this.body.quat);
    }

    refreshHeldRotation() {
        if (!this.heldByPlayer) {
            return;
        }

        this.body.prevQuat.copy(this.body.quat);
    }

    rotateHeld(yawDegrees, pitchDegrees, rollDegrees, look) {
        if (!this.heldByPlayer) {
            return;
        }

        const forward = new THREE.Vector3(
            Number(look?.x) || 0.0,
            Number(look?.y) || 0.0,
            Number(look?.z) || 0.0
        );

        if (forward.lengthSq() < 1e-6) {
            forward.set(0.0, 0.0, -1.0);
        }

        forward.normalize();

        const up = new THREE.Vector3(0.0, 1.0, 0.0);
        const right = new THREE.Vector3().crossVectors(forward, up);

        if (right.lengthSq() < 1e-6) {
            right.set(1.0, 0.0, 0.0);
        }

        right.normalize();

        const turn = new THREE.Quaternion();
        const axis = new THREE.Vector3();
        const turns = [
            [up, yawDegrees],
            [right, pitchDegrees],
            [forward, rollDegrees]
        ];

        for (const [turnAxis, degrees] of turns) {
            if (!Number.isFinite(degrees) || degrees === 0.0) {
                continue;
            }

            turn.setFromAxisAngle(axis.copy(turnAxis), degrees * Math.PI / 180.0);
            this.body.quat.premultiply(turn).normalize();
        }

    }

    holdAt(x, y, z) {
        this.body.prevPos.copy(this.body.pos);
        this.body.pos.set(x, y, z);
        this.body.vel.set(0.0, 0.0, 0.0);
        this.body.angVel.set(0.0, 0.0, 0.0);

        this.syncFieldPose();
        this.updateBoundingBox();
    }

    release() {
        if (!this.heldByPlayer) {
            return;
        }

        this.heldByPlayer = false;
        this.wake();

        this.sendNetworkState();
    }

    updateSleepState() {
        const resting = this.body.touching
            && this.body.vel.length() < ContraptionEntity.SLEEP_LINEAR_SPEED
            && this.body.angVel.length() < ContraptionEntity.SLEEP_ANGULAR_SPEED;

        if (!resting) {
            this.quietTicks = 0;
            return;
        }

        if (++this.quietTicks < ContraptionEntity.SLEEP_TICKS) {
            return;
        }

        this.asleep = true;
        this.body.sleep();
    }

    wake() {
        this.asleep = false;
        this.quietTicks = 0;
        this.body.wake();
    }

    hasSupportBelow() {
        const world = this.world;
        const box = this.boundingBox;

        if (!world || typeof world.getCollisionBoxes !== "function" || !box) {
            return true;
        }

        const probe = {
            minX: box.minX - 0.05,
            minY: box.minY - 0.2,
            minZ: box.minZ - 0.05,
            maxX: box.maxX + 0.05,
            maxY: box.minY + 0.05,
            maxZ: box.maxZ + 0.05
        };

        const boxes = world.getCollisionBoxes(probe, true, {
            downward: true,
            sneaking: false,
            ignoreOffGridField: this.field
        });

        for (const other of boxes) {
            if (other.maxY < box.minY - 0.15 || other.maxY > box.minY + 0.05) {
                continue;
            }
            if (other.maxX <= probe.minX || other.minX >= probe.maxX) {
                continue;
            }
            if (other.maxZ <= probe.minZ || other.minZ >= probe.maxZ) {
                continue;
            }

            return true;
        }

        return false;
    }

    rebuildFromField(fromNetwork = false) {
        if (this.field === null) {
            return;
        }

        const before = this.cells;

        const cells = [...this.field.cells.values()].map((cell) => ({
            x: cell.x,
            y: cell.y,
            z: cell.z,
            id: cell.typeId,
            data: cell.data || 0,
            paint: cell.paint || 0
        }));

        if (cells.length === 0) {
            this.isDead = true;
            this.sendToServer({type: "contraption:remove", id: this.syncId});
            this.world.removeEntityById(this.id);
            return;
        }

        const center = ContraptionEntity.centerOfMass(cells);

        const shift = new THREE.Vector3(
            center.x - this.center.x,
            center.y - this.center.y,
            center.z - this.center.z
        ).applyQuaternion(this.body.quat);

        const worldCenter = this.body.pos.clone().add(shift);

        const body = new ContraptionBody(this.createBodyCells(cells, center));
        body.pos.copy(worldCenter);
        body.quat.copy(this.body.quat);
        body.vel.copy(this.body.vel);
        body.angVel.copy(this.body.angVel);
        body.prevPos.copy(worldCenter);
        body.prevQuat.copy(this.body.quat);

        this.center = center;
        this.cells = cells;
        this.boatCores = this.findBoatCores(cells);
        this.balancers = this.findBalancers(cells);
        this.tires = this.findTires(cells);
        this.propellers = this.findPropellers(cells);
        this.body = body;
        this.width = Math.max(0.5, body.size.x);
        this.height = Math.max(0.5, body.size.y);

        this.syncFieldPose();
        this.updateBoundingBox();
        this.wake();

        if (!fromNetwork) {
            this.sendCellEdits(before, cells);
        }
    }

    static diffCells(before, after) {
        const keyOf = (cell) => cell.x + "," + cell.y + "," + cell.z;
        const beforeAt = new Map(before.map((cell) => [keyOf(cell), cell]));
        const afterKeys = new Set(after.map(keyOf));

        const add = [];
        for (const cell of after) {
            const old = beforeAt.get(keyOf(cell));
            if (old === undefined || old.id !== cell.id || (old.data || 0) !== (cell.data || 0)
                || (old.paint || 0) !== (cell.paint || 0)) {
                add.push({
                    x: cell.x,
                    y: cell.y,
                    z: cell.z,
                    id: cell.id,
                    data: cell.data || 0,
                    paint: cell.paint || 0
                });
            }
        }

        const remove = [];
        for (const cell of before) {
            if (!afterKeys.has(keyOf(cell))) {
                remove.push({x: cell.x, y: cell.y, z: cell.z});
            }
        }

        return {add: add, remove: remove};
    }

    sendCellEdits(before, after) {
        const {add, remove} = ContraptionEntity.diffCells(before, after);
        if (add.length === 0 && remove.length === 0) {
            return;
        }

        this.sendToServer({
            type: "contraption:cell",
            id: this.syncId,
            add: add,
            remove: remove
        });
    }

    applyCellEdits(add, remove) {
        if (this.field === null) {
            return;
        }

        if (Array.isArray(remove)) {
            for (const cell of remove) {
                if (!cell) continue;

                const x = Math.trunc(Number(cell.x));
                const y = Math.trunc(Number(cell.y));
                const z = Math.trunc(Number(cell.z));
                if (![x, y, z].every((value) => Number.isInteger(value))) continue;

                this.field.applyWrite(x, y, z, 0, 0, true);
            }
        }

        if (Array.isArray(add)) {
            for (const cell of add) {
                if (!cell) continue;

                const x = Math.trunc(Number(cell.x));
                const y = Math.trunc(Number(cell.y));
                const z = Math.trunc(Number(cell.z));
                const id = Math.trunc(Number(cell.id));
                if (![x, y, z, id].every((value) => Number.isInteger(value)) || id <= 0) continue;

                const data = Math.max(0, Math.min(15, Math.trunc(Number(cell.data) || 0)));
                this.field.applyWrite(x, y, z, id, data, true);

                const paint = ContraptionEntity.normalizeCellPaint(cell.paint);
                this.field.setCellTint(x, y, z, paint);

                const known = this.cells.find((entry) =>
                    entry.x === x && entry.y === y && entry.z === z);
                if (known !== undefined) {
                    known.paint = paint;
                }
            }
        }
    }

    cellPainted(x, y, z) {
        if (this.field === null || this.remote) {
            return;
        }

        const cell = this.cells.find((entry) => entry.x === x && entry.y === y && entry.z === z);
        if (cell === undefined) {
            return;
        }

        const fieldCell = this.field.cells.get(x + "," + y + "," + z);
        cell.paint = fieldCell ? (fieldCell.paint || 0) : 0;

        this.sendToServer({
            type: "contraption:cell",
            id: this.syncId,
            add: [{
                x: x,
                y: y,
                z: z,
                id: cell.id,
                data: cell.data || 0,
                paint: cell.paint
            }],
            remove: []
        });
    }

    disassemble() {
        if (this.field === null || this.isDead || this.heldByPlayer) {
            return false;
        }

        const world = this.world;
        if (!world || typeof world.setBlockAt !== "function") {
            return false;
        }

        this.field.unbindFromWorld();

        const origin = {
            x: Math.round(this.body.pos.x - this.center.x),
            y: Math.round(this.body.pos.y - this.center.y),
            z: Math.round(this.body.pos.z - this.center.z)
        };

        const shift = ContraptionEntity.findFreePlacement(world, this.cells, origin);
        if (shift === null) {
            this.field.bind(world, true);
            return false;
        }

        const snapped = this.cells.map((cell) => {
            const block = Block.getById(cell.id);
            let data = (cell.data || 0) & 0xF;
            if (block !== null && block.isAssembler === true) {
                data &= ~8;
            }

            return {
                x: cell.x + shift.x,
                y: cell.y + shift.y,
                z: cell.z + shift.z,
                id: cell.id,
                data: data,
                paint: cell.paint || 0
            };
        });

        this.isDead = true;
        this.sendToServer({type: "contraption:remove", id: this.syncId});

        for (const block of snapped) {
            world.setBlockAt(block.x, block.y, block.z, block.id, block.data);
            if (typeof world.setBlockDataAt === "function") {
                world.setBlockDataAt(block.x, block.y, block.z, block.data);
            }
            this.sendBlockPlacement(block.x, block.y, block.z, block.id, block.data);

            if (block.paint) {
                world.setBlockTint(block.x, block.y, block.z, block.paint);
                this.sendToServer({
                    type: "paint",
                    x: block.x,
                    y: block.y,
                    z: block.z,
                    color: block.paint
                });
            }
        }

        world.removeEntityById(this.id);

        return true;
    }

    static findFreePlacement(world, cells, origin) {
        for (let radius = 0; radius <= 2; radius++) {
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dy = -radius; dy <= radius; dy++) {
                    for (let dz = -radius; dz <= radius; dz++) {
                        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== radius) {
                            continue;
                        }

                        const shift = {
                            x: origin.x + dx,
                            y: origin.y + dy,
                            z: origin.z + dz
                        };

                        if (ContraptionEntity.machineFits(world, cells, shift)) {
                            return shift;
                        }
                    }
                }
            }
        }

        return null;
    }

    static machineFits(world, cells, shift) {
        for (const cell of cells) {
            const x = cell.x + shift.x;
            const y = cell.y + shift.y;
            const z = cell.z + shift.z;

            if (y < 0 || y >= OFF_GRID_WORLD_HEIGHT) {
                return false;
            }

            if (!ContraptionEntity.isBlockSpaceFree(world, x, y, z)) {
                return false;
            }
        }

        return true;
    }

    static isBlockSpaceFree(world, x, y, z) {
        const typeId = world.getBlockAt(x, y, z);
        if (!typeId) {
            return true;
        }

        const block = Block.getById(typeId);
        if (block === null) {
            return false;
        }

        return typeof block.isReplaceable === "function"
            && block.isReplaceable(world, x, y, z) === true;
    }

    sendBlockPlacement(x, y, z, id, data) {
        const controller = this.minecraft && this.minecraft.playerController;
        if (!controller || typeof controller.sendBlockPlacementPacket !== "function") {
            return;
        }

        try {
            controller.sendBlockPlacementPacket(
                new BlockPosition(x, y - 1, z), 1, { id: id }, data
            );
        } catch (error) {
        }
    }

    onBlockChanged(x, y, z) {
        if (!this.asleep || this.heldByPlayer) {
            return;
        }

        const box = this.boundingBox;
        if (x < box.minX - 1.0 || x > box.maxX + 1.0
            || y < box.minY - 1.0 || y > box.maxY + 1.0
            || z < box.minZ - 1.0 || z > box.maxZ + 1.0) {
            return;
        }

        this.wake();
    }

    serializePoseState() {
        const round = (value) => Math.round(value * 10000) / 10000;
        const vector = (v) => ({ x: round(v.x), y: round(v.y), z: round(v.z) });

        return {
            type: "contraption:pose",
            id: this.syncId,
            asleep: false,
            pos: vector(this.body.pos),
            quat: {
                x: round(this.body.quat.x),
                y: round(this.body.quat.y),
                z: round(this.body.quat.z),
                w: round(this.body.quat.w)
            },
            vel: vector(this.body.vel),
            angVel: vector(this.body.angVel)
        };
    }

    serializeState() {
        const round = (value) => Math.round(value * 10000) / 10000;

        const state = {
            id: this.syncId,
            asleep: this.asleep,
            cells: this.cells.map((cell) => ({
                x: cell.x,
                y: cell.y,
                z: cell.z,
                id: cell.id,
                data: cell.data || 0,
                paint: cell.paint || 0
            })),
            center: {
                x: round(this.center.x),
                y: round(this.center.y),
                z: round(this.center.z)
            },
            pos: {
                x: round(this.body.pos.x),
                y: round(this.body.pos.y),
                z: round(this.body.pos.z)
            },
            quat: {
                x: round(this.body.quat.x),
                y: round(this.body.quat.y),
                z: round(this.body.quat.z),
                w: round(this.body.quat.w)
            }
        };

        if (!this.asleep) {
            state.vel = {
                x: round(this.body.vel.x),
                y: round(this.body.vel.y),
                z: round(this.body.vel.z)
            };
            state.angVel = {
                x: round(this.body.angVel.x),
                y: round(this.body.angVel.y),
                z: round(this.body.angVel.z)
            };
        }

        return state;
    }

    hasSameCells(cells) {
        if (!Array.isArray(cells) || cells.length !== this.cells.length) {
            return false;
        }

        const keyOf = (cell) => cell.x + "," + cell.y + "," + cell.z;
        const mine = new Map(this.cells.map((cell) => [keyOf(cell), cell]));

        for (const other of cells) {
            if (!other) {
                return false;
            }

            const cell = mine.get(keyOf(other));

            if (cell === undefined
                || cell.id !== other.id || (cell.data || 0) !== (other.data || 0)) {
                return false;
            }
        }

        return true;
    }

    interpolateRemote() {
        const blend = ContraptionEntity.REMOTE_BLEND;

        if (this.remoteTargetPos !== null) {
            this.body.pos.lerp(this.remoteTargetPos, blend);
        }

        if (this.remoteTargetQuat !== null) {
            this.body.quat.slerp(this.remoteTargetQuat, blend);
            if (this.body.quat.lengthSq() < 1e-8) {
                this.body.quat.copy(this.remoteTargetQuat);
            } else {
                this.body.quat.normalize();
            }
        }
    }

    applyRemoteState(state) {
        if (!state) {
            return;
        }

        const previousPos = this.body.pos.clone();
        const previousQuat = this.body.quat.clone();

        const hasPos = ContraptionEntity.isFiniteVector(state.pos);
        const targetPos = hasPos
            ? new THREE.Vector3(state.pos.x, state.pos.y, state.pos.z)
            : null;

        let targetQuat = null;
        const quat = state.quat;
        if (quat) {
            const length = Math.hypot(quat.x, quat.y, quat.z, quat.w);
            if (Number.isFinite(length) && length > 1e-8) {
                targetQuat = new THREE.Quaternion(quat.x / length, quat.y / length, quat.z / length, quat.w / length);
            }
        }

        let snap = !this.remote || !this.hasRemotePose;
        if (!snap && targetPos !== null && this.remoteTargetPos !== null
            && targetPos.distanceToSquared(this.remoteTargetPos)
                > ContraptionEntity.REMOTE_SNAP_DISTANCE * ContraptionEntity.REMOTE_SNAP_DISTANCE) {
            snap = true;
        }
        if (!snap && targetQuat !== null && this.remoteTargetQuat !== null
            && Math.abs(targetQuat.dot(this.remoteTargetQuat)) < ContraptionEntity.REMOTE_SNAP_ANGLE) {
            snap = true;
        }

        if (snap) {
            if (targetPos !== null) {
                this.body.pos.copy(targetPos);
                this.body.prevPos.copy(targetPos);
            }
            if (targetQuat !== null) {
                this.body.quat.copy(targetQuat);
                this.body.prevQuat.copy(targetQuat);
            }
            this.remoteTargetPos = targetPos === null ? null : targetPos.clone();
            this.remoteTargetQuat = targetQuat === null ? null : targetQuat.clone();
        } else {
            if (targetPos !== null) {
                this.remoteTargetPos = targetPos;
            }
            if (targetQuat !== null) {
                this.remoteTargetQuat = targetQuat;
            }
        }

        this.body.vel.set(0.0, 0.0, 0.0);
        this.body.angVel.set(0.0, 0.0, 0.0);

        if (ContraptionEntity.isFiniteVector(state.vel)) {
            this.body.vel.set(state.vel.x, state.vel.y, state.vel.z);
        }
        if (ContraptionEntity.isFiniteVector(state.angVel)) {
            this.body.angVel.set(state.angVel.x, state.angVel.y, state.angVel.z);
        }

        this.asleep = state.asleep !== false;
        this.quietTicks = this.asleep ? ContraptionEntity.SLEEP_TICKS : 0;

        if (this.asleep) {
            this.body.sleep();
        }

        if (this.remote) {
            this.updateRemoteActivity();
            if (this.remoteFar) {
                return;
            }
        }

        this.syncFieldPose(snap);
        this.updateBoundingBox();

        if (this.remote) {
            if (this.hasRemotePose && snap) {
                this.carryRiders(previousPos, previousQuat);
            }
            this.hasRemotePose = true;
        }
    }

    adoptLocalSimulation() {
        if (!this.remote) {
            return;
        }

        this.remote = false;
        this.remoteTargetPos = null;
        this.remoteTargetQuat = null;
        this.hasRemotePose = false;
        this.quietTicks = 0;
        this.body.wake();
    }

    claimSimulation() {
        this.sendToServer({type: "contraption:claim", id: this.syncId});
    }

    getNetworkManager() {
        const controller = this.minecraft && this.minecraft.playerController;
        const handler = controller && typeof controller.getNetworkHandler === "function"
            ? controller.getNetworkHandler()
            : null;
        const manager = handler && typeof handler.getNetworkManager === "function"
            ? handler.getNetworkManager()
            : null;

        return manager && typeof manager.sendJson === "function" ? manager : null;
    }

    sendToServer(payload) {
        const manager = this.getNetworkManager();
        if (manager === null) {
            return;
        }
        if (typeof manager.isConnected === "function" && !manager.isConnected()) {
            return;
        }

        try {
            manager.sendJson(payload);
        } catch (error) {
        }
    }

    sendNetworkState(payload = null) {
        if (this.remote) {
            return;
        }

        this.sendToServer(payload === null
            ? {type: "contraption:state", ...this.serializeState()}
            : payload);
    }

    onEntityRemoved() {
        if (this.pilot !== null) {
            const pilot = this.pilot;
            this.pilot = null;
            pilot.leaveBoat();
        }

        if (this.field !== null) {
            this.field.onCellEdit = null;
            this.field.dispose();
            this.field = null;
        }
    }
}
