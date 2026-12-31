import * as THREE from "../../../../../../libraries/three.module.js";
import BoundingBox from "../../util/BoundingBox.js";

const CELL_HALF = 0.5;

const CELL_MASS = 1.0;

const CELL_RADIUS = CELL_HALF * Math.sqrt(3.0);

const WHEEL_RADIUS = 0.5;
const WHEEL_HALF_WIDTH = 0.25;

const WHEEL_REACH = Math.sqrt(WHEEL_RADIUS * WHEEL_RADIUS + WHEEL_HALF_WIDTH * WHEEL_HALF_WIDTH);

const AXIS_EPSILON = 1e-6;

export default class ContraptionBody {

    static GRAVITY = 0.04;

    static SUBSTEPS = 3;
    static CONTACT_ITERATIONS = 4;

    static POSITION_BETA = 0.8;
    static POSITION_SLOP = 0.001;
    static MAX_CORRECTION = 0.2;
    static FRICTION = 0.6;

    static LINEAR_DAMPING = 0.999;
    static ANGULAR_DAMPING = 0.995;

    static GROUND_LINEAR_DAMPING = 0.82;
    static GROUND_ANGULAR_DAMPING = 0.78;

    static RESTING_SPEED = 0.12;
    static SLEEP_SPIN_SPEED = 0.1;

    static MAX_LINEAR_SPEED = 1.5;
    static MAX_ANGULAR_SPEED = 0.5;

    static SUSPENSION_IMPACT_SPEED = 0.12;

    static SUSPENSION_REBOUND = 0.12;
    static SUSPENSION_MAX_REBOUND = 0.05;

    static SUSPENSION_COMPRESSION = 1.2;

    static SUSPENSION_GRIP = 1.6;

    static SUSPENSION_BRAKE_GRIP = 3.2;

    static SUSPENSION_DRIVE_GRIP = 6.0;

    static SUSPENSION_POSITION_BETA = 0.7;

    static cellMass(cell) {
        const mass = cell.mass;
        return Number.isFinite(mass) && mass > 0.0 ? mass : CELL_MASS;
    }

    constructor(cells) {
        this.cells = cells;

        let mass = 0.0;
        for (const cell of cells) {
            mass += ContraptionBody.cellMass(cell);
        }

        this.mass = Math.max(mass, CELL_MASS);
        this.invMass = 1.0 / this.mass;

        this.pos = new THREE.Vector3();
        this.quat = new THREE.Quaternion();
        this.vel = new THREE.Vector3();
        this.angVel = new THREE.Vector3();

        this.prevPos = this.pos.clone();
        this.prevQuat = this.quat.clone();

        this.touching = false;

        this.drive = new THREE.Vector3();

        const inertia = this.computeInertia();
        this.invInertiaLocal = inertia.invert();
        this.invInertiaWorld = new THREE.Matrix3();
        this.updateInertiaWorld();

        this.size = this.computeSize();
    }

    computeInertia() {
        let xx = 0.0;
        let yy = 0.0;
        let zz = 0.0;
        let xy = 0.0;
        let xz = 0.0;
        let yz = 0.0;

        for (const cell of this.cells) {
            const r = cell.offset;
            const mass = ContraptionBody.cellMass(cell);

            const own = mass / 6.0;

            let ownXX = own;
            let ownYY = own;
            let ownZZ = own;

            if (cell.wheel === true && cell.axle !== undefined && cell.axle !== null) {
                const aboutAxle = mass * WHEEL_RADIUS * WHEEL_RADIUS * 0.5;
                const aboutRadial = mass * (3.0 * WHEEL_RADIUS * WHEEL_RADIUS
                    + 4.0 * WHEEL_HALF_WIDTH * WHEEL_HALF_WIDTH) / 12.0;

                ownXX = cell.axle.x !== 0.0 ? aboutAxle : aboutRadial;
                ownYY = aboutRadial;
                ownZZ = cell.axle.z !== 0.0 ? aboutAxle : aboutRadial;
            }

            xx += ownXX + mass * (r.y * r.y + r.z * r.z);
            yy += ownYY + mass * (r.x * r.x + r.z * r.z);
            zz += ownZZ + mass * (r.x * r.x + r.y * r.y);

            xy -= mass * r.x * r.y;
            xz -= mass * r.x * r.z;
            yz -= mass * r.y * r.z;
        }

        return new THREE.Matrix3().set(
            xx, xy, xz,
            xy, yy, yz,
            xz, yz, zz
        );
    }

    computeSize() {
        let minX = Infinity;
        let minY = Infinity;
        let minZ = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let maxZ = -Infinity;

        for (const cell of this.cells) {
            minX = Math.min(minX, cell.offset.x - CELL_HALF);
            minY = Math.min(minY, cell.offset.y - CELL_HALF);
            minZ = Math.min(minZ, cell.offset.z - CELL_HALF);
            maxX = Math.max(maxX, cell.offset.x + CELL_HALF);
            maxY = Math.max(maxY, cell.offset.y + CELL_HALF);
            maxZ = Math.max(maxZ, cell.offset.z + CELL_HALF);
        }

        return new THREE.Vector3(maxX - minX, maxY - minY, maxZ - minZ);
    }

    updateInertiaWorld() {
        const rotation = new THREE.Matrix4().makeRotationFromQuaternion(this.quat).elements;
        const inertia = this.invInertiaLocal.elements;
        const out = this.invInertiaWorld.elements;

        for (let row = 0; row < 3; row++) {
            for (let column = 0; column < 3; column++) {
                let value = 0.0;

                for (let k = 0; k < 3; k++) {
                    for (let l = 0; l < 3; l++) {
                        value += rotation[k * 3 + row] * inertia[l * 3 + k] * rotation[l * 3 + column];
                    }
                }

                out[column * 3 + row] = value;
            }
        }
    }

    wake() {
        this.touching = false;
    }

    sleep() {
        this.vel.set(0.0, 0.0, 0.0);
        this.angVel.set(0.0, 0.0, 0.0);
    }

    velocityAt(offset) {
        return new THREE.Vector3().crossVectors(this.angVel, offset).add(this.vel);
    }

    applyImpulse(offset, impulse) {
        this.vel.addScaledVector(impulse, this.invMass);
        this.angVel.add(
            new THREE.Vector3().crossVectors(offset, impulse).applyMatrix3(this.invInertiaWorld)
        );
    }

    angularDenominator(offset, direction) {
        const angular = new THREE.Vector3()
            .crossVectors(offset, direction)
            .applyMatrix3(this.invInertiaWorld);

        return new THREE.Vector3().crossVectors(angular, offset).dot(direction);
    }

    limitVelocity() {
        const speed = this.vel.length();
        if (speed > ContraptionBody.MAX_LINEAR_SPEED) {
            this.vel.multiplyScalar(ContraptionBody.MAX_LINEAR_SPEED / speed);
        }

        const spin = this.angVel.length();
        if (spin > ContraptionBody.MAX_ANGULAR_SPEED) {
            this.angVel.multiplyScalar(ContraptionBody.MAX_ANGULAR_SPEED / spin);
        }
    }

    step(queryCollisionBoxes) {
        const substeps = ContraptionBody.SUBSTEPS;
        const step = 1.0 / substeps;

        const travel = Math.min(1.0, this.vel.length() + this.angVel.length());
        const reach = CELL_HALF + travel;
        const region = this.computeBounds().grow(reach, reach, reach);
        const boxes = queryCollisionBoxes(region);

        for (let substep = 0; substep < substeps; substep++) {
            this.integrateVelocities(step);
            this.integratePositions(step);
            this.solveContacts(boxes);
        }
    }

    integrateVelocities(step) {
        this.vel.y -= ContraptionBody.GRAVITY * step;
        this.vel.multiplyScalar(ContraptionBody.LINEAR_DAMPING);
        this.angVel.multiplyScalar(ContraptionBody.ANGULAR_DAMPING);
        this.limitVelocity();
    }

    integratePositions(step) {
        this.pos.addScaledVector(this.vel, step);

        if (this.angVel.lengthSq() > 1e-12) {
            const half = this.angVel.clone().multiplyScalar(0.5 * step);
            const spin = new THREE.Quaternion(half.x, half.y, half.z, 0.0).multiply(this.quat);

            this.quat.set(
                this.quat.x + spin.x,
                this.quat.y + spin.y,
                this.quat.z + spin.z,
                this.quat.w + spin.w
            ).normalize();
        }

        this.updateInertiaWorld();
    }

    getCellAxes() {
        const elements = new THREE.Matrix4().makeRotationFromQuaternion(this.quat).elements;

        return [
            new THREE.Vector3(elements[0], elements[1], elements[2]),
            new THREE.Vector3(elements[4], elements[5], elements[6]),
            new THREE.Vector3(elements[8], elements[9], elements[10])
        ];
    }

    getSeparatingAxes(axes) {
        const worldAxes = [
            new THREE.Vector3(1.0, 0.0, 0.0),
            new THREE.Vector3(0.0, 1.0, 0.0),
            new THREE.Vector3(0.0, 0.0, 1.0)
        ];

        const candidates = [...axes, ...worldAxes];

        for (const axisA of axes) {
            for (const axisB of worldAxes) {
                candidates.push(new THREE.Vector3().crossVectors(axisA, axisB));
            }
        }

        return candidates;
    }

    getContact(center, axes, candidates, box) {
        const boxX = (box.minX + box.maxX) * 0.5;
        const boxY = (box.minY + box.maxY) * 0.5;
        const boxZ = (box.minZ + box.maxZ) * 0.5;

        const halfX = (box.maxX - box.minX) * 0.5;
        const halfY = (box.maxY - box.minY) * 0.5;
        const halfZ = (box.maxZ - box.minZ) * 0.5;

        const closestX = Math.max(box.minX, Math.min(center.x, box.maxX));
        const closestY = Math.max(box.minY, Math.min(center.y, box.maxY));
        const closestZ = Math.max(box.minZ, Math.min(center.z, box.maxZ));

        const awayX = center.x - closestX;
        const awayY = center.y - closestY;
        const awayZ = center.z - closestZ;

        if (awayX * awayX + awayY * awayY + awayZ * awayZ > CELL_RADIUS * CELL_RADIUS) {
            return null;
        }

        const [ux, uy, uz] = axes;

        const deltaX = center.x - boxX;
        const deltaY = center.y - boxY;
        const deltaZ = center.z - boxZ;

        let bestOverlap = Infinity;
        let bestNormal = null;

        for (const axis of candidates) {
            const length = axis.length();
            if (length < AXIS_EPSILON) {
                continue;
            }

            const nx = axis.x / length;
            const ny = axis.y / length;
            const nz = axis.z / length;

            const cellRadius = CELL_HALF * (
                Math.abs(nx * ux.x + ny * ux.y + nz * ux.z) +
                Math.abs(nx * uy.x + ny * uy.y + nz * uy.z) +
                Math.abs(nx * uz.x + ny * uz.y + nz * uz.z)
            );

            const boxRadius = halfX * Math.abs(nx) + halfY * Math.abs(ny) + halfZ * Math.abs(nz);

            const distance = nx * deltaX + ny * deltaY + nz * deltaZ;
            const overlap = cellRadius + boxRadius - Math.abs(distance);

            if (overlap <= 0.0) {
                return null;
            }

            if (overlap < bestOverlap) {
                const sign = distance >= 0.0 ? 1.0 : -1.0;

                bestOverlap = overlap;
                bestNormal = new THREE.Vector3(nx * sign, ny * sign, nz * sign);
            }
        }

        if (bestNormal === null) {
            return null;
        }

        const point = center.clone();
        for (const axis of [ux, uy, uz]) {
            const dot = axis.dot(bestNormal);
            if (Math.abs(dot) > AXIS_EPSILON) {
                point.addScaledVector(axis, dot > 0.0 ? -CELL_HALF : CELL_HALF);
            }
        }

        return { normal: bestNormal, point: point, depth: bestOverlap };
    }

    getWheelContact(center, axle, box) {
        const boxX = (box.minX + box.maxX) * 0.5;
        const boxY = (box.minY + box.maxY) * 0.5;
        const boxZ = (box.minZ + box.maxZ) * 0.5;

        const halfX = (box.maxX - box.minX) * 0.5;
        const halfY = (box.maxY - box.minY) * 0.5;
        const halfZ = (box.maxZ - box.minZ) * 0.5;

        const closestX = Math.max(box.minX, Math.min(center.x, box.maxX));
        const closestY = Math.max(box.minY, Math.min(center.y, box.maxY));
        const closestZ = Math.max(box.minZ, Math.min(center.z, box.maxZ));

        const awayX = center.x - closestX;
        const awayY = center.y - closestY;
        const awayZ = center.z - closestZ;

        if (awayX * awayX + awayY * awayY + awayZ * awayZ > WHEEL_REACH * WHEEL_REACH) {
            return null;
        }

        const deltaX = center.x - boxX;
        const deltaY = center.y - boxY;
        const deltaZ = center.z - boxZ;

        const worldAxes = [
            new THREE.Vector3(1.0, 0.0, 0.0),
            new THREE.Vector3(0.0, 1.0, 0.0),
            new THREE.Vector3(0.0, 0.0, 1.0)
        ];

        const candidates = [worldAxes[0], worldAxes[1], worldAxes[2], axle];
        for (const worldAxis of worldAxes) {
            candidates.push(new THREE.Vector3().crossVectors(axle, worldAxis));
        }

        let bestOverlap = Infinity;
        let bestNormal = null;

        for (const axis of candidates) {
            const length = axis.length();
            if (length < AXIS_EPSILON) {
                continue;
            }

            const nx = axis.x / length;
            const ny = axis.y / length;
            const nz = axis.z / length;

            const axial = Math.abs(nx * axle.x + ny * axle.y + nz * axle.z);
            const wheelRadius = WHEEL_HALF_WIDTH * axial
                + WHEEL_RADIUS * Math.sqrt(Math.max(0.0, 1.0 - axial * axial));

            const boxRadius = halfX * Math.abs(nx) + halfY * Math.abs(ny) + halfZ * Math.abs(nz);

            const distance = nx * deltaX + ny * deltaY + nz * deltaZ;
            const overlap = wheelRadius + boxRadius - Math.abs(distance);

            if (overlap <= 0.0) {
                return null;
            }

            if (overlap < bestOverlap) {
                const sign = distance >= 0.0 ? 1.0 : -1.0;

                bestOverlap = overlap;
                bestNormal = new THREE.Vector3(nx * sign, ny * sign, nz * sign);
            }
        }

        if (bestNormal === null) {
            return null;
        }

        const direction = bestNormal.clone().negate();
        const axial = direction.dot(axle);

        const point = center.clone();
        if (Math.abs(axial) > AXIS_EPSILON) {
            point.addScaledVector(axle, axial > 0.0 ? WHEEL_HALF_WIDTH : -WHEEL_HALF_WIDTH);
        }

        const radial = direction.addScaledVector(axle, -axial);
        if (radial.lengthSq() > AXIS_EPSILON * AXIS_EPSILON) {
            point.addScaledVector(radial.normalize(), WHEEL_RADIUS);
        }

        return { normal: bestNormal, point: point, depth: bestOverlap };
    }

    solveContacts(boxes) {
        if (boxes.length === 0) {
            this.touching = false;
            return;
        }

        const axes = this.getCellAxes();
        const candidates = this.getSeparatingAxes(axes);
        const contacts = [];

        const bodyDown = new THREE.Vector3(0.0, -1.0, 0.0).applyQuaternion(this.quat);

        for (const cell of this.cells) {
            const suspension = cell.suspension === true;
            const center = cell.offset.clone().applyQuaternion(this.quat).add(this.pos);

            const wheel = cell.wheel === true && cell.axle !== undefined && cell.axle !== null;
            const axle = wheel ? cell.axle.clone().applyQuaternion(this.quat).normalize() : null;
            const wheelCenter = wheel && cell.wheelDrop > 0.0
                ? center.clone().addScaledVector(bodyDown, cell.wheelDrop)
                : center;

            for (const box of boxes) {
                const contact = wheel
                    ? this.getWheelContact(wheelCenter, axle, box)
                    : this.getContact(center, axes, candidates, box);
                if (contact !== null) {
                    contact.suspension = suspension;
                    contact.wheel = wheel;
                    contacts.push(contact);
                }
            }
        }

        if (contacts.length === 0) {
            this.touching = false;
            return;
        }

        this.touching = true;

        for (const contact of contacts) {
            const offset = contact.point.clone().sub(this.pos);
            if (this.velocityAt(offset).dot(contact.normal) > ContraptionBody.RESTING_SPEED) {
                contact.normal.negate();
            }
        }

        const merged = this.groupContacts(contacts);

        for (let iteration = 0; iteration < ContraptionBody.CONTACT_ITERATIONS; iteration++) {
            for (const contact of merged) {
                this.resolveContact(contact);
            }
        }

        this.correctPositions(merged);

        if (this.vel.length() < ContraptionBody.RESTING_SPEED
            && this.angVel.length() < ContraptionBody.SLEEP_SPIN_SPEED) {
            if (this.drive.lengthSq() === 0.0) {
                this.vel.multiplyScalar(ContraptionBody.GROUND_LINEAR_DAMPING);
            }
            this.angVel.multiplyScalar(ContraptionBody.GROUND_ANGULAR_DAMPING);
        }

        this.limitVelocity();
    }

    groupContacts(contacts) {
        const groups = new Map();

        for (const contact of contacts) {
            const normal = contact.normal;

            const suspension = contact.suspension === true;
            const key = `${normal.x.toFixed(2)},${normal.y.toFixed(2)},${normal.z.toFixed(2)},${suspension ? 's' : 'r'}`;

            let group = groups.get(key);
            if (group === undefined) {
                group = {
                    normal: normal.clone(),
                    pointSum: new THREE.Vector3(),
                    count: 0,
                    depth: 0.0,
                    suspension: suspension,
                    wheel: contact.wheel === true
                };
                groups.set(key, group);
            }

            group.wheel = group.wheel || contact.wheel === true;

            group.pointSum.add(contact.point);
            group.count++;
            if (contact.depth > group.depth) {
                group.depth = contact.depth;
            }
        }

        const merged = [];
        for (const group of groups.values()) {
            merged.push({
                normal: group.normal,
                point: group.pointSum.multiplyScalar(1.0 / group.count),
                depth: group.depth,
                suspension: group.suspension,
                wheel: group.wheel
            });
        }

        return merged;
    }

    resolveContact(contact) {
        const normal = contact.normal;
        const offset = contact.point.clone().sub(this.pos);

        const velocity = this.velocityAt(offset);
        const normalSpeed = velocity.dot(normal);

        if (normalSpeed >= 0.0) {
            return;
        }

        const normalMass = this.invMass + this.angularDenominator(offset, normal);
        if (normalMass <= 1e-6) {
            return;
        }

        const suspension = contact.suspension === true && normal.y > 0.5;

        let targetNormalSpeed = 0.0;
        if (suspension && -normalSpeed > ContraptionBody.SUSPENSION_IMPACT_SPEED) {
            targetNormalSpeed = Math.min(
                ContraptionBody.SUSPENSION_MAX_REBOUND,
                -normalSpeed * ContraptionBody.SUSPENSION_REBOUND
                    + contact.depth * ContraptionBody.SUSPENSION_COMPRESSION
            );
        }

        const impulse = (targetNormalSpeed - normalSpeed) / normalMass;
        this.applyImpulse(offset, normal.clone().multiplyScalar(impulse));

        const tread = contact.wheel === true && normal.y > 0.5;
        const driving = tread && this.drive.lengthSq() > 0.0;
        const gripPoint = tread
            ? new THREE.Vector3(offset.x, 0.0, offset.z)
            : offset;

        const rolling = this.velocityAt(gripPoint);
        const sliding = rolling.addScaledVector(normal, -rolling.dot(normal));
        if (driving) {
            sliding.sub(this.drive);
        }
        const speed = sliding.length();

        if (speed < 1e-6) {
            return;
        }

        const tangent = sliding.multiplyScalar(1.0 / speed);
        const tangentMass = this.invMass + this.angularDenominator(gripPoint, tangent);

        let grip = suspension ? ContraptionBody.SUSPENSION_GRIP : 1.0;
        if (driving) {
            grip *= ContraptionBody.SUSPENSION_DRIVE_GRIP;
        } else if (tread) {
            grip = Math.max(grip, ContraptionBody.SUSPENSION_BRAKE_GRIP);
        }

        const friction = Math.min(speed / tangentMass, grip * ContraptionBody.FRICTION * impulse);

        this.applyImpulse(gripPoint, tangent.multiplyScalar(-friction));
        this.limitVelocity();
    }

    correctPositions(contacts) {
        for (const contact of contacts) {
            const depth = Math.min(
                contact.depth - ContraptionBody.POSITION_SLOP,
                ContraptionBody.MAX_CORRECTION
            );

            if (depth <= 0.0) {
                continue;
            }

            const beta = contact.suspension === true && contact.normal.y > 0.5
                ? ContraptionBody.SUSPENSION_POSITION_BETA
                : ContraptionBody.POSITION_BETA;

            this.pos.addScaledVector(contact.normal, depth * beta);
        }
    }

    computeBounds() {
        const elements = new THREE.Matrix4().makeRotationFromQuaternion(this.quat).elements;

        const extentX = CELL_HALF * (Math.abs(elements[0]) + Math.abs(elements[4]) + Math.abs(elements[8]));
        const extentY = CELL_HALF * (Math.abs(elements[1]) + Math.abs(elements[5]) + Math.abs(elements[9]));
        const extentZ = CELL_HALF * (Math.abs(elements[2]) + Math.abs(elements[6]) + Math.abs(elements[10]));

        let minX = Infinity;
        let minY = Infinity;
        let minZ = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let maxZ = -Infinity;

        for (const cell of this.cells) {
            const center = cell.offset.clone().applyQuaternion(this.quat).add(this.pos);

            minX = Math.min(minX, center.x - extentX);
            minY = Math.min(minY, center.y - extentY);
            minZ = Math.min(minZ, center.z - extentZ);
            maxX = Math.max(maxX, center.x + extentX);
            maxY = Math.max(maxY, center.y + extentY);
            maxZ = Math.max(maxZ, center.z + extentZ);
        }

        return new BoundingBox(minX, minY, minZ, maxX, maxY, maxZ);
    }
}
