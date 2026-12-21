import * as THREE from "../../../../../../libraries/three.module.js";
import Rope from "../../util/Rope.js";

const UP = new THREE.Vector3(0, 1, 0);
const FALLBACK = new THREE.Vector3(1, 0, 0);

// Draws every stored rope as a brown square tube three block pixels across
// (3/16 of a block). WebGL cannot draw lines thicker than one device pixel, so
// each rope is built from real geometry. Geometry is only rebuilt when the
// world's rope list changes; per-frame work is just hiding ropes whose chunks
// are not currently visible.
export default class RopeRenderer {

    constructor(worldRenderer) {
        this.worldRenderer = worldRenderer;
        this.group = new THREE.Group();
        this.group.matrixAutoUpdate = false;

        this.material = new THREE.MeshBasicMaterial({
            color: 0x69452b,
            fog: true,
            side: THREE.DoubleSide
        });

        this.lines = [];
        this.version = -1;
        this.dimension = null;
    }

    clear() {
        for (const line of this.lines) {
            this.group.remove(line);
            if (line.geometry) {
                line.geometry.dispose();
            }
        }
        this.lines.length = 0;
        this.version = -1;
        this.dimension = null;
    }

    update(world) {
        if (!world || !world.ropes) {
            this.clear();
            return;
        }

        const dimension = world.dimension ?? 0;
        const version = world.ropeVersion || 0;
        if (version !== this.version || dimension !== this.dimension) {
            this.rebuild(world);
        }

        const visibleChunks = new Map();
        const isVisible = (chunkX, chunkZ) => {
            const key = chunkX + "," + chunkZ;
            let visible = visibleChunks.get(key);
            if (visible === undefined) {
                visible = this.worldRenderer.isChunkVisibleAt(chunkX * 16, chunkZ * 16);
                visibleChunks.set(key, visible);
            }
            return visible;
        };

        for (const line of this.lines) {
            const rope = line.userData.rope;
            if (rope.dimension !== dimension) {
                line.visible = false;
                continue;
            }

            let visible = false;
            for (const key of line.userData.chunkKeys) {
                const comma = key.indexOf(",");
                const chunkX = Number(key.slice(0, comma));
                const chunkZ = Number(key.slice(comma + 1));
                if (isVisible(chunkX, chunkZ)) {
                    visible = true;
                    break;
                }
            }
            line.visible = visible;
        }
    }

    // Builds a square tube of Rope.THICKNESS width that follows the sagging
    // polyline, so the rope keeps the same apparent thickness at any angle.
    buildGeometry(points) {
        const half = Rope.THICKNESS / 2;
        const tangent = new THREE.Vector3();
        const lastTangent = new THREE.Vector3(0, 1, 0);
        const side = new THREE.Vector3();
        const up = new THREE.Vector3();
        const rings = [];

        for (let i = 0; i < points.length; i++) {
            const previous = points[Math.max(0, i - 1)];
            const next = points[Math.min(points.length - 1, i + 1)];
            tangent.set(next.x - previous.x, next.y - previous.y, next.z - previous.z);

            if (tangent.lengthSq() > 1e-12) {
                tangent.normalize();
                lastTangent.copy(tangent);
            } else {
                tangent.copy(lastTangent);
            }

            const reference = Math.abs(tangent.y) > 0.99 ? FALLBACK : UP;
            side.crossVectors(tangent, reference).normalize();
            up.crossVectors(side, tangent).normalize();

            const point = points[i];
            const sx = side.x * half;
            const sy = side.y * half;
            const sz = side.z * half;
            const ux = up.x * half;
            const uy = up.y * half;
            const uz = up.z * half;

            rings.push([
                [point.x + sx + ux, point.y + sy + uy, point.z + sz + uz],
                [point.x - sx + ux, point.y - sy + uy, point.z - sz + uz],
                [point.x - sx - ux, point.y - sy - uy, point.z - sz - uz],
                [point.x + sx - ux, point.y + sy - uy, point.z + sz - uz]
            ]);
        }

        const positions = [];
        for (let i = 0; i < rings.length - 1; i++) {
            const a = rings[i];
            const b = rings[i + 1];
            for (let k = 0; k < 4; k++) {
                const k2 = (k + 1) % 4;
                positions.push(
                    a[k][0], a[k][1], a[k][2],
                    a[k2][0], a[k2][1], a[k2][2],
                    b[k2][0], b[k2][1], b[k2][2],

                    a[k][0], a[k][1], a[k][2],
                    b[k2][0], b[k2][1], b[k2][2],
                    b[k][0], b[k][1], b[k][2]
                );
            }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.computeBoundingSphere();
        return geometry;
    }

    rebuild(world) {
        this.clear();
        this.version = world.ropeVersion || 0;
        this.dimension = world.dimension ?? 0;

        for (const rope of world.ropes.values()) {
            const points = Rope.points(rope);
            if (points.length < 2) continue;

            const chunkKeys = new Set();
            const addChunk = (point) => {
                chunkKeys.add((Math.floor(point.x) >> 4) + "," + (Math.floor(point.z) >> 4));
            };

            for (let i = 0; i < points.length; i++) {
                addChunk(points[i]);
                if (i > 0) {
                    const start = points[i - 1];
                    const end = points[i];
                    addChunk({
                        x: (start.x + end.x) * 0.5,
                        y: (start.y + end.y) * 0.5,
                        z: (start.z + end.z) * 0.5
                    });
                }
            }

            const geometry = this.buildGeometry(points);

            const line = new THREE.Mesh(geometry, this.material);
            line.userData.rope = rope;
            line.userData.chunkKeys = Array.from(chunkKeys);
            line.frustumCulled = true;

            this.lines.push(line);
            this.group.add(line);
        }
    }
}
