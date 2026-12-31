import BoundingBox from "./BoundingBox.js";

export default class PosedCollisionBox extends BoundingBox {

    static TOP = [2, 3, 7, 6];
    static BOTTOM = [0, 1, 5, 4];

    static SNAP = 0.4;

    constructor(corners) {
        let minX = Infinity;
        let minY = Infinity;
        let minZ = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let maxZ = -Infinity;

        for (const corner of corners) {
            if (corner.x < minX) minX = corner.x;
            if (corner.y < minY) minY = corner.y;
            if (corner.z < minZ) minZ = corner.z;
            if (corner.x > maxX) maxX = corner.x;
            if (corner.y > maxY) maxY = corner.y;
            if (corner.z > maxZ) maxZ = corner.z;
        }

        super(minX, minY, minZ, maxX, maxY, maxZ);

        this.corners = corners;
    }

    offsetBox(x, y, z) {
        return new PosedCollisionBox(this.corners.map((corner) => ({
            x: corner.x + x,
            y: corner.y + y,
            z: corner.z + z
        })));
    }

    faceHeightOver(mover, top) {
        let polygon = (top ? PosedCollisionBox.TOP : PosedCollisionBox.BOTTOM)
            .map((index) => this.corners[index]);

        polygon = PosedCollisionBox.clip(polygon, "x", mover.minX, true);
        if (polygon.length === 0) return null;

        polygon = PosedCollisionBox.clip(polygon, "x", mover.maxX, false);
        if (polygon.length === 0) return null;

        polygon = PosedCollisionBox.clip(polygon, "z", mover.minZ, true);
        if (polygon.length === 0) return null;

        polygon = PosedCollisionBox.clip(polygon, "z", mover.maxZ, false);
        if (polygon.length === 0) return null;

        let height = top ? -Infinity : Infinity;

        for (const point of polygon) {
            height = top ? Math.max(height, point.y) : Math.min(height, point.y);
        }

        return height;
    }

    static clip(polygon, axis, limit, keepAbove) {
        const points = [];

        for (let i = 0; i < polygon.length; i++) {
            const current = polygon[i];
            const previous = polygon[(i + polygon.length - 1) % polygon.length];

            const currentIn = keepAbove ? current[axis] >= limit : current[axis] <= limit;
            const previousIn = keepAbove ? previous[axis] >= limit : previous[axis] <= limit;

            if (currentIn === previousIn) {
                if (currentIn) {
                    points.push(current);
                }
                continue;
            }

            const delta = current[axis] - previous[axis];
            const t = Math.abs(delta) < 1e-12 ? 0.0 : (limit - previous[axis]) / delta;

            points.push({
                x: previous.x + (current.x - previous.x) * t,
                y: previous.y + (current.y - previous.y) * t,
                z: previous.z + (current.z - previous.z) * t
            });

            if (currentIn) {
                points.push(current);
            }
        }

        return points;
    }

    clipYCollide(mover, y) {
        if (mover.maxX <= this.minX || mover.minX >= this.maxX) {
            return y;
        }

        if (mover.maxZ <= this.minZ || mover.minZ >= this.maxZ) {
            return y;
        }

        if (y > 0.0) {
            const face = this.faceHeightOver(mover, false);
            const bottom = face === null ? this.minY : face;

            if (mover.maxY > bottom) {
                if (mover.minY < bottom && mover.maxY - bottom <= PosedCollisionBox.SNAP) {
                    return 0.0;
                }

                return y;
            }

            return Math.min(y, bottom - mover.maxY - this.epsilon);
        }

        if (y < 0.0) {
            const face = this.faceHeightOver(mover, true);
            const top = face === null ? this.maxY : face;

            if (mover.minY < top) {
                if (top - mover.minY <= PosedCollisionBox.SNAP) {
                    return Math.max(y, top - mover.minY + this.epsilon);
                }

                return y;
            }

            return Math.max(y, top - mover.minY + this.epsilon);
        }

        return y;
    }
}
