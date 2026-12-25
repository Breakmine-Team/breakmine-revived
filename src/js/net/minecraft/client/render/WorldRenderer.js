import BlockRenderer from "./BlockRenderer.js";
import EntityRenderManager from "./entity/EntityRenderManager.js";
import MathHelper from "../../util/MathHelper.js";
import Block from "../world/block/Block.js";
import ItemTool from "../world/block/type/ItemTool.js";
import BoundingBox from "../../util/BoundingBox.js";
import Tessellator, { waterUniforms } from "./Tessellator.js";
import ChunkSection from "../world/ChunkSection.js";
import Random from "../../util/Random.js";
import Vector3 from "../../util/Vector3.js";
import TextureAtlas from "./TextureAtlas.js";
import ItemStack from "../item/ItemStack.js";
import * as THREE from "../../../../../../libraries/three.module.js";
import FirstPersonItemRenderer from "./FirstPersonItemRenderer.js";
import TranslucentMeshBatcher from "./TranslucentMeshBatcher.js";
import GuiFunctions from "../gui/screens/GuiFunctions.js";
import SignTextRenderer from "./SignTextRenderer.js";
import WeatherRenderer from "./WeatherRenderer.js";
import BlockAnimationRenderer from "./BlockAnimationRenderer.js";
import RopeRenderer from "./RopeRenderer.js";
import ShaderPackManager from "./shader/ShaderPackManager.js";
import { getLiquidBlockHeight } from "./LiquidMeshHelper.js";





const OUTLINE_MERGE_EPSILON = 0.011;
const BLOCK_OUTLINE_EXPANSION = 0.005;



const NETHER_ROOF_Y = 128;




const PREVIEW_NEIGHBOUR_OFFSETS = [
    [0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]
];

function isNear(a, b) {
    return Math.abs(a - b) <= OUTLINE_MERGE_EPSILON;
}

function isSameBox(a, b) {
    return isNear(a.minX, b.minX) && isNear(a.minY, b.minY) && isNear(a.minZ, b.minZ)
        && isNear(a.maxX, b.maxX) && isNear(a.maxY, b.maxY) && isNear(a.maxZ, b.maxZ);
}

function addOutlineSegment(segments, axis, fixedA, fixedB, start, end) {
    if (end - start <= OUTLINE_MERGE_EPSILON) {
        return;
    }

    for (let segment of segments) {
        if (segment.axis !== axis || !isNear(segment.fixedA, fixedA) || !isNear(segment.fixedB, fixedB)) {
            continue;
        }
        if (start <= segment.end + OUTLINE_MERGE_EPSILON
            && end >= segment.start - OUTLINE_MERGE_EPSILON) {
            segment.start = Math.min(segment.start, start);
            segment.end = Math.max(segment.end, end);
            return;
        }
    }

    segments.push({ axis, fixedA, fixedB, start, end });
}

export function mergeBlockOutlineEdges(boxes, expansion = 0) {
    const uniqueBoxes = [];
    for (let box of boxes) {
        if (!box || !Number.isFinite(box.minX) || !Number.isFinite(box.minY) || !Number.isFinite(box.minZ)
            || !Number.isFinite(box.maxX) || !Number.isFinite(box.maxY) || !Number.isFinite(box.maxZ)) {
            continue;
        }
        if (!uniqueBoxes.some((other) => isSameBox(box, other))) {
            uniqueBoxes.push(box);
        }
    }

    const edges = [];
    for (let box of uniqueBoxes) {
        let minX = Math.min(box.minX, box.maxX) - expansion;
        let minY = Math.min(box.minY, box.maxY) - expansion;
        let minZ = Math.min(box.minZ, box.maxZ) - expansion;
        let maxX = Math.max(box.minX, box.maxX) + expansion;
        let maxY = Math.max(box.minY, box.maxY) + expansion;
        let maxZ = Math.max(box.minZ, box.maxZ) + expansion;

        for (let y of [minY, maxY]) {
            for (let z of [minZ, maxZ]) {
                edges.push({ axis: 0, fixedA: y, fixedB: z, start: minX, end: maxX });
            }
        }
        for (let x of [minX, maxX]) {
            for (let z of [minZ, maxZ]) {
                edges.push({ axis: 1, fixedA: x, fixedB: z, start: minY, end: maxY });
            }
        }
        for (let x of [minX, maxX]) {
            for (let y of [minY, maxY]) {
                edges.push({ axis: 2, fixedA: x, fixedB: y, start: minZ, end: maxZ });
            }
        }
    }

    const visible = [];
    for (let i = 0; i < edges.length; i++) {
        let edge = edges[i];
        let overlaps = [];

        for (let j = 0; j < edges.length; j++) {
            if (i === j) {
                continue;
            }

            let other = edges[j];
            if (other.axis !== edge.axis
                || !isNear(other.fixedA, edge.fixedA)
                || !isNear(other.fixedB, edge.fixedB)) {
                continue;
            }

            let start = Math.max(edge.start, other.start);
            let end = Math.min(edge.end, other.end);
            if (end - start > OUTLINE_MERGE_EPSILON) {
                overlaps.push({ start, end });
            }
        }

        if (overlaps.length === 0) {
            addOutlineSegment(visible, edge.axis, edge.fixedA, edge.fixedB, edge.start, edge.end);
            continue;
        }

        overlaps.sort((a, b) => a.start - b.start);
        let mergedOverlaps = [];
        for (let overlap of overlaps) {
            let previous = mergedOverlaps[mergedOverlaps.length - 1];
            if (previous && overlap.start <= previous.end + OUTLINE_MERGE_EPSILON) {
                previous.end = Math.max(previous.end, overlap.end);
            } else {
                mergedOverlaps.push({ start: overlap.start, end: overlap.end });
            }
        }

        let cursor = edge.start;
        for (let overlap of mergedOverlaps) {
            let start = Math.max(edge.start, overlap.start);
            if (start - cursor > OUTLINE_MERGE_EPSILON) {
                addOutlineSegment(visible, edge.axis, edge.fixedA, edge.fixedB, cursor, start);
            }
            cursor = Math.max(cursor, overlap.end);
        }
        if (edge.end - cursor > OUTLINE_MERGE_EPSILON) {
            addOutlineSegment(visible, edge.axis, edge.fixedA, edge.fixedB, cursor, edge.end);
        }
    }

    return visible;
}

export default class WorldRenderer {

    static THIRD_PERSON_DISTANCE = 4;

    constructor(minecraft, window) {
        this.minecraft = minecraft;
        this.window = window;
        this.chunkSectionUpdateQueue = [];
        this.chunkSectionUpdateSet = new Set();
        this.chunkMeshBudgetMs = 4;

        this.shadowsEnabled = !!minecraft.settings.shadows;
        this.dynamicLightsEnabled = !!minecraft.settings.dynamicLights;
        this.applyTessellatorSettings();

        this.tessellator = new Tessellator();

        this.camera = new THREE.PerspectiveCamera(0, 1, 0.001, 1000);
        this.camera.rotation.order = 'ZYX';
        this.deathZoom = 0;
        this.lastOrientTime = 0;
        this.camera.up = new THREE.Vector3(0, 0, 1);

        this.frustum = new THREE.Frustum();

        this.background = new THREE.Scene();
        this.background.matrixAutoUpdate = false;

        this.scene = new THREE.Scene();
        this.scene.matrixAutoUpdate = false;

        this.ambientLight = new THREE.AmbientLight(0xffffff, 1.0);
        this.scene.add(this.ambientLight);

        this.shadowSunHeight = 1;
        this.shadowResolution = minecraft.settings.getShadowResolution
            ? minecraft.settings.getShadowResolution()
            : 2048;

        this.sunLight = new THREE.DirectionalLight(0xffffff, 1.5);
        this.sunLight.castShadow = this.shadowsEnabled;
        this.sunLight.shadow.mapSize.set(this.shadowResolution, this.shadowResolution);

        const shadowCamSize = 48;
        this.sunLight.shadow.camera.left = -shadowCamSize;
        this.sunLight.shadow.camera.right = shadowCamSize;
        this.sunLight.shadow.camera.top = shadowCamSize;
        this.sunLight.shadow.camera.bottom = -shadowCamSize;
        this.sunLight.shadow.camera.near = 0.5;
        this.sunLight.shadow.camera.far = 200;
        // The sun travels through the Y/Z plane and passes directly overhead
        // at noon. The default Y up vector is parallel to the light direction
        // there, which collapses the shadow projection. X is always
        // perpendicular to that path.
        this.sunLight.shadow.camera.up.set(1, 0, 0);
        this.sunLight.shadow.camera.updateProjectionMatrix();
        this.updateShadowBias(1);

        this.scene.add(this.sunLight);
        this.scene.add(this.sunLight.target); 

        this.dynamicLights = [];
        this.maxDynamicLights = 12; 
        for (let i = 0; i < this.maxDynamicLights; i++) {
            let light = new THREE.PointLight(0xffaa55, 0, 15, 2);
            light.visible = false;
            this.scene.add(light);
            this.dynamicLights.push(light);
        }
        this.dynamicLightUpdateTimer = 0;

        this.overlay = new THREE.Scene();
        this.overlay.matrixAutoUpdate = false;

        this.webRenderer = new THREE.WebGLRenderer({
            canvas: this.window.canvasWorld,
            antialias: false,
            alpha: true
        });

        this.webRenderer.setSize(this.window.width, this.window.height);
        this.webRenderer.shadowMap.enabled = this.shadowsEnabled;
        this.webRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.webRenderer.autoClear = false;
        this.webRenderer.sortObjects = false; 
        this.webRenderer.setClearColor(0x000000, 0);
        this.webRenderer.clear();

        // The shadow map has to fit inside the device texture limit, otherwise
        // the allocation fails and everything samples as fully shadowed.
        this.applyShadowResolution();

        this.textureAtlas = new TextureAtlas(minecraft);
        
        if (minecraft.settings.selectedTexturePack) {
            this.textureAtlas.texturePath = `texture_packs/${minecraft.settings.selectedTexturePack}/`;
        }
        
        this.textureTerrain = minecraft.getThreeTexture('terrain/terrain.png');
        this.textureTerrain.magFilter = THREE.NearestFilter;
        this.textureTerrain.minFilter = THREE.NearestFilter;

        this.textureSun = minecraft.getThreeTexture('terrain/sun.png');
        this.textureSun.magFilter = THREE.NearestFilter;
        this.textureSun.minFilter = THREE.NearestFilter;

        this.textureMoon = minecraft.getThreeTexture('terrain/moon.png');
        this.textureMoon.magFilter = THREE.NearestFilter;
        this.textureMoon.minFilter = THREE.NearestFilter;

        this.blockRenderer = new BlockRenderer(this);

        this.shaderPackManager = new ShaderPackManager(this);

        this.blockAnimationRenderer = new BlockAnimationRenderer(minecraft);
        this.scene.add(this.blockAnimationRenderer.group);
        
        this.getTextureAtlas = () => this.textureAtlas;
        this.getTextureCoords = (textureName) => this.textureAtlas.getTextureCoords(textureName);
        this.getTextureIndex = (textureName) => this.textureAtlas.getTextureIndex(textureName);
        this.getTextureUVs = (textureName) => this.textureAtlas.getUVs(textureName);

        this.entityRenderManager = new EntityRenderManager(this);

        this.signTextRenderer = new SignTextRenderer(this);

        this.weatherRenderer = new WeatherRenderer(minecraft);
        this.scene.add(this.weatherRenderer.mesh);

        this.ropeRenderer = new RopeRenderer(this);
        this.scene.add(this.ropeRenderer.group);

        this.equippedProgress = 0;
        this.prevEquippedProgress = 0;
        this.itemToRender = new ItemStack(0, 0);
        this.firstPersonItemRenderer = new FirstPersonItemRenderer(this);
        this.offhandItemRenderer = new FirstPersonItemRenderer(this, true);

        this.prevFogBrightness = 0;
        this.fogBrightness = 0;

        this.fogLinear = new THREE.Fog(0x000000, 0.0025, 1000);
        this.fogExp2 = new THREE.FogExp2(0x000000, 0.01);
        this.backgroundColor = new THREE.Color(0, 0, 0);

        this.flushRebuild = false;

        this.lastHitResult = null;

        this.generateSky();

        this.blockHitBox = new THREE.Group();
        this.blockHitBoxMaterial = new THREE.LineBasicMaterial({
            color: 0x000000
        });
        
        this.scene.add(this.blockHitBox);

        this.blockPreviewGroup = new THREE.Group();
        this.blockPreviewGroup.visible = false;
        this.scene.add(this.blockPreviewGroup);

        this.blockPreviewMeshes = [];
        this.previewKey = null;
        this.previewKeyValid = false;
        this.previewWorld = null;

        this.chunkBoundaryMaterial = new THREE.LineBasicMaterial({
            color: 0x00ff00,
            linewidth: 3,
            depthTest: false,
            transparent: true,
            opacity: 0.85
        });
        this.chunkBoundaryLines = new THREE.LineSegments(new THREE.BufferGeometry(), this.chunkBoundaryMaterial);
        this.chunkBoundaryLines.frustumCulled = false;
        this.chunkBoundaryLines.renderOrder = 9999;
        this.overlay.add(this.chunkBoundaryLines);

        this.chunkSectionMaterial = new THREE.LineBasicMaterial({
            color: 0xffff00,
            linewidth: 2,
            depthTest: false,
            transparent: true,
            opacity: 0.9
        });
        this.chunkSectionLines = new THREE.LineSegments(new THREE.BufferGeometry(), this.chunkSectionMaterial);
        this.chunkSectionLines.frustumCulled = false;
        this.chunkSectionLines.renderOrder = 9999;
        this.overlay.add(this.chunkSectionLines);

        this.structureSelectionMaterial = new THREE.LineBasicMaterial({
            color: 0x00ffff,
            linewidth: 2,
            depthTest: false,
            transparent: true,
            opacity: 0.85
        });
        this.structureSelectionLines = new THREE.LineSegments(new THREE.BufferGeometry(), this.structureSelectionMaterial);
        this.structureSelectionLines.frustumCulled = false;
        this.structureSelectionLines.renderOrder = 9999;
        this.structureSelectionLines.visible = false;
        this.overlay.add(this.structureSelectionLines);
        this.structureSelectionKey = null;

        this.entityBBoxMaterial = new THREE.LineBasicMaterial({
            color: 0x00ffff,
            depthTest: false,
            transparent: true,
            opacity: 0.8
        });
        this.entityBBoxGroup = new THREE.Group();
        this.entityBBoxGroup.frustumCulled = false;
        this.entityBBoxGroup.renderOrder = 9999;
        this.entityBBoxGroup.visible = false;
        this.overlay.add(this.entityBBoxGroup);

        // The physics wand's beam. A line only draws as a hairline in WebGL no
        // matter what width its material asks for, so the beam is a thin
        // cylinder stretched between the wand and the contraption it carries.
        this.wandBeamAxis = new THREE.Vector3(0.0, 1.0, 0.0);
        this.wandBeamMaterial = new THREE.MeshBasicMaterial({
            color: 0x9b30ff,
            depthTest: false,
            depthWrite: false,
            transparent: true,
            opacity: 0.9,
            fog: false
        });
        this.wandBeamMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(1.0, 1.0, 1.0, 10, 1, true),
            this.wandBeamMaterial
        );
        this.wandBeamMesh.visible = false;
        this.wandBeamMesh.frustumCulled = false;
        this.wandBeamMesh.renderOrder = 9999;
        this.overlay.add(this.wandBeamMesh);

        this.blockBreakGeometry = new THREE.BoxGeometry(1, 1, 1);
        this.blockBreakMaterial = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.75,
            polygonOffset: true,
            polygonOffsetFactor: -1.0,
            polygonOffsetUnits: -1.0,
            alphaTest: 0.1,
            side: THREE.DoubleSide
        });
        // A group of boxes, one for each bounding box of the block being
        // mined, so non-cube shapes show damage on every part.
        this.blockBreakMesh = new THREE.Group();
        this.blockBreakMesh.visible = false;
        this.blockBreakMesh.frustumCulled = false;
        this.blockBreakMesh.renderOrder = 10000;
        this.blockBreakMeshBoxesKey = null;
        this.overlay.add(this.blockBreakMesh);

        this.translucentMaterial = new THREE.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            alphaTest: 0.1,
            side: THREE.FrontSide
        });

        this.translucentLitMaterial = new THREE.MeshLambertMaterial({
            vertexColors: true,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            alphaTest: 0.1,
            side: THREE.FrontSide
        });

        // The blended batch uses these materials directly, so they need the same
        // tile-wrap/water patch the per-section tessellator materials get.
        Tessellator.applyTileWrap(this.translucentMaterial);
        Tessellator.applyTileWrap(this.translucentLitMaterial);

        this.translucentBatcher = new TranslucentMeshBatcher(this.scene, this.getTranslucentMaterial());

        if (this.shadowsEnabled) {
            this.applyShadowsToObject(this.scene);
        }

        this.initialize().catch(error => {
            console.error("Failed to initialize WorldRenderer:", error);
        });
    }

    async initialize() {
        await this.textureAtlas.loadTextures();

        if (this.minecraft.modLoader) {
            await this.minecraft.modLoader.loadAllMods();

            const devModUrl = new URLSearchParams(window.location.search).get('dev-mod');
            if (devModUrl) {
                try {
                    await this.minecraft.modLoader.loadDevModFromUrl(devModUrl);
                } catch (err) {
                    console.error(`[Patchwork] Failed to load dev mod from '${devModUrl}':`, err);
                }
            }

            const currentScreen = this.minecraft.currentScreen;
            if (currentScreen?.constructor?.name === 'GuiMainMenu') {
                currentScreen.setup(this.minecraft, this.window.width, this.window.height);
            }
            
            if (this.blockRenderer) {
                this.blockRenderer.tessellator.bindTexture(
                    this.textureAtlas.getTexture()
                );
            }
            if (this.translucentBatcher) {
                this.setTranslucentTexture(this.textureAtlas.getTexture());
            }
        }
        
        if (this.blockRenderer && this.textureAtlas.isLoaded()) {
            this.blockRenderer.tessellator.bindTexture(this.textureAtlas.getTexture());
        }
        
        if (this.translucentBatcher && this.textureAtlas.isLoaded()) {
            this.setTranslucentTexture(this.textureAtlas.getTexture());
        }

        if (this.blockBreakMaterial && this.textureAtlas.isLoaded()) {
            this.blockBreakMaterial.map = this.textureAtlas.getTexture().clone();
            this.blockBreakMaterial.map.offset.set(0, 0);
            this.blockBreakMaterial.map.repeat.set(1, 1);
            this.blockBreakMaterial.map.wrapS = THREE.RepeatWrapping;
            this.blockBreakMaterial.map.wrapT = THREE.RepeatWrapping;
            this.blockBreakMaterial.map.needsUpdate = true;
            this.blockBreakMaterial.needsUpdate = true;
        }
        
        this.rebuildAll();

        // Re-apply the shaderpack chosen in Options once the renderer is ready.
        await this.shaderPackManager.restore();
    }

    
    emitRenderHook(hook, payload = {}) {
        const modLoader = this.minecraft?.modLoader;
        if (!modLoader || !modLoader.renderHooks?.has(hook)) return;
        modLoader.emitRenderHook(hook, payload, this);
    }

    render(partialTicks) {
        this.emitRenderHook('beforeRender', { partialTicks });

        // Water needs this frame's camera transform, so place it first.
        this.orientCamera(partialTicks);
        this.updateWaterUniforms();

        // When a shaderpack is active the world is drawn into its render
        // target first, then its final program presents the frame. This runs
        // after the camera is placed, so the uniforms match this frame.
        const shaderPipeline = this.shaderPackManager?.getActivePipeline?.() || null;
        if (shaderPipeline) {
            shaderPipeline.begin(this.webRenderer);
        }

        let player = this.minecraft.player;
        let cameraChunkX = Math.floor(player.x) >> 4;
        let cameraChunkZ = Math.floor(player.z) >> 4;
        this.emitRenderHook('renderChunks', { partialTicks, cameraChunkX, cameraChunkZ, player });

        this.updateChunkMeshing();
        const offGridFields = this.interpolateOffGridFields(partialTicks);
        this.renderChunks(cameraChunkX, cameraChunkZ);
        if (this.signTextRenderer && this.minecraft.world) {
            this.signTextRenderer.updateChunkVisibility(this.minecraft.world);
        }
        this.updateOffGridVisibility();
        this.ropeRenderer.update(this.minecraft.world);
        this.updateChunkBoundaryLines(cameraChunkX, cameraChunkZ);

        this.emitRenderHook('renderSky', { partialTicks });
        this.renderSky(partialTicks);

        this.emitRenderHook('renderBlockHitBox', { partialTicks, player });
        this.renderBlockHitBox(player, partialTicks);

        this.updateStructureSelectionOutline();

        this.updateBlockPlacePreview(partialTicks);

        this.blockAnimationRenderer.update();

        if (this.minecraft.roadBuilder) {
            this.minecraft.roadBuilder.updatePreview(this, player);
        }

        this.updateEntityBoundingBoxes(partialTicks);

        this.updateWandBeam(partialTicks);

        this.updateBlockBreakOverlay(partialTicks);

        this.minecraft.particleRenderer.renderParticles(player, partialTicks);

        for (let entity of this.minecraft.world.entities) {
            if (entity && entity.renderer && entity.renderer.group) {
                entity.renderer.group.visible = false;
            }
            if (entity && entity.renderer && entity.renderer.nametagGroup) {
                entity.renderer.nametagGroup.visible = false;
            }
            if (entity && entity.renderer && entity.renderer.shadowGroup) {
                entity.renderer.shadowGroup.visible = false;
            }
        }

        const viewingCamera = this.minecraft.cctvManager?.isViewing() === true;

        for (let entity of this.minecraft.world.entities) {
            if (!entity || !entity.renderer) continue;

            // A limp player is drawn by the ragdoll renderer, not as a standing
            // player model.
            if (entity === player && (viewingCamera || player.ragdollBody
                || this.minecraft.settings.thirdPersonView === 0)) {
                continue;
            }

            if (entity.spectator && !player.spectator) {
                continue;
            }

            let entityChunkX = Math.floor(entity.x / 16);
            let entityChunkZ = Math.floor(entity.z / 16);
            let chunk = this.minecraft.world.getChunkProvider().getChunkAt(entityChunkX, entityChunkZ);

            if (!chunk || !chunk.loaded) {
                continue;
            }

            entity.renderer.render(entity, partialTicks);
            if (entity.renderer.group) {
                entity.renderer.group.visible = true;
            }
        }

        this.renderHand(partialTicks);

        if (this.dynamicLights) {
            for (let light of this.dynamicLights) {
                if (!light.userData) light.userData = {};
                
                if (light.visible) {
                    if (!light.userData.currentPos) light.userData.currentPos = new THREE.Vector3();
                    if (!light.userData.targetPos) light.userData.targetPos = new THREE.Vector3();
                    
                    light.userData.currentPos.lerp(light.userData.targetPos, 0.2);
                    light.position.copy(light.userData.currentPos);
                } else if (light.userData.targetPos) {
                    if (!light.userData.currentPos) light.userData.currentPos = new THREE.Vector3();
                    light.userData.currentPos.copy(light.userData.targetPos);
                }
            }
        }
        
        this.webRenderer.clearDepth();

        this.webRenderer.render(this.background, this.camera);

        let cameraPos = {
            x: player.x,
            y: player.y + player.getEyeHeight(),
            z: player.z
        };

        this.translucentBatcher.clear();

        // A shaderpack draws its own water and translucent blocks, so those
        // meshes stay in the scene instead of going through the batcher.
        if (!shaderPipeline) {
            for (let [index, chunk] of this.minecraft.world.getChunkProvider().getChunks()) {
                if (!chunk.group.visible) continue;

                for (let y in chunk.sections) {
                    let section = chunk.sections[y];
                    if (!section.group.visible || section.isEmpty()) continue;

                    // Sections kept visible only so they keep casting shadows are
                    // off-screen; batching them would just draw hidden geometry.
                    if (this.shadowsEnabled && !this.frustum.intersectsBox(section.boundingBox)) continue;

                    for (let child of section.group.children) {
                        if (child.isMesh && child.userData.isTranslucent) {
                            this.translucentBatcher.addMesh(child);
                            child.visible = false;
                        }
                    }
                }
            }

            const world = this.minecraft.world;
            for (const field of world ? world.getOffGridFields() : []) {
                for (const region of field.regions.values()) {
                    // Regions outside the visible chunks are hidden before this
                    // pass, so their translucent meshes are not batched either.
                    if (region.group.visible === false) {
                        continue;
                    }

                    for (const child of region.group.children) {
                        if (child.isMesh && child.userData.isTranslucent) {
                            this.translucentBatcher.addMesh(child);
                            child.visible = false;
                        }
                    }
                }
            }
        }

        this.translucentBatcher.finalize(cameraPos);

        this.scene.remove(this.translucentBatcher.mesh);
        this.scene.add(this.translucentBatcher.mesh);

        if (this.blockPreviewGroup.visible) {
            this.scene.remove(this.blockPreviewGroup);
            this.scene.add(this.blockPreviewGroup);
        }

        const roadPreviewGroup = this.minecraft.roadBuilder?.previewGroup;
        if (roadPreviewGroup && roadPreviewGroup.visible) {
            this.scene.remove(roadPreviewGroup);
            this.scene.add(roadPreviewGroup);
        }

        this.weatherRenderer.update();

        // The pack's shadow map must match this frame's visible chunks, so it
        // is built after the chunk pass and just before the scene is drawn.
        shaderPipeline?.prepareShadowMap?.();

        this.webRenderer.render(this.scene, this.camera);
        this.restoreOffGridFields(offGridFields);

        this.overlay.updateMatrixWorld(true);
        this.webRenderer.render(this.overlay, this.camera);

        this.firstPersonItemRenderer.render(this.webRenderer);
        this.offhandItemRenderer.render(this.webRenderer);

        if (shaderPipeline) {
            shaderPipeline.end(this.webRenderer, partialTicks);
        }

        this.emitRenderHook('afterRender', { partialTicks });
    }

    updateChunkBoundaryLines(cameraChunkX, cameraChunkZ) {
        if (!this.chunkBoundaryLines || !this.chunkSectionLines) {
            return;
        }

        if (!this.minecraft.settings.showChunkBoundaries) {
            this.chunkBoundaryLines.visible = false;
            this.chunkSectionLines.visible = false;
            return;
        }

        this.chunkBoundaryLines.visible = true;
        this.chunkSectionLines.visible = true;

        const player = this.minecraft.player;
        const y = player ? player.y + 0.2 : 0.5;

        const chunkRadius = 1;
        const startX = (cameraChunkX - chunkRadius) * 16;
        const endX = (cameraChunkX + chunkRadius + 1) * 16;
        const startZ = (cameraChunkZ - chunkRadius) * 16;
        const endZ = (cameraChunkZ + chunkRadius + 1) * 16;

        let boundaryPositions = [];
        for (let x = startX; x <= endX; x += 16) {
            boundaryPositions.push(x, y, startZ, x, y, endZ);
        }
        for (let z = startZ; z <= endZ; z += 16) {
            boundaryPositions.push(startX, y, z, endX, y, z);
        }

        const boundaryGeometry = new THREE.BufferGeometry();
        boundaryGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(boundaryPositions), 3));
        boundaryGeometry.setDrawRange(0, boundaryPositions.length / 3);
        if (this.chunkBoundaryLines.geometry) {
            this.chunkBoundaryLines.geometry.dispose();
        }
        this.chunkBoundaryLines.geometry = boundaryGeometry;

        const chunkBaseX = cameraChunkX * 16;
        const chunkBaseZ = cameraChunkZ * 16;
        const sectionHeight = ChunkSection.SIZE;
        const minSectionY = 0;
        const maxSectionY = Math.max(sectionHeight, Math.ceil((player ? player.y + 32 : 64) / sectionHeight) * sectionHeight);

        let sectionPositions = [];
        for (let sectionY = minSectionY; sectionY <= maxSectionY; sectionY += sectionHeight) {
            sectionPositions.push(chunkBaseX, sectionY, chunkBaseZ, chunkBaseX + 16, sectionY, chunkBaseZ);
            sectionPositions.push(chunkBaseX + 16, sectionY, chunkBaseZ, chunkBaseX + 16, sectionY, chunkBaseZ + 16);
            sectionPositions.push(chunkBaseX + 16, sectionY, chunkBaseZ + 16, chunkBaseX, sectionY, chunkBaseZ + 16);
            sectionPositions.push(chunkBaseX, sectionY, chunkBaseZ + 16, chunkBaseX, sectionY, chunkBaseZ);
        }

        const verticalTop = maxSectionY + sectionHeight;
        sectionPositions.push(chunkBaseX, minSectionY, chunkBaseZ, chunkBaseX, verticalTop, chunkBaseZ);
        sectionPositions.push(chunkBaseX + 16, minSectionY, chunkBaseZ, chunkBaseX + 16, verticalTop, chunkBaseZ);
        sectionPositions.push(chunkBaseX + 16, minSectionY, chunkBaseZ + 16, chunkBaseX + 16, verticalTop, chunkBaseZ + 16);
        sectionPositions.push(chunkBaseX, minSectionY, chunkBaseZ + 16, chunkBaseX, verticalTop, chunkBaseZ + 16);

        const sectionGeometry = new THREE.BufferGeometry();
        sectionGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sectionPositions), 3));
        sectionGeometry.setDrawRange(0, sectionPositions.length / 3);
        if (this.chunkSectionLines.geometry) {
            this.chunkSectionLines.geometry.dispose();
        }
        this.chunkSectionLines.geometry = sectionGeometry;
    }

    
    updateChunkMeshing(budgetMs = this.chunkMeshBudgetMs) {
        if (this.chunkSectionUpdateQueue.length === 0) return;

        this.sortChunkSectionQueue();

        const deadline = performance.now() + budgetMs;
        do {
            const chunkSection = this.chunkSectionUpdateQueue.shift();
            if (chunkSection == null) {
                continue;
            }

            this.chunkSectionUpdateSet.delete(chunkSection);

            // Neighbours can disappear while a section waits in the queue.
            // Drop it instead of letting an unbuildable section block the budget.
            if (!chunkSection.isModified || !chunkSection.canRebuild()) {
                continue;
            }

            chunkSection.rebuild(this);
        } while (this.chunkSectionUpdateQueue.length > 0 && performance.now() < deadline);
    }

    sortChunkSectionQueue() {
        const player = this.minecraft.player;
        if (!player) return;

        const px = player.x;
        const py = player.y + player.getEyeHeight();
        const pz = player.z;

        for (const section of this.chunkSectionUpdateQueue) {
            const dx = section.x * ChunkSection.SIZE + ChunkSection.SIZE * 0.5 - px;
            const dy = section.y * ChunkSection.SIZE + ChunkSection.SIZE * 0.5 - py;
            const dz = section.z * ChunkSection.SIZE + ChunkSection.SIZE * 0.5 - pz;
            section._meshDistanceSq = dx * dx + dy * dy + dz * dz;
        }

        this.chunkSectionUpdateQueue.sort((a, b) => a._meshDistanceSq - b._meshDistanceSq);
    }

    queueChunkSection(chunkSection) {
        if (!chunkSection.isModified || !chunkSection.canRebuild()) return;
        if (this.chunkSectionUpdateSet.has(chunkSection)) return;

        this.chunkSectionUpdateSet.add(chunkSection);
        this.chunkSectionUpdateQueue.push(chunkSection);
    }

    onTick() {
        this.emitRenderHook('onTick');

        if (this.textureAtlas) {
            this.textureAtlas.updateAnimations(50);
        }

        this.dynamicLightUpdateTimer++;
        if (this.dynamicLightUpdateTimer >= 5) {
            this.dynamicLightUpdateTimer = 0;
            this.updateDynamicLights();
        }

        this.prevFogBrightness = this.fogBrightness;
        this.prevEquippedProgress = this.equippedProgress;

        let player = this.minecraft.player;
        let itemStack = player.inventory.getItemInSelectedSlot();

        let showHand = false;
        let stackChanged = !this.itemToRender.isItemEqual(itemStack)
            || this.itemToRender.getCount() !== itemStack.getCount()
            || this.itemToRender.isEmpty() !== itemStack.isEmpty();
        if (stackChanged) {
            showHand = true;
        }

        this.equippedProgress += MathHelper.clamp((showHand ? 0.0 : 1.0) - this.equippedProgress, -0.4, 0.4);

        if (this.equippedProgress < 0.1) {
            this.itemToRender = itemStack.copy();
        }

        let brightnessAtPosition = this.minecraft.world.getLightBrightnessForEntity(player);
        let renderDistance = this.minecraft.settings.viewDistance / 32.0;
        let fogBrightness = brightnessAtPosition * (1.0 - renderDistance) + renderDistance;
        this.fogBrightness += (fogBrightness - this.fogBrightness) * 0.1;
    }

    updateDynamicLights() {
        let player = this.minecraft.player;
        let world = this.minecraft.world;
        if (!player || !world) return;

        if (!this.dynamicLightsEnabled) {
            this.hideDynamicLights();
            return;
        }

        let px = Math.floor(player.x);
        let py = Math.floor(player.y);
        let pz = Math.floor(player.z);
        let radius = 12; 
        let candidates = [];

        const chunkAvailable = new Map();
        for (let x = px - radius; x <= px + radius; x++) {
            const chunkX = x >> 4;
            for (let z = pz - radius; z <= pz + radius; z++) {
                const chunkZ = z >> 4;
                const chunkKey = chunkX + chunkZ * 65536;
                let available = chunkAvailable.get(chunkKey);
                if (available === undefined) {
                    available = world.chunkExists(chunkX, chunkZ);
                    chunkAvailable.set(chunkKey, available);
                }

                if (!available) continue;

                for (let y = py - radius; y <= py + radius; y++) {
                    let typeId = world.getBlockAt(x, y, z);

                    if (typeId === 0) continue;

                    let block = Block.getById(typeId);
                    if (!block) continue;

                    let lightValue = 0;
                    try {
                        if (typeof block.getLightValue === 'function') {
                            lightValue = block.getLightValue(world, x, y, z);
                        }
                    } catch (e) {
                        continue;
                    }

                    if (lightValue > 0) {
                        let dx = x - player.x;
                        let dy = y - player.y;
                        let dz = z - player.z;
                        let distSq = dx * dx + dy * dy + dz * dz;
                        candidates.push({
                            x, y, z,
                            distSq,
                            lightValue,
                            key: `${x},${y},${z}`
                        });
                    }
                }
            }
        }

        candidates.sort((a, b) => a.distSq - b.distSq);

        for (let light of this.dynamicLights) {
            if (!light.userData) light.userData = {};
            light.userData.updated = false;
        }

        for (let i = 0; i < Math.min(candidates.length, this.dynamicLights.length); i++) {
            let c = candidates[i];
            
            let light = this.dynamicLights.find(l => l.userData.blockKey === c.key);
            
            if (!light) {
                light = this.dynamicLights.find(l => !l.userData.updated);
            }
            
            if (light) {
                if (!light.userData.targetPos) light.userData.targetPos = new THREE.Vector3();
                light.userData.targetPos.set(c.x + 0.5, c.y + 0.5, c.z + 0.5);
                light.userData.blockKey = c.key;
                light.userData.updated = true;
                
                light.intensity = (c.lightValue / 15.0) * 2.5;
                light.distance = c.lightValue * 1.5;
                light.color.setHex(0xffffff);
                light.visible = true;
            }
        }

        for (let light of this.dynamicLights) {
            if (!light.userData.updated) {
                light.visible = false;
                light.userData.blockKey = null;
            }
        }
    }

    // Bearings turn their contraptions once per tick; interpolate that pose for
    // the frame so a spinning machine does not visibly step at 20 Hz.
    interpolateOffGridFields(partialTicks) {
        const world = this.minecraft.world;
        if (!world) {
            return [];
        }

        const fields = new Set();
        if (world.offGridField) fields.add(world.offGridField);
        if (Array.isArray(world.extraOffGridFields)) {
            for (const field of world.extraOffGridFields) fields.add(field);
        }

        for (const field of fields) {
            if (field && typeof field.interpolateRotation === "function") {
                field.interpolateRotation(partialTicks);
            }

            // Shafts, gears and motor rods inside a field are drawn from their
            // own meshes, so they have to be turned once per frame just like
            // the rotating blocks of a chunk section.
            if (field && typeof field.updateRotatingBlocks === "function") {
                field.updateRotatingBlocks(this.blockRenderer, partialTicks);
            }
        }

        return [...fields];
    }

    // Collision, ray tracing and block picking read the field matrix between
    // frames, so put back the exact tick pose once the frame is drawn.
    restoreOffGridFields(fields) {
        for (const field of fields) {
            if (field && typeof field.applyTransform === "function") {
                field.applyTransform(false);
            }
        }
    }

    orientCamera(partialTicks) {
        let player = this.minecraft.player;

        let stack = this.camera;

        let x = player.prevX + (player.x - player.prevX) * partialTicks;
        let y = player.prevY + (player.y - player.prevY) * partialTicks + player.getEyeHeight();
        let z = player.prevZ + (player.z - player.prevZ) * partialTicks;

        let yaw = player.prevRotationYaw + (player.rotationYaw - player.prevRotationYaw) * partialTicks;
        let pitch = player.prevRotationPitch + (player.rotationPitch - player.prevRotationPitch) * partialTicks;

        const cctvView = this.minecraft.cctvManager?.isViewing()
            ? this.minecraft.cctvManager.getViewPosition()
            : null;
        if (cctvView) {
            x = cctvView.x;
            y = cctvView.y;
            z = cctvView.z;
        }

        // A limp body moves the camera to the body itself so the view follows
        // the ragdoll instead of the spot where the player stood.
        const followBody = player.ragdollBody;
        if (followBody && followBody.boundingBox && !cctvView) {
            const box = followBody.boundingBox;
            x = (box.minX + box.maxX) * 0.5;
            y = (box.minY + box.maxY) * 0.5 + 0.4;
            z = (box.minZ + box.maxZ) * 0.5;
        }

        const now = performance.now();
        const elapsed = this.lastOrientTime > 0
            ? Math.min(0.1, (now - this.lastOrientTime) / 1000)
            : 0;
        this.lastOrientTime = now;

        let mode = cctvView ? 0 : this.minecraft.settings.thirdPersonView;
        if (mode !== 0) {
            if (player.isDead && followBody && !cctvView) {
                this.deathZoom = Math.min(6, this.deathZoom + elapsed * 3);
            } else {
                this.deathZoom = 0;
            }

            let distance = WorldRenderer.THIRD_PERSON_DISTANCE + this.deathZoom;
            let frontView = mode === 2;

            let vector = player.getVectorForRotation(pitch, yaw);

            let maxX = x - vector.x * distance * (frontView ? -1 : 1);
            let maxY = y - vector.y * distance * (frontView ? -1 : 1);
            let maxZ = z - vector.z * distance * (frontView ? -1 : 1);

            for (let i = 0; i < 8; i++) {
                let offsetX = ((i & 1) * 2 - 1) * 0.1;
                let offsetY = ((i >> 1 & 1) * 2 - 1) * 0.1;
                let offsetZ = ((i >> 2 & 1) * 2 - 1) * 0.1;

                let from = new Vector3(x, y, z);
                let to = new Vector3(maxX, maxY, maxZ);

                from = from.addVector(offsetX, offsetY, offsetZ);
                to = to.addVector(offsetX, offsetY, offsetZ);

                let target = this.minecraft.world.rayTraceBlocks(from, to);
                if (target === null) {
                    continue;
                }

                let distanceToCollision = target.vector.distanceTo(new Vector3(x, y, z));
                if (distanceToCollision < distance) {
                    distance = distanceToCollision;
                }
            }

            x -= vector.x * distance * (frontView ? -1 : 1);
            y -= vector.y * distance * (frontView ? -1 : 1);
            z -= vector.z * distance * (frontView ? -1 : 1);

            if (frontView) {
                pitch *= -1;
                yaw += 180;
            }
        }

        stack.rotation.x = -MathHelper.toRadians(pitch);
        stack.rotation.y = -MathHelper.toRadians(yaw + 180);
        stack.rotation.z = 0;

        stack.position.set(x, y, z);

        // Taking damage tilts and shakes the view for a moment.
        const hurtProgress = Math.max(0, player.hurtTime - partialTicks) / 10;
        if (hurtProgress > 0) {
            const intensity = hurtProgress * hurtProgress;
            const phase = hurtProgress * 32;
            stack.rotation.z = Math.sin(phase) * intensity * 0.05;
            stack.rotation.x += Math.sin(phase * 0.5) * intensity * 0.02;
            stack.position.y += Math.sin(phase * 2) * intensity * 0.02;
        }

        // A seated player is not walking, and the bob would keep replaying the
        // last step's amplitude, which reads as a per-frame camera shake.
        if (mode === 0 && !cctvView && this.minecraft.settings.viewBobbing
            && player.isSitting?.() !== true) {
            this.bobbingAnimation(player, stack, partialTicks);
        }

        this.camera.fov = this.minecraft.settings.fov + player.getFOVModifier();
        this.camera.updateProjectionMatrix();

        this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));

        this.setupFog(x, z, player.isHeadInWater(), partialTicks, player.isHeadInLava());
    }

    generateSky() {
        this.backgroundCenter = new THREE.Object3D();
        this.background.add(this.backgroundCenter);

        let size = 64;
        let scale = 256 / size + 2;

        {
            let y = 16;
            this.listSky = new THREE.Object3D();
            this.tessellator.startDrawing();
            this.tessellator.setColor(1, 1, 1);
            for (let x = -size * scale; x <= size * scale; x += size) {
                for (let z = -size * scale; z <= size * scale; z += size) {
                    this.tessellator.addVertex(x + size, y, z);
                    this.tessellator.addVertex(x, y, z);
                    this.tessellator.addVertex(x, y, z + size);
                    this.tessellator.addVertex(x + size, y, z + size);
                }
            }
            let mesh = this.tessellator.draw(this.listSky);
            mesh.material = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, depthTest: false, depthWrite: false, fog: false });
            this.listSky.renderOrder = -2;
            this.backgroundCenter.add(this.listSky);
        }

        {
            this.listSunset = new THREE.Object3D();
            this.tessellator.startDrawing();

            let amount = 16;
            let width = (Math.PI * 2.0) / amount;

            for (let index = 0; index < amount; index++) {
                let rotation = (index * Math.PI * 2.0) / amount;

                let x1 = Math.sin(rotation);
                let y1 = Math.cos(rotation);

                let x2 = Math.sin(rotation + width);
                let y2 = Math.cos(rotation + width);

                this.tessellator.setColor(1, 1, 1, 1);
                this.tessellator.addVertex(0.0, 100, 0.0);
                this.tessellator.addVertex(0.0, 100, 0.0);

                this.tessellator.setColor(1, 1, 1, 0);
                this.tessellator.addVertex(x1 * 120, y1 * 120, -y1 * 40);
                this.tessellator.addVertex(x2 * 120, y2 * 120, -y2 * 40);
            }

            let mesh = this.tessellator.draw(this.listSunset);
            mesh.material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthTest: false, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
            this.listSunset.renderOrder = 1;
            this.backgroundCenter.add(this.listSunset);
        }

        this.cycleGroup = new THREE.Object3D();

        {
            this.listStars = new THREE.Object3D();
            this.tessellator.startDrawing();
            this.tessellator.setColor(1, 1, 1);

            let random = new Random(10842);
            for (let i = 0; i < 1500; i++) {
                let vectorX = random.nextFloat() * 2.0 - 1.0;
                let vectorY = random.nextFloat() * 2.0 - 1.0;
                let vectorZ = random.nextFloat() * 2.0 - 1.0;

                let distance = vectorX * vectorX + vectorY * vectorY + vectorZ * vectorZ;
                if (distance >= 1.0 || distance <= 0.01) {
                    continue;
                }

                distance = 1.0 / Math.sqrt(distance);
                vectorX *= distance;
                vectorY *= distance;
                vectorZ *= distance;

                let x = vectorX * 100;
                let y = vectorY * 100;
                let z = vectorZ * 100;

                let rotationX = Math.atan2(vectorX, vectorZ);
                let sinX = Math.sin(rotationX);
                let cosX = Math.cos(rotationX);

                let rotationY = Math.atan2(Math.sqrt(vectorX * vectorX + vectorZ * vectorZ), vectorY);
                let sinY = Math.sin(rotationY);
                let cosY = Math.cos(rotationY);

                let rotationZ = random.nextFloat() * Math.PI * 2;
                let sinZ = Math.sin(rotationZ);
                let cosZ = Math.cos(rotationZ);

                let size = 0.25 + random.nextFloat() * 0.25;

                for (let edge = 0; edge < 4; edge++) {
                    let tileX = ((edge & 2) - 1) * size;
                    let tileZ = ((edge + 1 & 2) - 1) * size;

                    let sphereX = tileX * cosZ - tileZ * sinZ;
                    let sphereY = tileZ * cosZ + tileX * sinZ;
                    let sphereZ = -sphereX * cosY;

                    let offsetX = sphereZ * sinX - sphereY * cosX;
                    let offsetY = sphereX * sinY;
                    let offsetZ = sphereY * sinX + sphereZ * cosX;

                    this.tessellator.addVertex(x + offsetX, y + offsetY, z + offsetZ);
                }
            }

            let mesh = this.tessellator.draw(this.listStars);
            mesh.material = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 1.0, depthTest: false, depthWrite: false, side: THREE.BackSide, fog: false, blending: THREE.AdditiveBlending });
            this.listStars.renderOrder = 0;
            this.cycleGroup.add(this.listStars);
        }

        let geometry = new THREE.PlaneGeometry(1, 1);
        let materialSun = new THREE.MeshBasicMaterial({
            side: THREE.FrontSide,
            map: this.textureSun,
            alphaMap: this.textureSun,
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            fog: false
        });
        this.sun = new THREE.Mesh(geometry, materialSun);
        this.sun.translateZ(-2);
        this.sun.renderOrder = 2;
        this.cycleGroup.add(this.sun);

        let materialMoon = new THREE.MeshBasicMaterial({
            side: THREE.BackSide,
            map: this.textureMoon,
            alphaMap: this.textureMoon,
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            fog: false
        });
        this.moon = new THREE.Mesh(geometry, materialMoon);
        this.moon.translateZ(2);
        this.moon.renderOrder = 2;
        this.cycleGroup.add(this.moon);

        this.backgroundCenter.add(this.cycleGroup);

        {
            let y = -16;
            this.listVoid = new THREE.Object3D();
            this.tessellator.startDrawing();
            this.tessellator.setColor(1, 1, 1);
            for (let x = -size * scale; x <= size * scale; x += size) {
                for (let z = -size * scale; z <= size * scale; z += size) {
                    this.tessellator.addVertex(x, y, z);
                    this.tessellator.addVertex(x + size, y, z);
                    this.tessellator.addVertex(x + size, y, z + size);
                    this.tessellator.addVertex(x, y, z + size);
                }
            }
            let mesh = this.tessellator.draw(this.listVoid);
            mesh.material = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, depthTest: false, depthWrite: false, fog: false });
            this.listVoid.renderOrder = -1;
            this.backgroundCenter.add(this.listVoid);
        }
    }

    renderSky(partialTicks) {
        this.backgroundCenter.position.copy(this.camera.position);

        let angle = this.minecraft.world.getCelestialAngle(partialTicks);
        this.cycleGroup.rotation.set(angle * Math.PI * 2 + Math.PI / 2, 0, 0);
        
        this.backgroundCenter.updateMatrixWorld(true);

        if (this.sunLight && this.minecraft.player) {
            let player = this.minecraft.player;
            let px = player.prevX + (player.x - player.prevX) * partialTicks;
            let py = player.prevY + (player.y - player.prevY) * partialTicks;
            let pz = player.prevZ + (player.z - player.prevZ) * partialTicks;

            let sunWorldPos = new THREE.Vector3();
            this.sun.getWorldPosition(sunWorldPos);

            let dir = new THREE.Vector3().subVectors(sunWorldPos, this.camera.position).normalize();
            waterUniforms.uWaterSunDir.value.copy(dir);

            let dist = 100;
            this.sunLight.position.set(px + dir.x * dist, py + dir.y * dist, pz + dir.z * dist);
            this.sunLight.target.position.set(px, py, pz);
            this.sunLight.target.updateMatrixWorld();

            this.updateShadowBias(dir.y);

            let isDay = dir.y > 0.05;
            this.sunLight.castShadow = this.shadowsEnabled && isDay;

            const weather = this.minecraft.world;
            const rainStrength = weather.rainStrength || 0;
            const lightningFlash = weather.lightningFlash || 0;

            this.ambientLight.intensity = (isDay ? 0.6 : 1.0) * (1 - rainStrength * 0.25) + lightningFlash * 1.6;
            this.sunLight.intensity = isDay ? 0.4 * (1 - rainStrength * 0.6) : 0.0;
        }
    }

    
    applyLinearFog(red, green, blue, near, far) {
        const fog = this.fogLinear;
        fog.color.setRGB(red, green, blue);
        fog.near = near;
        fog.far = far;
        this.scene.fog = fog;
    }

    
    applyExp2Fog(red, green, blue, density) {
        const fog = this.fogExp2;
        fog.color.setRGB(red, green, blue);
        fog.density = density;
        this.scene.fog = fog;
    }

    setupFog(x, z, inWater, partialTicks, inLava) {
        if (inWater) {
            this.background.background = this.backgroundColor.setRGB(0.2, 0.2, 0.4);
            this.applyLinearFog(0.2, 0.2, 0.4, 0.0025, 5);
        } else if (inLava) {
            this.background.background = this.backgroundColor.setRGB(0.6, 0.1, 0.0);
            this.applyLinearFog(0.6, 0.1, 0.0, 0.0025, 3);
            this.listSky.children[0].material.color.setRGB(0.6, 0.1, 0.0);
        } else {
            let world = this.minecraft.world;
            const hellish = world.worldType === 'hellish';

            let viewDistance = this.minecraft.settings.viewDistance * ChunkSection.SIZE;
            let viewFactor = 1.0 - Math.pow(0.25 + 0.75 * this.minecraft.settings.viewDistance / 32.0, 0.25);

            let angle = world.getCelestialAngle(partialTicks);

            let skyColor = world.getSkyColor(x, z, partialTicks);
            let fogColor = world.getFogColor(partialTicks);
            let sunsetColor = world.getSunriseSunsetColor(partialTicks);

            const player = this.minecraft.player;
            if (hellish && player !== null && player !== undefined
                && player.y >= NETHER_ROOF_Y) {
                skyColor.x = 0.6; skyColor.y = 0.6; skyColor.z = 0.6;
                fogColor.x = 0.6; fogColor.y = 0.6; fogColor.z = 0.6;
                sunsetColor = null;
            }

            let starBrightness = world.getStarBrightness(partialTicks);
            let brightness = this.prevFogBrightness + (this.fogBrightness - this.prevFogBrightness) * partialTicks;

            let red = (fogColor.x + (skyColor.x - fogColor.x) * viewFactor) * brightness;
            let green = (fogColor.y + (skyColor.y - fogColor.y) * viewFactor) * brightness;
            let blue = (fogColor.z + (skyColor.z - fogColor.z) * viewFactor) * brightness;

            this.background.background = this.backgroundColor.setRGB(red, green, blue);

            const rainStrength = this.minecraft.world.rainStrength || 0;
            const weatherVisibility = 1 - Math.min(0.45, rainStrength * 0.45);

            if (this.minecraft.settings.fogType === 'classic') {
                this.applyExp2Fog(red, green, blue, ((hellish ? 3.4 : 2.0) / viewDistance) * (1 + rainStrength));
            } else {
                this.applyLinearFog(red, green, blue, 0.0025, viewDistance * (hellish ? 1.25 : 2) * weatherVisibility);
            }

            let skyMesh = this.listSky.children[0];
            let voidMesh = this.listVoid.children[0];
            let starsMesh = this.listStars.children[0];
            let sunsetMesh = this.listSunset.children[0];

            skyMesh.material.color.setRGB(skyColor.x, skyColor.y, skyColor.z);
            voidMesh.material.color.setRGB(
                skyColor.x * 0.2 + 0.04,
                skyColor.y * 0.2 + 0.04,
                skyColor.z * 0.6 + 0.1
            );

            if (starBrightness > 0) {
                starsMesh.material.opacity = starBrightness;
                starsMesh.material.color.setRGB(starBrightness, starBrightness, starBrightness);
            }
            this.listStars.visible = starBrightness > 0;

            if (sunsetColor !== null) {
                sunsetMesh.material.opacity = sunsetColor.w;
                sunsetMesh.material.color.setRGB(sunsetColor.x, sunsetColor.y, sunsetColor.z);
                sunsetMesh.rotation.x = MathHelper.toRadians(angle <= 0.5 ? 90 : 135);
            }
            sunsetMesh.visible = sunsetColor !== null;
        }

        if (this.background.fog !== this.scene.fog) {
            this.background.fog = this.scene.fog;
        }
    }

    renderChunks(cameraChunkX, cameraChunkZ) {
        let world = this.minecraft.world;
        let renderDistance = this.minecraft.settings.viewDistance;

        if (this.leafDistanceChunkX !== cameraChunkX || this.leafDistanceChunkZ !== cameraChunkZ) {
            this.leafDistanceChunkX = cameraChunkX;
            this.leafDistanceChunkZ = cameraChunkZ;
            this.refreshLeafSectionDistances(world, cameraChunkX, cameraChunkZ);
        }

        const animationNow = typeof performance !== 'undefined' && performance.now
            ? performance.now()
            : Date.now();
        const animationTick = Math.floor(animationNow / 50);
        const animationBlend = (animationNow % 50) / 50;

        let player = this.minecraft.player;
        let cameraChunkY = Math.floor(player.y) >> 4;

        // With shadows enabled a section can sit outside the camera frustum and
        // still be needed, because the sun's shadow camera covers a wider area
        // and culled sections would stop casting shadows into the view. Keep
        // them visible in that case and let three cull each mesh per pass: the
        // main camera drops them, the shadow camera keeps what it can see.
        // A shaderpack draws its own shadow map, so it needs the same rule.
        const shaderPackActive = !!this.shaderPackManager?.getActivePipeline?.();
        const frustumCull = !(this.shadowsEnabled || shaderPackActive);

        for (let [index, chunk] of world.getChunkProvider().getChunks()) {
            let distanceX = Math.abs(cameraChunkX - chunk.x);
            let distanceZ = Math.abs(cameraChunkZ - chunk.z);

            if (distanceX < renderDistance && distanceZ < renderDistance) {
                chunk.group.visible = true;
                chunk.loaded = true;

                for (let y in chunk.sections) {
                    let chunkSection = chunk.sections[y];

                    if ((!frustumCull || this.frustum.intersectsBox(chunkSection.boundingBox)) && !chunkSection.isEmpty()) {
                        chunkSection.group.visible = true;

                        if (!chunkSection.group.userData.shadowsInit) {
                            chunkSection.group.userData.shadowsInit = true;
                        }

                        chunkSection.render();

                        chunkSection.updateRotatingBlocks(this, animationTick, animationBlend);

                        this.queueChunkSection(chunkSection);
                    } else {
                        chunkSection.group.visible = false;
                    }
                }
            } else {
                chunk.group.visible = false;

                if (chunk.loaded) {
                    chunk.unload();
                }
            }
        }
    }

    // Leaves switch between fancy and solid meshes at 2 chunks from the player,
    // so sections that cross that line are rebuilt when the player's chunk changes.
    refreshLeafSectionDistances(world, cameraChunkX, cameraChunkZ) {
        if (!world || typeof world.getChunkProvider !== 'function') return;
        const radius = ChunkSection.FANCY_LEAF_CHUNK_RADIUS;
        const chunks = world.getChunkProvider().getChunks();
        if (!chunks) return;

        for (const chunk of chunks.values()) {
            if (!chunk || !Array.isArray(chunk.sections)) continue;
            const distant = Math.max(Math.abs(chunk.x - cameraChunkX), Math.abs(chunk.z - cameraChunkZ)) > radius;
            for (const section of chunk.sections) {
                if (!section || !section.containsFancyLeaves) continue;
                if (section.leafDistant === distant) continue;
                section.leafDistant = distant;
                section.isModified = true;
            }
        }
    }

    // A chunk is visible when the chunk pass inside the render distance has
    // turned it on. Off-grid geometry asks this instead of drawing everything
    // it owns, which kept contraptions and inspector ghosts alive far outside
    // the loaded world.
    isChunkVisibleAt(x, z) {
        const world = this.minecraft.world;
        if (!world || typeof world.getChunkProvider !== "function") {
            return false;
        }

        const chunkX = Math.floor(x) >> 4;
        const chunkZ = Math.floor(z) >> 4;
        if (typeof world.chunkExists === "function" && !world.chunkExists(chunkX, chunkZ)) {
            return false;
        }

        const provider = world.getChunkProvider();
        if (!provider || typeof provider.getChunkAt !== "function") {
            return false;
        }

        const chunk = provider.getChunkAt(chunkX, chunkZ);
        return !!(chunk && chunk.group && chunk.group.visible);
    }

    updateOffGridVisibility() {
        const world = this.minecraft.world;

        const ghostRenderer = this.minecraft.offGridBlockRenderer;
        if (ghostRenderer && typeof ghostRenderer.updateVisibility === "function") {
            ghostRenderer.updateVisibility(world);
        }

        if (!world || typeof world.getOffGridFields !== "function") {
            return;
        }

        for (const field of world.getOffGridFields()) {
            if (field && typeof field.updateVisibility === "function") {
                field.updateVisibility(this);
            }
        }
    }

    sortTranslucentMeshes() {
        let player = this.minecraft.player;
        let cameraPos = {
            x: player.x,
            y: player.y + player.getEyeHeight(),
            z: player.z
        };

        let world = this.minecraft.world;
        let translucentMeshes = [];

        for (let [index, chunk] of world.getChunkProvider().getChunks()) {
            if (!chunk.group.visible) continue;
            
            for (let y in chunk.sections) {
                let section = chunk.sections[y];
                if (!section.group.visible || section.isEmpty()) continue;

                // Sections kept visible only so they keep casting shadows are
                // off-screen for the camera, so they need no sorting here.
                if (this.shadowsEnabled && !this.frustum.intersectsBox(section.boundingBox)) continue;
                
                for (let child of section.group.children) {
                    if (child.isMesh && child.userData.isTranslucent) {
                        this.sortTranslucentGeometry(child, cameraPos);
                        
                        let mx = child.matrixWorld.elements[12] + 8; 
                        let my = child.matrixWorld.elements[13] + 8;
                        let mz = child.matrixWorld.elements[14] + 8;
                        
                        let dx = mx - cameraPos.x;
                        let dy = my - cameraPos.y;
                        let dz = mz - cameraPos.z;
                        
                        translucentMeshes.push({
                            mesh: child,
                            dist: dx * dx + dy * dy + dz * dz
                        });
                    }
                }
            }
        }

        translucentMeshes.sort((a, b) => b.dist - a.dist);

        for (let i = 0; i < translucentMeshes.length; i++) {
            translucentMeshes[i].mesh.renderOrder = i;
        }
    }

    sortTranslucentGeometry(mesh, cameraWorldPos) {
        let geometry = mesh.geometry;
        let posAttr = geometry.getAttribute('position');
        let vertexCount = posAttr.count;
        
        if (vertexCount === 0) return;

        let indexAttr = geometry.getIndex();
        
        if (!indexAttr) {
            let indices = new Uint32Array(vertexCount);
            for (let i = 0; i < vertexCount; i++) {
                indices[i] = i;
            }
            geometry.setIndex(new THREE.BufferAttribute(indices, 1));
            indexAttr = geometry.getIndex();
        }
        
        let indices = indexAttr.array;
        let faceCount = indices.length / 6; 
        
        if (faceCount === 0) return;

        let mx = mesh.matrixWorld.elements[12];
        let my = mesh.matrixWorld.elements[13];
        let mz = mesh.matrixWorld.elements[14];

        let faces = new Array(faceCount);
        
        for (let i = 0; i < faceCount; i++) {
            let idx = i * 6;
            let vIdx = indices[idx]; 
            
            let dx = posAttr.getX(vIdx) + mx - cameraWorldPos.x;
            let dy = posAttr.getY(vIdx) + my - cameraWorldPos.y;
            let dz = posAttr.getZ(vIdx) + mz - cameraWorldPos.z;
            
            faces[i] = {
                start: idx,
                dist: dx * dx + dy * dy + dz * dz
            };
        }
        
        faces.sort((a, b) => b.dist - a.dist);
        
        let newIndices = new indices.constructor(indices.length);
        for (let i = 0; i < faceCount; i++) {
            let src = faces[i].start;
            let dst = i * 6;
            
            newIndices[dst]     = indices[src];
            newIndices[dst + 1] = indices[src + 1];
            newIndices[dst + 2] = indices[src + 2];
            newIndices[dst + 3] = indices[src + 3];
            newIndices[dst + 4] = indices[src + 4];
            newIndices[dst + 5] = indices[src + 5];
        }
        
        indexAttr.array.set(newIndices);
        indexAttr.needsUpdate = true;
    }

    
    applyTessellatorSettings() {
        Tessellator.setShadowsEnabled(this.shadowsEnabled);
        Tessellator.setDynamicLightsEnabled(this.dynamicLightsEnabled);
        this.updateTranslucentMaterial();
    }

    getTranslucentMaterial() {
        return this.tessellator.getLit() ? this.translucentLitMaterial : this.translucentMaterial;
    }

    
    setTranslucentTexture(texture) {
        if (!texture) return;

        for (let material of [this.translucentMaterial, this.translucentLitMaterial]) {
            if (!material || material.map === texture) continue;

            material.map = texture;
            material.needsUpdate = true;
        }
    }

    
    updateTranslucentMaterial() {
        if (!this.translucentBatcher) return;

        // The batched translucent pass is blended and never takes part in
        // shadow mapping, whatever material it is currently using.
        this.translucentBatcher.mesh.castShadow = false;
        this.translucentBatcher.mesh.receiveShadow = false;

        let material = this.getTranslucentMaterial();
        if (this.translucentBatcher.mesh.material === material) return;

        material.map = this.translucentBatcher.mesh.material.map;
        material.needsUpdate = true;
        this.translucentBatcher.mesh.material = material;
    }

    updateWaterUniforms() {
        let settings = this.minecraft.settings;
        let reflectivity = settings.getWaterReflectivity
            ? settings.getWaterReflectivity()
            : Number(settings.waterReflectivity);
        let waviness = settings.getWaterWaviness
            ? settings.getWaterWaviness()
            : Number(settings.waterWaviness);

        waterUniforms.uWaterTime.value = performance.now() * 0.001;
        waterUniforms.uWaterReflectivity.value = Number.isFinite(reflectivity) ? reflectivity : 0.4;
        waterUniforms.uWaterWaviness.value = Number.isFinite(waviness) ? waviness : 0.5;
        this.camera.getWorldPosition(waterUniforms.uWaterCameraPos.value);
        waterUniforms.uWaterInside.value = this.isCameraInsideLiquid() ? 1 : 0;

        // backgroundColor is the horizon colour the sky is cleared with, already
        // blended for time of day and weather, which is what water should mirror.
        if (this.backgroundColor) {
            waterUniforms.uWaterSkyColor.value.copy(this.backgroundColor).multiplyScalar(1.3);
        }
    }

    // True while the camera sits in a liquid block and below its surface. The
    // liquid shader then draws the inner faces of the liquid.
    isCameraInsideLiquid() {
        const world = this.minecraft?.world;
        const pos = waterUniforms.uWaterCameraPos.value;
        if (!world || !pos) return false;

        const x = Math.floor(pos.x);
        const y = Math.floor(pos.y);
        const z = Math.floor(pos.z);
        const id = world.getBlockAt(x, y, z);
        if (id === 0) return false;

        const block = Block.getById(id);
        if (!block || typeof block.isLiquid !== "function" || !block.isLiquid()) return false;

        let surfaceY = y + 1;
        for (let cy = y; cy < y + 64; cy++) {
            if (world.getBlockAt(x, cy, z) !== id) break;
            if (world.getBlockAt(x, cy + 1, z) === id) continue;
            surfaceY = cy + Math.max(0, getLiquidBlockHeight(world, x, cy, z, id));
            break;
        }

        return pos.y < surfaceY;
    }

    updateShadowBias(sunHeight) {
        this.shadowSunHeight = sunHeight;

        let shadow = this.sunLight.shadow;
        let camera = shadow.camera;

        let texelSize = (camera.right - camera.left) / shadow.mapSize.width;

        let height = Math.max(Math.abs(sunHeight), 0.2);

        let biasBlocks = Math.min(texelSize / height, texelSize * 6);
        shadow.bias = -biasBlocks / (camera.far - camera.near);

        shadow.normalBias = texelSize;
    }

    
    getShadowResolution() {
        let size = Number(this.shadowResolution);
        if (!Number.isFinite(size) || size <= 0) {
            size = 2048;
        }

        const maxSize = this.webRenderer?.capabilities?.maxTextureSize;
        if (Number.isFinite(maxSize) && maxSize > 0) {
            size = Math.min(size, maxSize);
        }

        return Math.max(256, size);
    }

    
    applyShadowResolution() {
        if (!this.sunLight) return;

        let shadow = this.sunLight.shadow;
        let size = this.getShadowResolution();
        if (shadow.mapSize.width === size && shadow.mapSize.height === size) {
            return;
        }

        shadow.mapSize.set(size, size);

        // The render target keeps the old size until it is dropped, so release
        // it and let three allocate a fresh map at the new resolution.
        if (shadow.map) {
            shadow.map.dispose();
            shadow.map = null;
        }

        shadow.camera.updateProjectionMatrix();
        this.updateShadowBias(this.shadowSunHeight);

        if (this.webRenderer) {
            this.webRenderer.shadowMap.needsUpdate = true;
        }
    }

    
    setShadowResolution(resolution) {
        let size = Number(resolution);
        this.shadowResolution = Number.isFinite(size) && size > 0 ? size : 2048;
        this.applyShadowResolution();
    }

    
    setShadowsEnabled(enabled) {
        this.shadowsEnabled = !!enabled;

        if (this.webRenderer) {
            this.webRenderer.shadowMap.enabled = this.shadowsEnabled;
            this.webRenderer.shadowMap.needsUpdate = true;
        }

        if (this.sunLight) {
            this.sunLight.castShadow = this.shadowsEnabled;
        }

        this.applyTessellatorSettings();
        this.tessellator.setShadows(this.shadowsEnabled);
        this.blockRenderer?.setShadows(this.shadowsEnabled);

        this.applyShadowsToObject(this.scene);
        this.rebuildAll();
    }

    
    setDynamicLightsEnabled(enabled) {
        this.dynamicLightsEnabled = !!enabled;

        this.applyTessellatorSettings();
        this.hideDynamicLights();

        this.applyShadowsToObject(this.scene);
        this.rebuildAll();
    }

    hideDynamicLights() {
        if (!this.dynamicLights) return;

        for (let light of this.dynamicLights) {
            light.visible = false;
            if (!light.userData) light.userData = {};
            light.userData.blockKey = null;
        }
    }

    applyShadowsToObject(root) {
        if (!root) return;

        root.traverse(child => {
            if (!child.isMesh) return;

            // Shadow sampling on blended meshes produces black transparent
            // surfaces, and blended meshes cannot occlude anything properly in
            // the shadow map (their cutout quads would cast solid shadows).
            // Leave everything translucent out of the shadow pipeline.
            const isTranslucent = this.isTranslucentObject(child);
            child.castShadow = this.shadowsEnabled && !isTranslucent;
            child.receiveShadow = this.shadowsEnabled && !isTranslucent;

            let materials = Array.isArray(child.material) ? child.material : [child.material];
            for (let material of materials) {
                if (material) {
                    material.needsUpdate = true;
                }
            }
        });
    }

    isTranslucentObject(object) {
        return !!(object.userData && object.userData.isTranslucent);
    }

    rebuildAll() {
        let world = this.minecraft.world;
        if (!world) return;
        for (let [index, chunk] of world.getChunkProvider().getChunks()) {
            chunk.setModifiedAllSections();
            for (const section of chunk.sections) {
                this.queueChunkSection(section);
            }
        }

        // Off grid fields bake sky light into their meshes too, so contraptions
        // have to be rebuilt when the time of day changes, not only when their
        // cells do. This is also what keeps them lit correctly when the
        // lighting settings change.
        if (typeof world.getOffGridFields === "function") {
            for (const field of world.getOffGridFields()) {
                if (typeof field.rebuildAll === "function") {
                    field.rebuildAll();
                }
            }
        }
    }

    renderHand(partialTicks) {
        let player = this.minecraft.player;
        let stack = player.renderer.firstPersonGroup;
        stack.visible = false;
        this.firstPersonItemRenderer.cameraGroup.visible = false;
        this.offhandItemRenderer.cameraGroup.visible = false;

        // A limp player holds no arm or item up in front of the camera.
        if (player.ragdollBody) return;

        // A sleeping player lies in bed with no hand in front of the view.
        if (player.isSleeping?.() === true) return;

        if (this.minecraft.cctvManager?.isViewing()) return;

        if (GuiFunctions.isGuiHidden()) return;

        if (player.spectator) return;

        let firstPerson = this.minecraft.settings.thirdPersonView === 0;
        let itemStack = firstPerson ? this.itemToRender : player.inventory.getItemInSelectedSlot();
        let hasItem = !itemStack.isEmpty();
        let itemId = itemStack.getType();

        if (!firstPerson) {
            return;
        }

        stack.position.copy(this.camera.position);
        stack.rotation.copy(this.camera.rotation);
        stack.rotation.order = 'ZYX';

        stack.scale.set(0.0625, 0.0625, 0.0625);

        let equipProgress = this.prevEquippedProgress + (this.equippedProgress - this.prevEquippedProgress) * partialTicks;
        let swingProgress = player.getSwingProgress(partialTicks);

        let pitchArm = player.prevRenderArmPitch + (player.renderArmPitch - player.prevRenderArmPitch) * partialTicks;
        let yawArm = player.prevRenderArmYaw + (player.renderArmYaw - player.prevRenderArmYaw) * partialTicks;

        if (this.minecraft.settings.viewBobbing && player.isSitting?.() !== true) {
            this.bobbingAnimation(player, stack, partialTicks);
        }

        let factor = 0.8;
        let zOffset = Math.sin(swingProgress * Math.PI);
        let yOffset = Math.sin(Math.sqrt(swingProgress) * Math.PI * 2.0);
        let xOffset = Math.sin(Math.sqrt(swingProgress) * Math.PI);

        let sqrtRotation = Math.sin(Math.sqrt(swingProgress) * Math.PI);
        let powRotation = Math.sin(swingProgress * swingProgress * Math.PI);

        stack.rotateX(MathHelper.toRadians((player.rotationPitch - pitchArm) * 0.1));
        stack.rotateY(MathHelper.toRadians((player.rotationYaw - yawArm) * 0.1));

        if (hasItem) {
            this.translate(stack, -xOffset * 0.4, yOffset * 0.2, -zOffset * 0.2);
            this.translate(stack, 0.7 * factor, -0.65 * factor - (1.0 - equipProgress) * 0.6, -0.9 * factor);

            stack.rotateY(MathHelper.toRadians(45));
            stack.rotateY(MathHelper.toRadians(-powRotation * 20));
            stack.rotateZ(MathHelper.toRadians(-sqrtRotation * 20));
            stack.rotateX(MathHelper.toRadians(-sqrtRotation * 80));

            stack.scale.x *= 0.4;
            stack.scale.y *= 0.4;
            stack.scale.z *= 0.4;

            const heldBlock = Block.getById(this.itemToRender.getType());
            const swingType = heldBlock?.toolType === 'knife' ? 'stab' : 'whack';
            this.firstPersonItemRenderer.update(
                this.itemToRender,
                player.getEntityBrightness(),
                equipProgress,
                swingProgress,
                partialTicks,
                { hand: 'main_hand', animation: { type: swingType } }
            );
        } else {
            this.translate(stack, -xOffset * 0.3, yOffset * 0.4, -zOffset * 0.4);
            this.translate(stack, 0.8 * factor, -0.75 * factor - (1.0 - equipProgress) * 0.6, -0.9 * factor);

            stack.rotateY(MathHelper.toRadians(45));
            stack.rotateY(MathHelper.toRadians(sqrtRotation * 70));
            stack.rotateZ(MathHelper.toRadians(-powRotation * 20));

            this.translate(stack, -1, 3.6, 3.5);
            stack.rotateZ(MathHelper.toRadians(120));
            stack.rotateX(MathHelper.toRadians(200));
            stack.rotateY(MathHelper.toRadians(-135));
            this.translate(stack, 5.6, 0.0, 0.0);

            player.renderer.renderRightHand(player, partialTicks);
        }

        const offhandStack = player.inventory.getItemInSlot(40);
        if (offhandStack && !offhandStack.isEmpty()) {
            this.offhandItemRenderer.update(
                offhandStack,
                player.getEntityBrightness(),
                equipProgress,
                0,
                partialTicks
            );
        }
    }

    
    updateStructureSelectionOutline() {
        const selection = this.minecraft.structureSelection;
        const lines = this.structureSelectionLines;

        if (!selection || (selection.p1 === null && selection.p2 === null)) {
            lines.visible = false;
            this.structureSelectionKey = null;
            return;
        }

        lines.visible = true;

        const key = this.structureSelectionKeyFor(selection);
        if (key === this.structureSelectionKey) {
            return;
        }
        this.structureSelectionKey = key;

        const positions = [];
        const addBox = (minX, minY, minZ, maxX, maxY, maxZ) => {
            const corners = [
                [minX, minY, minZ], [maxX, minY, minZ], [maxX, minY, maxZ], [minX, minY, maxZ],
                [minX, maxY, minZ], [maxX, maxY, minZ], [maxX, maxY, maxZ], [minX, maxY, maxZ]
            ];
            const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
            for (const [from, to] of edges) {
                positions.push(...corners[from], ...corners[to]);
            }
        };

        const bounds = selection.getBounds();
        if (bounds !== null) {
            const expansion = 0.002;
            addBox(bounds.minX - expansion, bounds.minY - expansion, bounds.minZ - expansion,
                bounds.maxX + expansion, bounds.maxY + expansion, bounds.maxZ + expansion);
        }

        if (selection.p1 !== null) {
            addBox(selection.p1.x, selection.p1.y, selection.p1.z,
                selection.p1.x + 1, selection.p1.y + 1, selection.p1.z + 1);
        }
        if (selection.p2 !== null) {
            addBox(selection.p2.x, selection.p2.y, selection.p2.z,
                selection.p2.x + 1, selection.p2.y + 1, selection.p2.z + 1);
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));

        if (lines.geometry) {
            lines.geometry.dispose();
        }
        lines.geometry = geometry;
    }

    structureSelectionKeyFor(selection) {
        const point = (corner) => corner === null ? '-' : corner.x + ',' + corner.y + ',' + corner.z;
        return point(selection.p1) + '|' + point(selection.p2);
    }

    renderBlockHitBox(player, partialTicks) {
        let hitResult = player.rayTrace(5, partialTicks);
        let hitBoxVisible = !(hitResult === null);
        this.blockHitBox.visible = hitBoxVisible;

        if (hitBoxVisible) {
            let x = hitResult.x;
            let y = hitResult.y;
            let z = hitResult.z;

            let world = this.minecraft.world;

            let field = hitResult.offGridField ||
                (hitResult.fieldCell ? world.offGridField : null);
            let typeId = field ? field.getBlockAt(x, y, z) : world.getBlockAt(x, y, z);

            if (typeId !== 0) {
                let block = Block.getById(typeId);

                let boxes;
                if (block && block.setSelectionBoxFull === true) {
                    boxes = [new BoundingBox(x, y, z, x + 1, y + 1, z + 1)];
                } else {
                    boxes = world.getBlockCollisionBoxesAt(x, y, z);
                    if (boxes.length === 0 && block) {
                        let bboxWorld = field ? field.createLocalWorld() : world;
                        let bbox = block.getBoundingBox(bboxWorld, x, y, z);
                        if (bbox) {
                            boxes = [new BoundingBox(
                                x + bbox.minX, y + bbox.minY, z + bbox.minZ,
                                x + bbox.maxX, y + bbox.maxY, z + bbox.maxZ
                            )];
                        }
                    }
                }

                let segments = mergeBlockOutlineEdges(boxes, BLOCK_OUTLINE_EXPANSION);
                this.updateBlockHitBoxOutline(segments);

                if (hitResult.fieldCell && field) {
                    let pose = field.getInterpolatedPoseTransform(partialTicks);
                    this.blockHitBox.position.set(pose.position.x, pose.position.y, pose.position.z);
                    this.blockHitBox.rotation.set(pose.rotation.x, pose.rotation.y, pose.rotation.z);
                } else {
                    this.blockHitBox.position.set(0, 0, 0);
                    this.blockHitBox.rotation.set(0, 0, 0);
                }
                this.blockHitBox.updateMatrix();
            }
        }

        this.lastHitResult = hitResult;
    }
    
    updateBlockHitBoxOutline(segments) {
        const needed = segments.length * 6;

        if (this.blockHitBoxLines === undefined) {
            this.blockHitBoxPositions = new Float32Array(Math.max(needed, 1024));
            this.blockHitBoxGeometry = new THREE.BufferGeometry();
            this.blockHitBoxAttribute = new THREE.BufferAttribute(this.blockHitBoxPositions, 3)
                .setUsage(THREE.DynamicDrawUsage);
            this.blockHitBoxGeometry.setAttribute('position', this.blockHitBoxAttribute);
            this.blockHitBoxLines = new THREE.LineSegments(this.blockHitBoxGeometry, this.blockHitBoxMaterial);
            this.blockHitBoxLines.frustumCulled = false;
            this.blockHitBox.add(this.blockHitBoxLines);
        } else if (needed > this.blockHitBoxPositions.length) {
            this.blockHitBoxPositions = new Float32Array(Math.ceil(needed * 1.5));
            this.blockHitBoxAttribute = new THREE.BufferAttribute(this.blockHitBoxPositions, 3)
                .setUsage(THREE.DynamicDrawUsage);
            this.blockHitBoxGeometry.setAttribute('position', this.blockHitBoxAttribute);
        }

        const positions = this.blockHitBoxPositions;
        let offset = 0;

        for (let segment of segments) {
            let start = segment.start;
            let end = segment.end;
            let fixedA = segment.fixedA;
            let fixedB = segment.fixedB;

            if (segment.axis === 0) {
                positions[offset++] = start;
                positions[offset++] = fixedA;
                positions[offset++] = fixedB;
                positions[offset++] = end;
                positions[offset++] = fixedA;
                positions[offset++] = fixedB;
            } else if (segment.axis === 1) {
                positions[offset++] = fixedA;
                positions[offset++] = start;
                positions[offset++] = fixedB;
                positions[offset++] = fixedA;
                positions[offset++] = end;
                positions[offset++] = fixedB;
            } else {
                positions[offset++] = fixedA;
                positions[offset++] = fixedB;
                positions[offset++] = start;
                positions[offset++] = fixedA;
                positions[offset++] = fixedB;
                positions[offset++] = end;
            }
        }

        this.blockHitBoxAttribute.updateRange.offset = 0;
        this.blockHitBoxAttribute.updateRange.count = needed;
        this.blockHitBoxAttribute.needsUpdate = true;
        this.blockHitBoxGeometry.setDrawRange(0, segments.length * 2);
    }

    updateBlockPlacePreview(partialTicks) {
        this.blockPreviewGroup.visible = false;

        if (!this.minecraft.settings.showPreview) return;

        // F1 hides the HUD, and the ghost of the block about to be placed is
        // part of it.
        if (GuiFunctions.isGuiHidden()) return;

        let player = this.minecraft.player;
        if (!player || player.spectator) return;

        let heldItem = player.inventory.getItemInSelectedSlot();
        if (!heldItem || heldItem.isEmpty()) return;

        let typeId = heldItem.getType() || 0;
        if (typeId === 0) return;

        let block = Block.getById(typeId);
        if (!block || block.isItem()) return;

        let hitResult = player.rayTrace(5, partialTicks);
        if (hitResult === null) return;

        let x = hitResult.x + hitResult.face.x;
        let y = hitResult.y + hitResult.face.y;
        let z = hitResult.z + hitResult.face.z;

        let world = this.minecraft.world;

        let field = hitResult.offGridField || (hitResult.fieldCell ? world.offGridField : null);
        let queryWorld = field ? field.createLocalWorld() : world;

        if (field) {
            let cellBounds = field.cellWorldBounds(x, y, z);
            if (cellBounds && cellBounds.intersects(player.boundingBox)) return;
        } else {
            let placedBoxes = Block.getPlacedCollisionBoxes(
                world, block, x, y, z,
                hitResult.face, player.rotationYaw
            );
            if (placedBoxes.some(box => box.intersects(player.boundingBox))) return;
        }

        let prevTypeId = queryWorld.getBlockAt(x, y, z);
        let prevBlock = Block.getById(prevTypeId);
        let isReplaceable = (prevBlock && prevBlock.isReplaceable(queryWorld, x, y, z)) || prevTypeId === 0;
        if (!isReplaceable || (typeof block.canPlaceAt === "function" &&
            !block.canPlaceAt(queryWorld, x, y, z, hitResult.face))) return;

        const blockData = this.getBlockPlacementData(block, hitResult);

        // Rotatable blocks take their facing from the player's yaw inside
        // onBlockPlaced, which getBlockPlacementData does not cover. Without
        // it in the key, turning on the spot while the target block and face
        // stay the same left the ghost in its old orientation.
        const rotationIndex = Math.floor((player.rotationYaw * 4 / 360) + 0.5) & 3;

        if (!field && this.blockPreviewMeshes.length > 0
            && this.isPreviewCurrent(world, typeId, x, y, z, hitResult.face, blockData, rotationIndex)) {
            this.updateBlockPreviewPulse();
            this.blockPreviewGroup.visible = true;
            return;
        }

        while (this.blockPreviewGroup.children.length > 0) {
            this.blockPreviewGroup.remove(this.blockPreviewGroup.children[0]);
        }
        this.blockPreviewMeshes.length = 0;
        this.previewKeyValid = false;

        if (field) {
            let pose = field.getInterpolatedPoseTransform(partialTicks);
            this.blockPreviewGroup.position.set(pose.position.x, pose.position.y, pose.position.z);
            this.blockPreviewGroup.rotation.set(pose.rotation.x, pose.rotation.y, pose.rotation.z);
        } else {
            this.blockPreviewGroup.position.set(x >> 4 << 4, y >> 4 << 4, z >> 4 << 4);
            this.blockPreviewGroup.rotation.set(0, 0, 0);
        }
        this.blockPreviewGroup.updateMatrix();

        let tessellator = this.blockRenderer.tessellator;

        let fakeWorld = this.createPreviewWorld(queryWorld, typeId, x, y, z, blockData);

        block.onBlockPlaced(fakeWorld, x, y, z, hitResult.face);

        tessellator.startDrawing();
        tessellator.setRenderingPass(true);
        this.blockRenderer.beginModelPass();
        this.blockRenderer.renderBlock(fakeWorld, block, false, x, y, z);

        const previewMeshes = [];
        if (tessellator.addedVertices > 0) {
            previewMeshes.push(tessellator.draw(this.blockPreviewGroup));
        }
        const modelMesh = this.blockRenderer.flushModelPass(this.blockPreviewGroup);
        if (modelMesh !== null) {
            previewMeshes.push(modelMesh);
        }

        for (const mesh of previewMeshes) {
            if (field) {
                mesh.position.set(x >> 4 << 4, y >> 4 << 4, z >> 4 << 4);
            }
            mesh.material.transparent = true;
            mesh.material.depthWrite = false;
            mesh.material.alphaTest = 0;
            mesh.renderOrder = 10001;

            let colorAttr = mesh.geometry.getAttribute('color');
            if (colorAttr) {
                mesh.userData.baseColors = Float32Array.from(colorAttr.array);
            }
        }

        this.blockPreviewMeshes = previewMeshes;
        if (!field) {
            this.rememberPreview(world, typeId, x, y, z, hitResult.face, blockData, rotationIndex);
        }

        this.updateBlockPreviewPulse();
        this.blockPreviewGroup.visible = true;
    }

    
    isPreviewCurrent(world, typeId, x, y, z, face, blockData, rotationIndex) {
        const key = this.previewKey;
        if (this.previewKeyValid !== true || this.previewWorld !== world || key === null) {
            return false;
        }

        if (key[0] !== typeId || key[1] !== x || key[2] !== y || key[3] !== z) {
            return false;
        }
        if (key[4] !== face.x || key[5] !== face.y || key[6] !== face.z || key[7] !== blockData
            || key[8] !== rotationIndex) {
            return false;
        }

        for (let i = 0; i < PREVIEW_NEIGHBOUR_OFFSETS.length; i++) {
            const offset = PREVIEW_NEIGHBOUR_OFFSETS[i];
            if (key[9 + i] !== world.getBlockAt(x + offset[0], y + offset[1], z + offset[2])) {
                return false;
            }
        }

        return true;
    }

    rememberPreview(world, typeId, x, y, z, face, blockData, rotationIndex) {
        if (this.previewKey === null) {
            this.previewKey = new Float64Array(9 + PREVIEW_NEIGHBOUR_OFFSETS.length);
        }

        const key = this.previewKey;
        key[0] = typeId;
        key[1] = x;
        key[2] = y;
        key[3] = z;
        key[4] = face.x;
        key[5] = face.y;
        key[6] = face.z;
        key[7] = blockData;
        key[8] = rotationIndex;

        for (let i = 0; i < PREVIEW_NEIGHBOUR_OFFSETS.length; i++) {
            const offset = PREVIEW_NEIGHBOUR_OFFSETS[i];
            key[9 + i] = world.getBlockAt(x + offset[0], y + offset[1], z + offset[2]);
        }

        this.previewWorld = world;
        this.previewKeyValid = true;
    }

    
    invalidateBlockPreview() {
        this.previewKeyValid = false;
        this.previewWorld = null;
        this.blockPreviewMeshes.length = 0;
    }

    
    updateBlockPreviewPulse() {
        let previewOpacity = Math.cos(performance.now() / 300) * 0.2 + 0.8;
        previewOpacity = Math.min(previewOpacity * 0.2 + 0.3, 0.6);

        for (const mesh of this.blockPreviewMeshes) {
            mesh.material.opacity = previewOpacity;

            const colorAttr = mesh.geometry.getAttribute('color');
            const baseColors = mesh.userData.baseColors;
            if (!colorAttr || !baseColors) continue;

            const array = colorAttr.array;
            const stride = colorAttr.itemSize;
            for (let i = 0; i < baseColors.length; i += stride) {
                array[i]     = 1 - (1 - baseColors[i])     * 0.55 * previewOpacity;
                array[i + 1] = 1 - (1 - baseColors[i + 1]) * 0.55 * previewOpacity;
                array[i + 2] = 1 - (1 - baseColors[i + 2]) * 0.55 * previewOpacity;
                if (stride >= 4) {
                    array[i + 3] = baseColors[i + 3];
                }
            }
            colorAttr.needsUpdate = true;
        }
    }

    createPreviewWorld(world, typeId, px, py, pz, baseData) {
        const chunkX = px >> 4;
        const chunkZ = pz >> 4;
        const isTarget = (x, y, z) => x === px && y === py && z === pz;

        let blockData = baseData;

        return new Proxy(world, {
            get(target, prop) {
                switch (prop) {
                    case 'getBlockDataAt':
                        return (x, y, z) => isTarget(x, y, z) ? blockData : target.getBlockDataAt(x, y, z);
                    case 'getBlockAt':
                        return (x, y, z) => isTarget(x, y, z) ? typeId : target.getBlockAt(x, y, z);
                    case 'getChunkAt':
                        return (x, z) => {
                            const chunk = target.getChunkAt(x, z);
                            if (!chunk || x !== chunkX || z !== chunkZ) return chunk;
                            return new Proxy(chunk, {
                                get(chunkTarget, chunkProp) {
                                    if (chunkProp === 'getBlockDataAt') {
                                        return (lx, ly, lz) => {
                                            const wx = (chunkX << 4) + lx;
                                            const wz = (chunkZ << 4) + lz;
                                            return isTarget(wx, ly, wz) ? blockData : chunkTarget.getBlockDataAt(lx, ly, lz);
                                        };
                                    }
                                    return chunkTarget[chunkProp];
                                }
                            });
                        };
                    case 'setBlockDataAt':
                        return (x, y, z, data) => { if (isTarget(x, y, z)) blockData = data; };
                    case 'setBlockAt':
                        return () => {  };
                    // Blocks that react to being placed can check this to tell a
                    // placement ghost apart from a real placement.
                    case 'isPreview':
                        return true;
                    case 'getChunkSectionAt':
                        return (cx, cy, cz) => {
                            const section = target.getChunkSectionAt(cx, cy, cz);
                            if (!section) return section;
                            return new Proxy(section, {
                                get(sectionTarget, sectionProp) {
                                    if (sectionProp === 'setBlockDataAt') {
                                        return (x, y, z, data) => { blockData = data; };
                                    }
                                    if (sectionProp === 'getBlockDataAt') {
                                        return (x, y, z) => {
                                            const wx = (cx << 4) + x;
                                            const wy = (cy << 4) + y;
                                            const wz = (cz << 4) + z;
                                            return isTarget(wx, wy, wz) ? blockData : sectionTarget.getBlockDataAt(x, y, z);
                                        };
                                    }
                                    return sectionTarget[sectionProp];
                                }
                            });
                        };
                    case 'scheduleBlockTick':
                    case 'onBlockChanged':
                        return () => {};
                }
                return target[prop];
            }
        });
    }

    getBlockPlacementData(block, hitResult) {
        let blockData = 0;

        if (block.constructor.name === 'BlockLog') {
            if (hitResult.face.isXAxis()) {
                blockData = 1; 
            } else if (hitResult.face.isZAxis()) {
                blockData = 2; 
            }
        }

        if (block.constructor.name === 'BlockSlab') {
            if (hitResult.face.y === -1) {
                blockData = 1; 
            }
        }

        if (block.constructor.name === 'BlockChest' || block.constructor.name === 'BlockFurnace' ||
            block.constructor.name === 'BlockCounterDrawer' || block.constructor.name === 'BlockCounterOven' ||
            block.constructor.name === 'BlockTrafficBarrier') {
            let dirIndex = Math.floor((this.minecraft.player.rotationYaw * 4 / 360) + 0.5) & 3;
            blockData = [2, 5, 3, 4][dirIndex]; 
        }

        return blockData;
    }

    // While the physics wand is carrying a contraption, a thick purple beam
    // runs from the wand in the player's hand to the centre of the machine. It
    // is read from the same interpolated positions the contraption is drawn
    // with, so the two ends stay attached while both move.
    updateWandBeam(partialTicks) {
        const contraption = this.minecraft.heldContraption;
        const mesh = this.wandBeamMesh;
        const player = this.minecraft.player;

        if (!contraption || !player) {
            mesh.visible = false;
            return;
        }

        const blend = Number.isFinite(partialTicks)
            ? Math.max(0.0, Math.min(1.0, partialTicks))
            : 1.0;

        const eye = player.getPositionEyes(blend);
        const look = player.getLook(blend);

        const front = new THREE.Vector3(look.x, look.y, look.z);
        if (front.lengthSq() < 1e-6) {
            front.set(0.0, 0.0, -1.0);
        }
        front.normalize();

        // Where the wand sits in the hand: a little in front of the eyes, off
        // to the right and below them, the way the held item is drawn.
        const side = new THREE.Vector3().crossVectors(front, new THREE.Vector3(0.0, 1.0, 0.0));
        if (side.lengthSq() < 1e-6) {
            side.set(1.0, 0.0, 0.0);
        } else {
            side.normalize();
        }

        const from = new THREE.Vector3(eye.x, eye.y, eye.z)
            .addScaledVector(front, 0.35)
            .addScaledVector(side, 0.3);
        from.y -= 0.25;

        // The body position is the contraption's centre of mass, blended from
        // the pose it had at the previous tick.
        const body = contraption.body;
        const to = body.prevPos.clone().lerp(body.pos, blend);

        const direction = to.clone().sub(from);
        const length = direction.length();

        if (!Number.isFinite(length) || length < 1e-4) {
            mesh.visible = false;
            return;
        }

        mesh.visible = true;
        mesh.position.copy(from).addScaledVector(direction, 0.5);
        mesh.quaternion.setFromUnitVectors(this.wandBeamAxis, direction.multiplyScalar(1.0 / length));
        mesh.scale.set(0.08, length, 0.08);
    }

    updateEntityBoundingBoxes(partialTicks) {
        let show = this.minecraft.settings.showEntityBoundingBoxes;
        this.entityBBoxGroup.visible = show;

        if (!show) return;

        while (this.entityBBoxGroup.children.length > 0) {
            this.entityBBoxGroup.remove(this.entityBBoxGroup.children[0]);
        }

        let entities = this.minecraft.world.entities;
        let player = this.minecraft.player;
        const viewingCamera = this.minecraft.cctvManager?.isViewing() === true;

        for (let entity of entities) {
            if (!entity) continue;

            if (entity === player && (viewingCamera || player.ragdollBody
                || this.minecraft.settings.thirdPersonView === 0)) {
                continue;
            }

            let prevBB = entity.prevBoundingBox;
            let currBB = entity.boundingBox;

            let minX = prevBB.minX + (currBB.minX - prevBB.minX) * partialTicks;
            let minY = prevBB.minY + (currBB.minY - prevBB.minY) * partialTicks;
            let minZ = prevBB.minZ + (currBB.minZ - prevBB.minZ) * partialTicks;
            let maxX = prevBB.maxX + (currBB.maxX - prevBB.maxX) * partialTicks;
            let maxY = prevBB.maxY + (currBB.maxY - prevBB.maxY) * partialTicks;
            let maxZ = prevBB.maxZ + (currBB.maxZ - prevBB.maxZ) * partialTicks;

            let width = maxX - minX;
            let height = maxY - minY;
            let depth = maxZ - minZ;

            if (width <= 0 || height <= 0 || depth <= 0) continue;

            let geometry = new THREE.BoxGeometry(width, height, depth);
            let edges = new THREE.EdgesGeometry(geometry);
            let line = new THREE.LineSegments(edges, this.entityBBoxMaterial);

            line.position.set(
                minX + width / 2,
                minY + height / 2,
                minZ + depth / 2
            );

            this.entityBBoxGroup.add(line);
        }
    }

    updateBlockBreakOverlay(partialTicks) {
        let player = this.minecraft.player;
        let miningTimer = this.minecraft.miningTimer;
        let lastBlockPos = this.minecraft.lastBlockPos;

        if (player.creative || miningTimer <= 0 || lastBlockPos === null || !this.textureAtlas.isLoaded()) {
            this.blockBreakMesh.visible = false;
            return;
        }

        let x = lastBlockPos.x;
        let y = lastBlockPos.y;
        let z = lastBlockPos.z;

        let typeId = this.minecraft.world.getBlockAt(x, y, z);
        if (typeId === 0) {
            this.blockBreakMesh.visible = false;
            return;
        }

        let block = Block.getById(typeId);
        let requiredTicks = Math.max(1, Math.ceil(block.getHardness() * 30));

        let heldItem = this.minecraft.player.inventory.getItemInSelectedSlot()
        let heldTypeId = heldItem ? heldItem.getType() : null
        let heldBlock = heldTypeId ? Block.getById(heldTypeId) : null
        let tool = heldBlock instanceof ItemTool ? heldBlock : null

        let minLevel = block.minimumToolLevel()
        if (minLevel) {
            let toolMaterial = tool ? tool.material : null
            if (!toolMaterial || ItemTool.materials.indexOf(toolMaterial) < ItemTool.materials.indexOf(minLevel)) {
                requiredTicks *= 5
            }
        }

        let preferredType = block.getPreferredToolType()
        if (tool && (!preferredType || tool.toolType === preferredType)) {
            let eff = tool.efficiency() || 1
            requiredTicks = Math.ceil(requiredTicks / eff)
        } else {
            requiredTicks = Math.ceil(requiredTicks * Block.handHardnessMultiplier)
        }

        let stage = Math.min(9, Math.floor(miningTimer * 10 / requiredTicks));
        let textureName = `destroy_stage_${stage}`;
        let uvs = this.textureAtlas.getUVs(textureName);

        if (this.blockBreakMaterial.map) {
            let offsetX = uvs.minU;
            let offsetY = 1.0 - uvs.maxV;
            let repeatX = uvs.maxU - uvs.minU;
            let repeatY = uvs.maxV - uvs.minV;
            this.blockBreakMaterial.map.offset.set(offsetX, offsetY);
            this.blockBreakMaterial.map.repeat.set(repeatX, repeatY);
            this.blockBreakMaterial.map.needsUpdate = true;
        }

        let world = this.minecraft.world;
        let boxes = world.getBlockCollisionBoxesAt(x, y, z);
        if (boxes.length === 0) {
            let bbox = block.getBoundingBox(world, x, y, z);
            if (bbox) {
                boxes = [{ minX: x + bbox.minX, minY: y + bbox.minY, minZ: z + bbox.minZ,
                    maxX: x + bbox.maxX, maxY: y + bbox.maxY, maxZ: z + bbox.maxZ }];
            }
        }

        let boxesKey = `${x},${y},${z},${typeId}:` + boxes.map(box =>
            `${box.minX},${box.minY},${box.minZ},${box.maxX},${box.maxY},${box.maxZ}`
        ).join(';');
        if (this.blockBreakMeshBoxesKey !== boxesKey) {
            this.blockBreakMeshBoxesKey = boxesKey;
            for (let i = this.blockBreakMesh.children.length - 1; i >= 0; i--) {
                let child = this.blockBreakMesh.children[i];
                this.blockBreakMesh.remove(child);
                child.geometry?.dispose();
            }
            for (let box of boxes) {
                let width = box.maxX - box.minX;
                let height = box.maxY - box.minY;
                let depth = box.maxZ - box.minZ;
                if (width <= 0 || height <= 0 || depth <= 0) continue;
                let geometry = new THREE.BoxGeometry(width + 0.01, height + 0.01, depth + 0.01);
                let mesh = new THREE.Mesh(geometry, this.blockBreakMaterial);
                mesh.position.set(
                    (box.minX + box.maxX) / 2,
                    (box.minY + box.maxY) / 2,
                    (box.minZ + box.maxZ) / 2
                );
                mesh.renderOrder = 10000;
                this.blockBreakMesh.add(mesh);
            }
        }

        this.blockBreakMesh.position.set(0, 0, 0);
        this.blockBreakMesh.visible = this.blockBreakMesh.children.length > 0;
    }

    translate(stack, x, y, z) {
        stack.translateX(x);
        stack.translateY(y);
        stack.translateZ(z);
    }

    bobbingAnimation(player, stack, partialTicks) {
        let walked = -(player.prevDistanceWalked + (player.distanceWalked - player.prevDistanceWalked) * partialTicks);
        let yaw = player.prevCameraYaw + (player.cameraYaw - player.prevCameraYaw) * partialTicks;
        let pitch = player.prevCameraPitch + (player.cameraPitch - player.prevCameraPitch) * partialTicks;

        this.translate(
            stack,
            Math.sin(walked * 3.141593) * yaw * 0.5,
            -Math.abs(Math.cos(walked * Math.PI) * yaw),
            0.0
        );

        stack.rotateZ(MathHelper.toRadians(Math.sin(walked * Math.PI) * yaw * 3.0));
        stack.rotateX(MathHelper.toRadians(Math.abs(Math.cos(walked * Math.PI - 0.2) * yaw) * 5.0));
        stack.rotateX(MathHelper.toRadians(pitch));
    }

    reset() {
        if (this.signTextRenderer) {
            this.signTextRenderer.clear();
        }

        if (this.minecraft.world !== null) {
            this.scene.remove(this.minecraft.world.group);
        }

        for (let i = this.scene.children.length - 1; i >= 0; i--) {
            const child = this.scene.children[i];
            if (child !== this.blockHitBox && child !== this.blockPreviewGroup) {
                this.scene.remove(child);
            }
        }
        for (let i = this.background.children.length - 1; i >= 0; i--) {
            this.background.remove(this.background.children[i]);
        }
        for (let i = this.overlay.children.length - 1; i >= 0; i--) {
            const child = this.overlay.children[i];
            if (child !== this.chunkBoundaryLines && child !== this.chunkSectionLines
                && child !== this.structureSelectionLines && child !== this.blockBreakMesh) {
                this.overlay.remove(child);
            }
        }

        if (!this.scene.children.includes(this.blockHitBox)) {
            this.scene.add(this.blockHitBox);
        }
        if (!this.scene.children.includes(this.blockPreviewGroup)) {
            this.scene.add(this.blockPreviewGroup);
        }
        this.blockPreviewGroup.visible = false;
        if (this.weatherRenderer && !this.scene.children.includes(this.weatherRenderer.mesh)) {
            this.scene.add(this.weatherRenderer.mesh);
        }
        if (this.ropeRenderer) {
            this.ropeRenderer.clear();
            if (!this.scene.children.includes(this.ropeRenderer.group)) {
                this.scene.add(this.ropeRenderer.group);
            }
        }
        if (!this.overlay.children.includes(this.blockBreakMesh)) {
            this.overlay.add(this.blockBreakMesh);
        }
        this.blockBreakMesh.visible = false;

        this.translucentBatcher?.invalidate();
        this.invalidateBlockPreview();

        this.webRenderer.clear();

        this.hideDynamicLights();
    }
}
