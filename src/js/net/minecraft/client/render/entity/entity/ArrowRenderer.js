import EntityRenderer from '../EntityRenderer.js';
import * as THREE from '../../../../../../../../libraries/three.module.js';

const ARROW_LENGTH = 0.55;
const ARROW_HEIGHT = 0.35;
// The arrow sprite sits in the top-left 16 x 10 pixels of the 32 x 32
// entity/arrow.png texture and points to the right.
const SPRITE_U = 0.5;
const SPRITE_V_MIN = 1 - 10 / 32;
const SPRITE_V_MAX = 1;

export default class ArrowRenderer extends EntityRenderer {
    constructor(worldRenderer) {
        super(null);

        this.worldRenderer = worldRenderer;

        this.texture = worldRenderer.minecraft.getThreeTexture('terrain/pack/minecraft/textures/entity/arrow.png');
        this.texture.magFilter = THREE.NearestFilter;
        this.texture.minFilter = THREE.NearestFilter;

        this.direction = new THREE.Vector3();
        this.view = new THREE.Vector3();
        this.side = new THREE.Vector3();
        this.up = new THREE.Vector3();
        this.matrix = new THREE.Matrix4();

        this.mesh = new THREE.Mesh(this.createGeometry(), new THREE.MeshBasicMaterial({
            map: this.texture,
            transparent: true,
            alphaTest: 0.1,
            side: THREE.DoubleSide,
            depthWrite: true
        }));
        this.mesh.frustumCulled = false;
        this.group.add(this.mesh);
    }

    createGeometry() {
        const halfLength = ARROW_LENGTH / 2;
        const halfHeight = ARROW_HEIGHT / 2;

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute([
            -halfLength, -halfHeight, 0,
             halfLength, -halfHeight, 0,
             halfLength,  halfHeight, 0,
            -halfLength,  halfHeight, 0
        ], 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute([
            0, SPRITE_V_MIN,
            SPRITE_U, SPRITE_V_MIN,
            SPRITE_U, SPRITE_V_MAX,
            0, SPRITE_V_MAX
        ], 2));
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        return geometry;
    }

    fillMeta(entity, meta) {
        super.fillMeta(entity, meta);
        meta.shadowSize = 0;
    }

    render(entity, partialTicks) {
        const x = entity.prevX + (entity.x - entity.prevX) * partialTicks;
        const y = entity.prevY + (entity.y - entity.prevY) * partialTicks;
        const z = entity.prevZ + (entity.z - entity.prevZ) * partialTicks;

        const yawDelta = ((entity.rotationYaw - entity.prevRotationYaw) % 360 + 540) % 360 - 180;
        const yaw = entity.prevRotationYaw + yawDelta * partialTicks;
        const pitch = entity.prevRotationPitch + (entity.rotationPitch - entity.prevRotationPitch) * partialTicks;
        const yawRadians = yaw * Math.PI / 180;
        const pitchRadians = pitch * Math.PI / 180;
        const horizontal = Math.cos(pitchRadians);

        const direction = this.direction.set(
            -Math.sin(yawRadians) * horizontal,
            -Math.sin(pitchRadians),
            Math.cos(yawRadians) * horizontal
        );
        if (direction.lengthSq() < 1e-6) {
            direction.set(0, 0, 1);
        }
        direction.normalize();

        const camera = this.worldRenderer.camera.position;
        const view = this.view.set(camera.x - x, camera.y - y, camera.z - z);
        if (view.lengthSq() < 1e-6) {
            view.set(0, 0, 1);
        }
        view.normalize();

        // The quad faces the camera as much as possible while its local +X
        // axis stays aligned with the arrow's flight direction.
        const side = this.side.copy(view).sub(direction.clone().multiplyScalar(view.dot(direction)));
        if (side.lengthSq() < 1e-6) {
            const fallback = Math.abs(direction.y) > 0.9 ? this.up.set(1, 0, 0) : this.up.set(0, 1, 0);
            side.copy(fallback).sub(direction.clone().multiplyScalar(fallback.dot(direction)));
        }
        side.normalize();

        const up = this.up.crossVectors(side, direction).normalize();
        this.matrix.makeBasis(direction, up, side);
        this.group.position.set(x, y, z);
        this.group.quaternion.setFromRotationMatrix(this.matrix);
        this.group.updateMatrix();

        const brightness = Number(entity.getEntityBrightness?.());
        const light = Number.isFinite(brightness) ? Math.max(0.15, Math.min(1, brightness)) : 1;
        this.mesh.material.color.setScalar(light);
    }
}
