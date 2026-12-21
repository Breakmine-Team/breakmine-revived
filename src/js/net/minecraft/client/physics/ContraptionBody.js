import * as THREE from "../../../../../../libraries/three.module.js";
import BoundingBox from "../../util/BoundingBox.js";

// The contraption is one rigid body made of unit cubes. Everything is measured
// in block units and ticks, so gravity matches the rest of the game.
const CELL_HALF = 0.5;

// Fallback mass of one cell, in kilograms. Cells carry the mass of the block
// they are made of; blocks default to 1 kg.
const CELL_MASS = 1.0;

// A cube is 0.5 * sqrt(3) away from its corners, so this sphere covers the cell
// for the broad phase test against a collision box.
const CELL_RADIUS = CELL_HALF * Math.sqrt(3.0);

// A tire collides as the wheel it is, not as the cell it sits in: a cylinder one
// block across (16 px) and half a block deep (8 px) with its axle through the
// cell centre. The mesh that draws a tire is a handful of flat faces and is not
// perfectly round, so colliding its cell's corners made a driving machine
// clatter along the ground; the cylinder rolls over it instead.
const WHEEL_RADIUS = 0.5;
const WHEEL_HALF_WIDTH = 0.25;

// A wheel fits inside this sphere, so it is the broad phase reach for one.
const WHEEL_REACH = Math.sqrt(WHEEL_RADIUS * WHEEL_RADIUS + WHEEL_HALF_WIDTH * WHEEL_HALF_WIDTH);

const AXIS_EPSILON = 1e-6;

// Impulse based rigid body: it owns the mass properties, integrates the pose and
// pushes the body out of the blocks it runs into. The owner supplies collision
// boxes, so the same body works for the world, off grid fields and anything else
// that can answer with axis aligned boxes.
export default class ContraptionBody {

    // Per tick gravity, same as items and ragdolls.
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

    // Contacts this slow are resting contacts: they stop bouncing and start
    // bleeding off the leftover creep instead.
    static RESTING_SPEED = 0.12;
    static SLEEP_SPIN_SPEED = 0.1;

    static MAX_LINEAR_SPEED = 1.5;
    static MAX_ANGULAR_SPEED = 0.5;

    // Tire cells are springs, not blocks of stone. Only an impact faster than
    // this is cushioned; a resting cell is solved like any other contact, so a
    // machine parked on its tires settles instead of shivering.
    static SUSPENSION_IMPACT_SPEED = 0.12;

    // A tire is rubber, not a trampoline: it gives back only a fraction of a
    // landing, so a driving machine stays planted on the ground instead of
    // hovering and porpoising along it.
    static SUSPENSION_REBOUND = 0.12;
    static SUSPENSION_MAX_REBOUND = 0.05;

    // Upward speed a tire gives back for every block the hull has sunk into the
    // ground: the compression of the spring.
    static SUSPENSION_COMPRESSION = 1.2;

    // Rubber grips the road better than a plain block face.
    static SUSPENSION_GRIP = 1.6;

    // A tread that is not being driven still bites, so letting go of the keys
    // brakes the machine with its wheels and stops it in a few ticks instead of
    // letting it skate on over the ground.
    static SUSPENSION_BRAKE_GRIP = 3.2;

    // A driven tread bites harder than a rolling one. The grip is what pulls the
    // machine along, so without this a driven wheel creeps up to speed as if it
    // were being dragged instead of driven.
    static SUSPENSION_DRIVE_GRIP = 6.0;

    // A compressed tire is allowed to stay a little inside the ground for a
    // tick or two and push its way back out, which is what makes a heavy
    // landing read as a cushion instead of as a dead stop.
    static SUSPENSION_POSITION_BETA = 0.7;

    // Mass of one cell, so a heavy block makes the whole contraption heavier.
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

        // An empty body would divide by zero; nothing simulated is ever empty.
        this.mass = Math.max(mass, CELL_MASS);
        this.invMass = 1.0 / this.mass;

        this.pos = new THREE.Vector3();
        this.quat = new THREE.Quaternion();
        this.vel = new THREE.Vector3();
        this.angVel = new THREE.Vector3();

        this.prevPos = this.pos.clone();
        this.prevQuat = this.quat.clone();

        this.touching = false;

        // Speed the driven tire treads roll at, in blocks per tick, as the
        // velocity their contact patches want to have. The helm sets it every
        // tick and the tire contacts grip towards it instead of towards a stop,
        // which is how a machine on wheels pulls away from a standstill. A body
        // with no driver leaves it at zero and the tires only roll.
        this.drive = new THREE.Vector3();

        const inertia = this.computeInertia();
        this.invInertiaLocal = inertia.invert();
        this.invInertiaWorld = new THREE.Matrix3();
        this.updateInertiaWorld();

        this.size = this.computeSize();
    }

    // Inertia tensor of the assembled cubes around the centre of mass. Each cell
    // contributes its own box inertia plus the parallel axis term for its offset.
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

            // (1/12) * m * (height^2 + depth^2) of a 1x1x1 cube.
            const own = mass / 6.0;

            // A wheel is a cylinder, so its mass sits nearer the axle: it turns
            // about that axle more freely than a cube of the same weight does.
            let ownXX = own;
            let ownYY = own;
            let ownZZ = own;

            if (cell.wheel === true && cell.axle !== undefined && cell.axle !== null) {
                const aboutAxle = mass * WHEEL_RADIUS * WHEEL_RADIUS * 0.5;
                const aboutRadial = mass * (3.0 * WHEEL_RADIUS * WHEEL_RADIUS
                    + 4.0 * WHEEL_HALF_WIDTH * WHEEL_HALF_WIDTH) / 12.0;

                // An axle always runs along a body axis, so the cylinder only
                // changes the diagonal of the tensor.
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

    // World inverse inertia: R * I^-1 * R^T.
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

    // Extra effective mass a force along direction sees when applied offset from
    // the centre of mass: direction . ((I^-1 (offset x direction)) x offset).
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

    // One tick of simulation. queryCollisionBoxes gets the region the body can
    // touch and answers with the axis aligned boxes inside it.
    step(queryCollisionBoxes) {
        const substeps = ContraptionBody.SUBSTEPS;
        const step = 1.0 / substeps;

        // Contacts are gathered once per tick instead of once per substep. The
        // body only moves a fraction of its tick travel per substep, so the
        // query is grown by that travel instead of walking the world again and
        // again; a fleet of machines used to scan the same blocks three times
        // each tick.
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

    // Rotated world axes of a cell, so the collision test can use them directly.
    getCellAxes() {
        const elements = new THREE.Matrix4().makeRotationFromQuaternion(this.quat).elements;

        return [
            new THREE.Vector3(elements[0], elements[1], elements[2]),
            new THREE.Vector3(elements[4], elements[5], elements[6]),
            new THREE.Vector3(elements[8], elements[9], elements[10])
        ];
    }

    // Every axis two boxes can separate along: the three cell axes, the three
    // world axes and the nine cross products. They only depend on the
    // orientation, so they are built once for all cells and boxes.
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

    // Separating axis test between one cell of the body and one collision box.
    // Returns the penetration axis (pointing out of the block) and the deepest
    // point of the cell along it.
    getContact(center, axes, candidates, box) {
        const boxX = (box.minX + box.maxX) * 0.5;
        const boxY = (box.minY + box.maxY) * 0.5;
        const boxZ = (box.minZ + box.maxZ) * 0.5;

        const halfX = (box.maxX - box.minX) * 0.5;
        const halfY = (box.maxY - box.minY) * 0.5;
        const halfZ = (box.maxZ - box.minZ) * 0.5;

        // Broad phase: the closest point of the box to the cell centre.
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

        // Deepest point of the cell along the contact normal, i.e. the corner or
        // face centre that actually touches the block.
        const point = center.clone();
        for (const axis of [ux, uy, uz]) {
            const dot = axis.dot(bestNormal);
            if (Math.abs(dot) > AXIS_EPSILON) {
                point.addScaledVector(axis, dot > 0.0 ? -CELL_HALF : CELL_HALF);
            }
        }

        return { normal: bestNormal, point: point, depth: bestOverlap };
    }

    // Separating axis test between one wheel and one collision box. A cylinder's
    // reach along an axis is the half width of its tread plus the radius of the
    // tyre seen edge on, which is what makes the wheel touch the ground on the
    // circle of its tread instead of on the corners of its cell.
    getWheelContact(center, axle, box) {
        const boxX = (box.minX + box.maxX) * 0.5;
        const boxY = (box.minY + box.maxY) * 0.5;
        const boxZ = (box.minZ + box.maxZ) * 0.5;

        const halfX = (box.maxX - box.minX) * 0.5;
        const halfY = (box.maxY - box.minY) * 0.5;
        const halfZ = (box.maxZ - box.minZ) * 0.5;

        // Broad phase: the closest point of the box to the wheel centre.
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

        // The faces of the block, the axle of the wheel, and the axle crossed
        // with those faces: the directions a cylinder and a box can separate
        // along. Axles are parallel to a world axis here, so the crossings of
        // the parallel pairs are zero and skipped below.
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

            // How much of the axle lies along this axis: the tread's half width
            // there, and the rest of the radius seen edge on.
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

        // Deepest point of the wheel along the contact normal: a point on the
        // tread, or the middle of a flat side when the axle points at the box.
        const direction = bestNormal.clone().negate();
        const axial = direction.dot(axle);

        // A contact along the axle is against a flat side of the wheel; any
        // other is on its tread, where the axle only decides which rim.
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

        // A tire's wheel hangs below the middle of its cell while its axle stays
        // in the middle, so the cylinder it rolls on is centred that much lower.
        const bodyDown = new THREE.Vector3(0.0, -1.0, 0.0).applyQuaternion(this.quat);

        for (const cell of this.cells) {
            const suspension = cell.suspension === true;
            const center = cell.offset.clone().applyQuaternion(this.quat).add(this.pos);

            // A tire is a wheel, so it is tested as a cylinder on its axle
            // rather than as another cube of the hull.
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
                    // Tread grip is solved differently from a block face's, so
                    // the solver has to know this contact is a wheel's.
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

        // Deep penetration can put the cell centre past the middle of a thin
        // block, which makes the box pick the face on the far side. Point the
        // normal against the motion instead, so a fast landing is pushed back
        // out the way it came and not through the floor.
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

        // Only a body that is nearly resting gets the ground drag, otherwise a
        // contraption sliding and toppling over a floor would stop dead. A
        // driven machine is moving on purpose, so the drag that settles a landed
        // body must not brake it back down to a crawl.
        if (this.vel.length() < ContraptionBody.RESTING_SPEED
            && this.angVel.length() < ContraptionBody.SLEEP_SPIN_SPEED) {
            if (this.drive.lengthSq() === 0.0) {
                this.vel.multiplyScalar(ContraptionBody.GROUND_LINEAR_DAMPING);
            }
            this.angVel.multiplyScalar(ContraptionBody.GROUND_ANGULAR_DAMPING);
        }

        this.limitVelocity();
    }

    // A flat face resting on the ground touches with many cells at once. Solving
    // every one of those contacts on its own makes the contacts fight each other
    // and the body rocks or creeps, so contacts that share a normal are merged
    // into one contact at their average point.
    groupContacts(contacts) {
        const groups = new Map();

        for (const contact of contacts) {
            const normal = contact.normal;

            // A tire must not be merged into a group of ordinary cells, or the
            // suspension response would be averaged away by the hull beside it.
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

        // Ordinary contacts are made of blocks, not rubber: any bounce there
        // shows up as jitter on a body that has just landed. A tire is the one
        // part that is rubber, so a real impact is cushioned: the contact gives
        // back part of the landing speed plus the push of the compressed
        // spring, and the cell sinks into the ground for a tick before the
        // correction below lifts it back out.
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

        // Friction: stop the cell sliding along the block it rests on. A tire
        // the helm is driving is the exception. Its tread rolls at the speed the
        // drive asks for, so the grip that holds an ordinary block still carries
        // the machine along the ground instead.
        //
        // A tread's push is taken at the height of the centre of mass, driven or
        // braking alike. A wheel's force really does act at the road, but every
        // wheel of a contraption is solved as one contact, so a pull from down
        // there left the hull with a pitch the tread had nothing to hold
        // against: a driven machine reared up, and one that was only braking - or
        // merely rolling to a stop - rolled right over its front wheels. At the
        // centre of mass the same grip only moves the machine along, and the
        // contacts still keep it level.
        const tread = contact.wheel === true && normal.y > 0.5;
        const driving = tread && this.drive.lengthSq() > 0.0;
        const gripPoint = tread
            ? new THREE.Vector3(offset.x, 0.0, offset.z)
            : offset;

        // Read again after the normal impulse, so the tread is solved against
        // the speed the landing left it with.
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
            // Rolling with no drive is braking: the tread still bites, so the
            // machine comes to rest on the ground instead of sliding over it.
            grip = Math.max(grip, ContraptionBody.SUSPENSION_BRAKE_GRIP);
        }

        const friction = Math.min(speed / tangentMass, grip * ContraptionBody.FRICTION * impulse);

        this.applyImpulse(gripPoint, tangent.multiplyScalar(-friction));
        this.limitVelocity();
    }

    // Push the body out of the blocks it is inside of. Tiny penetrations are
    // left alone and the correction is capped, so a deep corner does not shoot
    // the whole contraption back into the air.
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

    // Axis aligned bounds of the rotated cells, in world space.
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
