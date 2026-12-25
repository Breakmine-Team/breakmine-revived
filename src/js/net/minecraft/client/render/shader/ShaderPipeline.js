import * as THREE from "../../../../../../../libraries/three.module.js";
import { waterUniforms } from "../Tessellator.js";
import { createProgramMaterial } from "./ShaderMaterialFactory.js";

// Draws the world the way a shaderpack expects: terrain and water run the
// pack's gbuffers programs into three render targets (colortex0, colortex6,
// colortex7) plus a depth texture, a shadow map is rendered from the sun, and
// the pack's final program presents the frame.

const SHADOW_SIZE = 1024;
const SHADOW_EXTENT = 64;
const SHADOW_DISTANCE = 200;

export default class ShaderPipeline {

    constructor(worldRenderer) {
        this.worldRenderer = worldRenderer;
        this.pack = null;
        this.error = null;

        this.terrainMaterial = null;
        this.translucentTerrainMaterial = null;
        this.waterMaterial = null;
        this.shadowMaterial = null;
        this.finalMaterial = null;
        this.materials = [];

        this.target = null;
        this.shadowTarget = null;
        this.shadowCamera = new THREE.OrthographicCamera(-SHADOW_EXTENT, SHADOW_EXTENT, SHADOW_EXTENT, -SHADOW_EXTENT, 0.5, 400);
        this.shadowCamera.up.set(0, 1, 0);
        this.depthMaterial = new THREE.MeshDepthMaterial({ side: THREE.FrontSide });

        this.finalScene = new THREE.Scene();
        this.finalCamera = new THREE.Camera();
        // OptiFine and Iris give a full-screen program a quad that spans 0..1.
        // The pack either multiplies it by 2 and subtracts 1, or multiplies it
        // with the projection matrix, so that matrix must map 0..1 to -1..1.
        this.finalCamera.projectionMatrix.set(
            2, 0, 0, -1,
            0, 2, 0, -1,
            0, 0, 1, 0,
            0, 0, 0, 1
        );
        this.finalCamera.projectionMatrixInverse.copy(this.finalCamera.projectionMatrix).invert();
        this.finalMesh = null;

        // The pack's final program renders here, and a small copy pass writes
        // it to the canvas with an opaque alpha. Packs that declare a vec3
        // output otherwise leave the canvas transparent, which shows the page
        // behind the game instead of the world.
        this.screenTarget = null;
        this.presentScene = new THREE.Scene();
        this.presentCamera = new THREE.Camera();
        this.presentMesh = null;

        this.size = new THREE.Vector2();
        this.startTime = performance.now();

        this.blackTexture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
        this.blackTexture.needsUpdate = true;
        this.noiseTexture = this._createNoiseTexture();

        this.lightmap = this._createLightmap();
        this.shadowModelView = new THREE.Matrix4();
        this.shadowModelViewRotation = new THREE.Matrix4();
        this.eyeTranslation = new THREE.Matrix4();
        this.inverseProjection = new THREE.Matrix4();
        this.modelView = new THREE.Matrix4();
        this.modelViewInverse = new THREE.Matrix4();
        this.cameraPosition = new THREE.Vector3();
        this.sunView = new THREE.Vector3();
        this.moonView = new THREE.Vector3();
        this.upView = new THREE.Vector3();
        this.rotation = new THREE.Matrix3();
        this.fogColor = new THREE.Vector3();
        this.skyColor = new THREE.Vector3();

        // Some packs (RRe36's, for example) read these world space directions
        // and the four daytime weights instead of the OptiFine sun position.
        this.sunDirection = new THREE.Vector3(0, 1, 0);
        this.moonDirection = new THREE.Vector3(0, -1, 0);
        this.upDirection = new THREE.Vector3(0, 1, 0);
        this.lightDirection = new THREE.Vector3(0, 1, 0);
        this.sunDirectionView = new THREE.Vector3(0, 1, 0);
        this.moonDirectionView = new THREE.Vector3(0, -1, 0);
        this.upDirectionView = new THREE.Vector3(0, 1, 0);
        this.daytime = new THREE.Vector4(0, 1, 0, 0);

        // The shadow map is kept on its own texel grid, so a moving camera does
        // not make the shadow texels crawl over the world.
        this.shadowCenter = new THREE.Vector3();
        this._shadowForward = new THREE.Vector3();
        this._shadowRight = new THREE.Vector3();
        this._shadowUp = new THREE.Vector3();
        this._shadowRealUp = new THREE.Vector3();
    }

    build(pack, minecraft) {
        this.pack = pack;
        const dimension = minecraft?.world?.dimension ?? 0;

        // A deferred pack divides its gbuffer color by a constant and divides it
        // back in the composite chain. That chain is not run here, so the color
        // is brought back inside the gbuffer programs instead.
        this.sceneCompression = this._detectSceneCompression(pack, dimension);

        const terrain = createProgramMaterial(pack, 'gbuffers_terrain', dimension, {
            multipleTargets: true,
            alphaTest: true,
            decompress: this.sceneCompression,
            blackTexture: this.blackTexture
        });

        if (!terrain.ok) {
            this.error = terrain.error;
            return { ok: false, error: terrain.error };
        }

        this.terrainMaterial = terrain.material;
        this.materials.push(terrain.material);

        const translucent = createProgramMaterial(pack, 'gbuffers_terrain', dimension, {
            multipleTargets: true,
            transparent: true,
            depthWrite: false,
            decompress: this.sceneCompression,
            blackTexture: this.blackTexture
        });
        if (translucent.ok) {
            this.translucentTerrainMaterial = translucent.material;
            this.materials.push(translucent.material);
        }

        const water = createProgramMaterial(pack, 'gbuffers_water', dimension, {
            multipleTargets: true,
            transparent: true,
            depthWrite: false,
            decompress: this.sceneCompression,
            blackTexture: this.blackTexture
        });
        if (water.ok) {
            this.waterMaterial = water.material;
            this.materials.push(water.material);
        }

        // The pack's shadow program warps the shadow map with the same
        // distortion its lookup uses. A plain depth material would not match.
        const shadow = createProgramMaterial(pack, 'shadow', dimension, {
            tileWrap: false,
            depthWrite: true,
            blackTexture: this.blackTexture
        });
        if (shadow.ok) {
            this.shadowMaterial = shadow.material;
            // Nudge the stored depth away from the surface so the lookup does
            // not compare a fragment with itself and flicker dark.
            this.shadowMaterial.polygonOffset = true;
            this.shadowMaterial.polygonOffsetFactor = 2;
            this.shadowMaterial.polygonOffsetUnits = 4;
            this.materials.push(shadow.material);
        }

        const final = createProgramMaterial(pack, 'final', dimension, {
            tileWrap: false,
            eyeRelative: false,
            blackTexture: this.blackTexture
        });
        if (!final.ok) {
            this.error = final.error;
            this.dispose();
            return { ok: false, error: final.error };
        }

        this.finalMaterial = final.material;
        this.materials.push(final.material);

        const finalGeometry = this._createScreenGeometry();
        this.finalMesh = new THREE.Mesh(finalGeometry, this.finalMaterial);
        this.finalMesh.frustumCulled = false;
        this.finalScene.add(this.finalMesh);

        this.screenTarget = new THREE.WebGLRenderTarget(1, 1, {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            type: THREE.UnsignedByteType
        });

        this.presentMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._createPresentMaterial());
        this.presentMesh.frustumCulled = false;
        this.presentScene.add(this.presentMesh);

        // One color target for the whole frame. A multiple render target
        // needs every draw to write all of its buffers; the normal renderer
        // (sky, entities, hand, particles) writes one, so it would fail.
        this.target = new THREE.WebGLRenderTarget(1, 1, {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            type: THREE.UnsignedByteType
        });
        this.target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
        this.target.depthTexture.format = THREE.DepthFormat;

        this.shadowTarget = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, {
            minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter,
            format: THREE.RGBAFormat,
            type: THREE.UnsignedByteType
        });
        this.shadowTarget.depthTexture = new THREE.DepthTexture(SHADOW_SIZE, SHADOW_SIZE, THREE.UnsignedIntType);
        this.shadowTarget.depthTexture.format = THREE.DepthFormat;

        this.error = null;
        return { ok: true };
    }

    // A deferred pack divides the gbuffer color by a constant and divides it
    // back in its composite passes. Those passes are not run here, so the
    // constant is read and undone at the end, together with the display gamma
    // those passes would also apply.
    _detectSceneCompression(pack, dimension) {
        let factor = 0;

        for (const content of pack.files.values()) {
            if (typeof content !== 'string') {
                continue;
            }
            const match = /const\s+float\s+compressionCoeff\s*=\s*([0-9.]+)\s*;/.exec(content);
            if (match) {
                factor = Number(match[1]);
            }
        }

        if (!(factor > 1)) {
            return 0;
        }

        const finalProgram = pack.getRawProgram('final', dimension);
        if (finalProgram && /decompressSceneColor/.test(finalProgram.fragment)) {
            return 0;
        }

        const hasPostChain = pack.listPrograms().some(name => name === 'deferred' || /^composite/i.test(name));
        return hasPostChain ? factor : 0;
    }

    // The quad a pack's full-screen program draws over. Positions and uv run
    // from 0 to 1, which is the range OptiFine and Iris use for final and
    // composite passes, not the -1..1 of a clip-space quad.
    _createScreenGeometry() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
            0, 0, 0,
            1, 0, 0,
            1, 1, 0,
            0, 1, 0
        ]), 3));
        geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
            0, 0,
            1, 0,
            1, 1,
            0, 1
        ]), 2));
        const normals = new Float32Array([
            0, 0, 1,
            0, 0, 1,
            0, 0, 1,
            0, 0, 1
        ]);
        geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        geometry.setAttribute('aNormal', new THREE.BufferAttribute(normals, 3));
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        return geometry;
    }

    _createPresentMaterial() {
        return new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            depthTest: false,
            depthWrite: false,
            uniforms: {
                mcScreen: { value: this.screenTarget ? this.screenTarget.texture : this.blackTexture }
            },
            vertexShader: [
                'precision highp float;',
                'in vec3 position;',
                'in vec2 uv;',
                'out vec2 vUv;',
                'void main() {',
                '   vUv = uv;',
                '   gl_Position = vec4(position.xy, 0.0, 1.0);',
                '}'
            ].join('\n'),
            fragmentShader: [
                'precision highp float;',
                'in vec2 vUv;',
                'uniform sampler2D mcScreen;',
                'out vec4 mcColor;',
                'void main() {',
                '   mcColor = vec4(texture(mcScreen, vUv).rgb, 1.0);',
                '}'
            ].join('\n')
        });
    }

    // Wind and grain effects sample a small noise texture. The pack's own
    // texture lives inside the ZIP and is not part of the text file set, so a
    // stand-in with the same size is used.
    _createNoiseTexture() {
        const size = 64;
        const data = new Uint8Array(size * size * 4);

        for (let i = 0; i < size * size; i++) {
            data[i * 4] = (i * 37 + 11) % 256;
            data[i * 4 + 1] = (i * 91 + 53) % 256;
            data[i * 4 + 2] = (i * 13 + 97) % 256;
            data[i * 4 + 3] = 255;
        }

        const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.needsUpdate = true;
        return texture;
    }

    _createLightmap() {
        const size = 16;
        const data = new Uint8Array(size * size * 4);

        for (let y = 0; y < size; y++) {
            const sky = y / (size - 1);
            const red = 0.10 + 0.90 * sky;
            const green = 0.12 + 0.88 * sky;
            const blue = 0.20 + 0.80 * sky;

            for (let x = 0; x < size; x++) {
                const index = (y * size + x) * 4;
                data[index] = Math.round(red * 255);
                data[index + 1] = Math.round(green * 255);
                data[index + 2] = Math.round(blue * 255);
                data[index + 3] = 255;
            }
        }

        const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
        texture.minFilter = THREE.NearestFilter;
        texture.magFilter = THREE.NearestFilter;
        texture.needsUpdate = true;
        return texture;
    }

    getChunkMaterial(tessellator) {
        if (tessellator.hasWater && this.waterMaterial) {
            return this.waterMaterial;
        }
        if (tessellator.isTranslucentPass && this.translucentTerrainMaterial) {
            return this.translucentTerrainMaterial;
        }
        return this.terrainMaterial;
    }

    _resize(renderer) {
        const size = renderer.getDrawingBufferSize(this.size);
        const width = Math.max(1, Math.floor(size.x));
        const height = Math.max(1, Math.floor(size.y));

        if (this.target.width === width && this.target.height === height) {
            return;
        }

        this.target.setSize(width, height);
        if (this.target.depthTexture) {
            this.target.depthTexture.image.width = width;
            this.target.depthTexture.image.height = height;
            this.target.depthTexture.needsUpdate = true;
        }
        this.screenTarget?.setSize(width, height);
    }

    _setAll(name, value) {
        for (const material of this.materials) {
            const uniform = material.uniforms?.[name];
            if (uniform) {
                uniform.value = value;
            }
        }
    }

    _updateUniforms(partialTicks) {
        const worldRenderer = this.worldRenderer;
        const minecraft = worldRenderer.minecraft;
        const camera = worldRenderer.camera;
        const world = minecraft?.world;
        const player = minecraft?.player;

        camera.updateMatrixWorld(true);

        // The pack treats gbufferModelView as a rotation only: it turns view
        // space into feet space (world minus the eye), and turns the sun
        // position into a height above the player.
        this.modelView.copy(camera.matrixWorldInverse);
        this.modelView.setPosition(0, 0, 0);
        this.modelViewInverse.copy(this.modelView).invert();
        this._setAll('gbufferModelView', this.modelView);
        this._setAll('gbufferModelViewInverse', this.modelViewInverse);
        // The vertex shaders get eye relative positions, so their view matrix
        // only rotates. The main camera's is used for the world pass.
        this._setAll('mc_modelView', this.modelView);
        this._setAll('gbufferProjection', camera.projectionMatrix);
        this._setAll('gbufferProjectionInverse', this.inverseProjection.copy(camera.projectionMatrix).invert());

        // The camera draws this frame at the interpolated position, so the
        // shaders must use that position too. The player's tick position is up
        // to one tick behind, and a shadow that used it slid backwards while
        // the player walked.
        this._computeShadowCenter();
        this.cameraPosition.copy(this.shadowCenter);
        this._setAll('cameraPosition', this.cameraPosition);
        this._setAll('previousCameraPosition', this.cameraPosition);

        this._setAll('near', camera.near);
        this._setAll('far', camera.far);
        this._setAll('viewWidth', this.target.width);
        this._setAll('viewHeight', this.target.height);
        this._setAll('aspectRatio', this.target.width / Math.max(1, this.target.height));

        const seconds = (performance.now() - this.startTime) / 1000;
        this._setAll('frameTimeCounter', seconds);
        this._setAll('frameTime', 1 / 60);
        this._setAll('frameCounter', Math.floor(seconds * 60));

        const worldTime = Number(world?.time ?? 6000) % 24000;
        this._setAll('worldTime', worldTime);
        this._setAll('sunAngle', (worldTime / 24000) * Math.PI * 2);

        const sunDirection = waterUniforms.uWaterSunDir.value;
        this.rotation.setFromMatrix4(camera.matrixWorldInverse);
        // The pack reads the sun's height from this position, so it is a point
        // 100 blocks away rather than a unit direction.
        this.sunView.copy(sunDirection).applyMatrix3(this.rotation).normalize().multiplyScalar(100);
        this.moonView.copy(this.sunView).multiplyScalar(-1);
        this.upView.set(0, 1, 0).applyMatrix3(this.rotation).normalize();

        this._setAll('sunPosition', this.sunView);
        this._setAll('moonPosition', this.moonView);
        this._setAll('shadowLightPosition', this.sunView);
        this._setAll('upPosition', this.upView);

        // Packs that read world space light directions and the daytime weights
        // get them from the same sun direction the shadow map uses.
        this.sunDirection.copy(sunDirection).normalize();
        this.moonDirection.copy(this.sunDirection).multiplyScalar(-1);
        this.upDirection.set(0, 1, 0);

        const height = this.sunDirection.y;
        const noon = Math.max(0, Math.min(1, height / 0.35));
        const night = Math.max(0, Math.min(1, (0.02 - height) / 0.24));
        const twilight = Math.max(0, Math.min(1, 1 - Math.abs(height) / 0.35));
        const dawn = this.sunDirection.x >= 0 ? twilight : 0;
        const dusk = this.sunDirection.x >= 0 ? 0 : twilight;
        this.daytime.set(dawn, noon, dusk, night);

        this.lightDirection.copy(night > 0.5 ? this.moonDirection : this.sunDirection);
        this.sunDirectionView.copy(this.sunDirection).applyMatrix3(this.rotation).normalize();
        this.moonDirectionView.copy(this.moonDirection).applyMatrix3(this.rotation).normalize();
        this.upDirectionView.copy(this.upDirection).applyMatrix3(this.rotation).normalize();

        this._setAll('sunDir', this.sunDirection);
        this._setAll('moonDir', this.moonDirection);
        this._setAll('upDir', this.upDirection);
        this._setAll('lightDir', this.lightDirection);
        this._setAll('sunDirView', this.sunDirectionView);
        this._setAll('moonDirView', this.moonDirectionView);
        this._setAll('upDirView', this.upDirectionView);
        this._setAll('daytime', this.daytime);

        this._setAll('isEyeInWater', player?.isHeadInWater?.() ? 1 : 0);
        this._setAll('rainStrength', Number(world?.rainStrength) || 0);
        this._setAll('wetness', Number(world?.rainStrength) || 0);
        this._setAll('nightVision', 0);
        this._setAll('blindness', 0);
        this._setAll('screenBrightness', 1);
        this._setAll('hideGUI', 0);
        this._setAll('entityId', -1);
        this._setAll('entityColor', new THREE.Vector4(1, 1, 1, 0));
        this._setAll('atlasSize', new THREE.Vector2(256, 256));
        this._setAll('heldItemId', -1);
        this._setAll('heldItemId2', -1);
        this._setAll('heldBlockLightValue', 0);
        this._setAll('heldBlockLightValue2', 0);

        const eyeBlock = player ? this._lightAt(player.x, player.y + player.getEyeHeight(), player.z, 1) : 0;
        const eyeSky = player ? this._lightAt(player.x, player.y + player.getEyeHeight(), player.z, 0) : 15;
        this._setAll('eyeBrightness', [eyeBlock * 16, eyeSky * 16]);
        this._setAll('eyeBrightnessSmooth', [eyeBlock * 16, eyeSky * 16]);

        const viewDistance = Number(minecraft?.settings?.viewDistance) || 8;
        const fogEnd = viewDistance * 16;
        this._setAll('fogStart', fogEnd * 0.75);
        this._setAll('fogEnd', fogEnd);

        if (world && typeof world.getFogColor === 'function') {
            const fog = world.getFogColor(partialTicks);
            this.fogColor.set(fog.x, fog.y, fog.z);
            this._setAll('fogColor', this.fogColor);
        }
        if (world && typeof world.getSkyColor === 'function') {
            const sky = world.getSkyColor(player?.x ?? 0, player?.z ?? 0, partialTicks);
            this.skyColor.set(sky.x, sky.y, sky.z);
            this._setAll('skyColor', this.skyColor);
        }

        this._setAll('lightmap', this.lightmap);
        const atlas = worldRenderer.textureAtlas?.getTexture?.() || this.blackTexture;
        this._setAll('gtexture', atlas);
        // Iris calls the block atlas gcolor; OptiFine packs call it gtexture.
        this._setAll('gcolor', atlas);
        this._setAll('noisetex', this.noiseTexture);
        this._setAll('shadowtex1', this.shadowMaterial ? this.shadowTarget?.depthTexture : this.blackTexture);
        this._setAll('shadowModelView', this.shadowModelView);
        this._setAll('shadowProjection', this.shadowCamera.projectionMatrix);

        if (this.target) {
            this._setAll('colortex0', this.target.texture);
            // The normal buffers are not filled in a single target, so the
            // pack sees no reflections instead of garbage.
            this._setAll('colortex6', this.blackTexture);
            this._setAll('colortex7', this.blackTexture);
            this._setAll('depthtex0', this.target.depthTexture);
        }
    }

    _lightAt(x, y, z, type) {
        const world = this.worldRenderer.minecraft?.world;
        if (!world || typeof world.getSavedLightValue !== 'function') {
            return type === 0 ? 15 : 0;
        }
        return Math.max(0, Math.min(15, world.getSavedLightValue(type, Math.floor(x), Math.floor(y), Math.floor(z)) || 0));
    }

    // The centre of the shadow map: this frame's camera position, moved onto
    // the light space texel grid. Both the map and the matrix the pack uses to
    // read it come from this point, so shadows stay on the blocks they belong
    // to while the player walks.
    _computeShadowCenter() {
        const camera = this.worldRenderer.camera;
        const sunDirection = waterUniforms.uWaterSunDir.value;

        this.shadowCenter.copy(camera?.position || this.cameraPosition);

        if (sunDirection.lengthSq() < 1e-6) {
            return this.shadowCenter;
        }

        const texel = (SHADOW_EXTENT * 2) / SHADOW_SIZE;
        const forward = this._shadowForward.copy(sunDirection).multiplyScalar(-1).normalize();
        const up = Math.abs(forward.y) > 0.99
            ? this._shadowUp.set(1, 0, 0)
            : this._shadowUp.set(0, 1, 0);
        const right = this._shadowRight.crossVectors(up, forward).normalize();
        const realUp = this._shadowRealUp.crossVectors(forward, right).normalize();

        const x = Math.round(this.shadowCenter.dot(right) / texel) * texel;
        const y = Math.round(this.shadowCenter.dot(realUp) / texel) * texel;
        const z = Math.round(this.shadowCenter.dot(forward) / texel) * texel;

        this.shadowCenter.set(0, 0, 0)
            .addScaledVector(right, x)
            .addScaledVector(realUp, y)
            .addScaledVector(forward, z);

        return this.shadowCenter;
    }

    _renderShadowMap(renderer) {
        if (!this.shadowTarget || !this.worldRenderer.camera) {
            return;
        }

        const sunDirection = waterUniforms.uWaterSunDir.value;
        const center = this._computeShadowCenter();
        const eyeX = center.x;
        const eyeY = center.y;
        const eyeZ = center.z;

        this.shadowCamera.position.set(
            eyeX + sunDirection.x * SHADOW_DISTANCE,
            eyeY + sunDirection.y * SHADOW_DISTANCE,
            eyeZ + sunDirection.z * SHADOW_DISTANCE
        );

        // Looking straight down at the sun makes lookAt collapse; X is always
        // square to the sun's path.
        this.shadowCamera.up.set(0, 1, 0);
        if (Math.abs(sunDirection.y) > 0.99) {
            this.shadowCamera.up.set(1, 0, 0);
        }

        this.shadowCamera.lookAt(eyeX, eyeY, eyeZ);
        this.shadowCamera.updateMatrixWorld(true);
        this.shadowCamera.updateProjectionMatrix();

        // The pack works in feet space (world minus the eye), so the shadow
        // view matrix has to put the eye back before it looks at the world.
        this.eyeTranslation.makeTranslation(eyeX, eyeY, eyeZ);
        this.shadowModelView.copy(this.shadowCamera.matrixWorldInverse).multiply(this.eyeTranslation);

        // The pack's shadow program places vertices with mc_modelView, so it
        // must see the sun's rotation, not the camera's.
        if (this.shadowMaterial) {
            const uniform = this.shadowMaterial.uniforms?.mc_modelView;
            if (uniform) {
                uniform.value = this.shadowModelViewRotation.copy(this.shadowCamera.matrixWorldInverse).setPosition(0, 0, 0);
            }
        }

        const scene = this.worldRenderer.scene;
        const previousOverride = scene.overrideMaterial;

        renderer.setRenderTarget(this.shadowTarget);
        renderer.clear(true, true, true);
        scene.overrideMaterial = this.shadowMaterial || this.depthMaterial;
        renderer.render(scene, this.shadowCamera);
        scene.overrideMaterial = previousOverride;
    }

    begin(renderer) {
        if (!this.target || !this.terrainMaterial) {
            return false;
        }

        this._resize(renderer);
        this._updateUniforms(0);

        renderer.setRenderTarget(this.target);
        renderer.clear(true, true, true);
        return true;
    }

    // Runs after the chunk pass has decided what is visible, so the shadow map
    // uses this frame's chunks and not the last frame's.
    prepareShadowMap() {
        // A pack without its own shadow program does not read shadowtex1, and
        // a plain depth map would not match a pack's warped lookup anyway.
        if (!this.target || !this.shadowTarget || !this.shadowMaterial) {
            return;
        }

        this._renderShadowMap(this.worldRenderer.webRenderer);
        this.worldRenderer.webRenderer.setRenderTarget(this.target);
    }

    end(renderer, partialTicks = 0) {
        if (!this.finalMaterial) {
            return;
        }

        this._updateUniforms(partialTicks);

        if (this.screenTarget && this.presentMesh) {
            const present = this.presentMesh.material.uniforms.mcScreen;
            if (present) {
                present.value = this.screenTarget.texture;
            }

            renderer.setRenderTarget(this.screenTarget);
            renderer.render(this.finalScene, this.finalCamera);

            renderer.setRenderTarget(null);
            renderer.render(this.presentScene, this.presentCamera);
            return;
        }

        renderer.setRenderTarget(null);
        renderer.render(this.finalScene, this.finalCamera);
    }

    dispose() {
        if (this.finalMesh) {
            this.finalScene.remove(this.finalMesh);
            this.finalMesh.geometry?.dispose();
            this.finalMesh = null;
        }

        for (const material of this.materials) {
            material.dispose();
        }
        this.materials = [];
        this.terrainMaterial = null;
        this.translucentTerrainMaterial = null;
        this.waterMaterial = null;
        this.shadowMaterial = null;
        this.finalMaterial = null;

        if (this.presentMesh) {
            this.presentScene.remove(this.presentMesh);
            this.presentMesh.geometry?.dispose();
            this.presentMesh.material?.dispose();
            this.presentMesh = null;
        }
        if (this.screenTarget) {
            this.screenTarget.dispose();
            this.screenTarget = null;
        }

        if (this.target) {
            this.target.depthTexture?.dispose();
            this.target.dispose();
            this.target = null;
        }
        if (this.shadowTarget) {
            this.shadowTarget.depthTexture?.dispose();
            this.shadowTarget.dispose();
            this.shadowTarget = null;
        }

        this.lightmap?.dispose();
        this.blackTexture.dispose();
        this.depthMaterial.dispose();
    }
}
