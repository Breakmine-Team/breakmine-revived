// A rope joins two block faces. The connection is stored as the two block
// positions and the face each end is tied to, so every client can rebuild the
// same hanging line without sending geometry over the network.
export default class Rope {

    // Three block pixels across, the way items and blocks are measured.
    static THICKNESS = 3 / 16;

    static MAX_LENGTH = 64;
    static MAX_ROPES = 4096;
    static MAX_WORLD_COORD = 30000000;
    static MAX_WORLD_Y = 255;
    static MAX_DIMENSION = 255;

    // Face numbers match Minecraft.getFaceValue: 0 bottom, 1 top, 2 north,
    // 3 south, 4 west, 5 east.
    static FACE_OFFSETS = [
        { x: 0, y: -0.5, z: 0 },
        { x: 0, y: 0.5, z: 0 },
        { x: 0, y: 0, z: -0.5 },
        { x: 0, y: 0, z: 0.5 },
        { x: -0.5, y: 0, z: 0 },
        { x: 0.5, y: 0, z: 0 }
    ];

    static toInteger(value) {
        const number = Math.trunc(Number(value));
        return Number.isFinite(number) ? number : null;
    }

    static toDimension(value) {
        if (value === undefined || value === null) return 0;
        const number = Rope.toInteger(value);
        return number !== null && number >= 0 && number <= Rope.MAX_DIMENSION ? number : null;
    }

    static toXZ(value) {
        const number = Rope.toInteger(value);
        return number !== null && Math.abs(number) <= Rope.MAX_WORLD_COORD ? number : null;
    }

    static toY(value) {
        const number = Rope.toInteger(value);
        return number !== null && number >= 0 && number <= Rope.MAX_WORLD_Y ? number : null;
    }

    static toFace(value) {
        const number = Rope.toInteger(value);
        return number !== null && number >= 0 && number < Rope.FACE_OFFSETS.length ? number : null;
    }

    static attachment(rope, end) {
        const x = end === 1 ? rope.x1 : rope.x2;
        const y = end === 1 ? rope.y1 : rope.y2;
        const z = end === 1 ? rope.z1 : rope.z2;
        const face = end === 1 ? rope.face1 : rope.face2;
        const offset = Rope.FACE_OFFSETS[face] || Rope.FACE_OFFSETS[0];

        return {
            x: x + 0.5 + offset.x,
            y: y + 0.5 + offset.y,
            z: z + 0.5 + offset.z
        };
    }

    static length(rope) {
        const start = Rope.attachment(rope, 1);
        const end = Rope.attachment(rope, 2);
        return Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
    }

    static idFor(rope) {
        const a = `${rope.x1},${rope.y1},${rope.z1},${rope.face1}`;
        const b = `${rope.x2},${rope.y2},${rope.z2},${rope.face2}`;
        const [first, second] = a < b ? [a, b] : [b, a];
        return `${rope.dimension}|${first}|${second}`;
    }

    static normalize(entry) {
        if (!entry || typeof entry !== 'object') return null;

        const dimension = Rope.toDimension(entry.dimension);
        const x1 = Rope.toXZ(entry.x1);
        const y1 = Rope.toY(entry.y1);
        const z1 = Rope.toXZ(entry.z1);
        const face1 = Rope.toFace(entry.face1);
        const x2 = Rope.toXZ(entry.x2);
        const y2 = Rope.toY(entry.y2);
        const z2 = Rope.toXZ(entry.z2);
        const face2 = Rope.toFace(entry.face2);

        if (dimension === null || x1 === null || y1 === null || z1 === null || face1 === null
            || x2 === null || y2 === null || z2 === null || face2 === null) {
            return null;
        }

        // A rope must span two blocks, not loop back to another face of one.
        if (x1 === x2 && y1 === y2 && z1 === z2) {
            return null;
        }

        const rope = { id: '', dimension, x1, y1, z1, face1, x2, y2, z2, face2 };
        const length = Rope.length(rope);
        if (!Number.isFinite(length) || length < 0.05 || length > Rope.MAX_LENGTH) {
            return null;
        }

        rope.id = Rope.idFor(rope);
        return rope;
    }

    // The points a line renderer should draw. The straight line between the
    // anchors is lowered by a parabola, so a rope between different heights
    // still slopes while it sags below the chord.
    static points(rope, steps = null) {
        const start = Rope.attachment(rope, 1);
        const end = Rope.attachment(rope, 2);
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const dz = end.z - start.z;
        const length = Math.hypot(dx, dy, dz);
        const horizontal = Math.hypot(dx, dz);

        const count = steps === null
            ? Math.max(8, Math.min(32, Math.ceil(length * 3)))
            : Math.max(2, Math.trunc(steps));
        const sag = Math.min(1.6, 0.06 + horizontal * 0.07);
        const points = [];

        for (let i = 0; i <= count; i++) {
            const t = i / count;
            points.push({
                x: start.x + dx * t,
                y: start.y + dy * t - sag * 4 * t * (1 - t),
                z: start.z + dz * t
            });
        }

        return points;
    }
}
