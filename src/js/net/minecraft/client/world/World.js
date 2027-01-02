import ChunkSection from "./ChunkSection.js";
import MathHelper from "../../util/MathHelper.js";
import BoundingBox from "../../util/BoundingBox.js";
import EnumSkyBlock from "../../util/EnumSkyBlock.js";
import Block from "./block/Block.js";
import PaintPalette from "./block/PaintPalette.js";
import BearingDrive from "./block/BearingDrive.js";
import { tickSignalNetwork } from "./SignalNetwork.js";
import EnumBlockFace from "../../util/EnumBlockFace.js";
import Vector3 from "../../util/Vector3.js";
import Vector4 from "../../util/Vector4.js";
import MetadataChunkBlock from "../../util/MetadataChunkBlock.js";
import Rope from "../../util/Rope.js";
import * as THREE from "../../../../../../libraries/three.module.js";
import ContainerFurnace from "../inventory/container/ContainerFurnace.js";
import ContainerFreezer from "../inventory/container/ContainerFreezer.js";
import ThawManager from "../freezing/ThawManager.js";
import BlockEntityRegistry from "./block/entity/BlockEntityRegistry.js";
import {BiomeRegistry} from "./biome/BiomeRegistry.js";
import { seedTextToLong } from "./generator/SeedUtil.js";
import WorldGenerator from "./generator/WorldGenerator.js";
import IslandsWorldGenerator from "./generator/IslandsWorldGenerator.js";
import { applyQueuedTerrain } from "./generator/JsonTerrain.js";
import { tickVillageMutts } from "./VillageMutts.js";
import { WEATHER_CLEAR, WEATHER_RAIN, WEATHER_THUNDER } from "../../util/WeatherConstants.js";
import { VOID_FLOOR_Y } from "../../util/VoidConstants.js";

export default class World {

    static TOTAL_HEIGHT = ChunkSection.SIZE * 16; 

    static COLLISION_EPSILON = 0.001;
    static LOCAL_ENTITY_ID_START = 0x40000000;

    constructor(minecraft) {
        this.minecraft = minecraft;

        this.entities = [];
        this.nextEntityId = World.LOCAL_ENTITY_ID_START;

        this.ticks = 0;

        this.group = new THREE.Object3D();
        this.group.matrixAutoUpdate = false;

        this.lightUpdateQueue = [];
        this.chunkProvider = null;

        this.time = 0;
        this.worldType = "normal";

        this.weather = WEATHER_CLEAR;
        this.rainStrength = 0;
        this.thunderStrength = 0;
        this.lightningFlash = 0;
        this.lastRainSoundStrength = 0;
        this.caveSoundTimer = null;
        this.spawn = new Vector3(0, 0, 0);

        this.blockTickQueue = [];
        this.scheduledBlockTicks = new Map();
        this.blockAnimations = [];

        this.neighborUpdateQueue = [];
        this.processingNeighborUpdates = false;

        this.blockEntities = new Map();

        this.recentPlayerPlacements = new Map();

        this.paintTints = new Map();
        this.dimension = 0;

        this.biomeSource = null;
        this.biomeSourceKey = null;

        this.ropes = new Map();
        this.ropeVersion = 0;

        this.offGridField = null;
        this.extraOffGridFields = [];
        this.rayTraceOffGridField = null;

        this.rayTraceFieldCell = false;

        this.lightUpdateInterval = null;

        this.lastPlayerX = null;
        this.lastPlayerY = null;
        this.lastPlayerZ = null;
        this.dynamicLightUpdateInterval = null;

        const textureLoader = new THREE.TextureLoader();
        this.cloudTexture = textureLoader.load('src/resources/terrain/clouds.png', (texture) => {
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.RepeatWrapping;
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
            texture.repeat.set(0.7, 0.7);
            if (this.minecraft.settings.clouds === 'fancy') this.buildFancyClouds(texture.image);
        });

        const cloudPlaneSize = 4096;
        const planeGeometry = new THREE.PlaneGeometry(cloudPlaneSize, cloudPlaneSize);
        
        const cloudMaterial = new THREE.MeshBasicMaterial({
            map: this.cloudTexture,
            transparent: true,
            depthTest: true,
            depthWrite: true,
            alphaTest: 0.5,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
            side: THREE.DoubleSide
        });

        this.clouds = new THREE.Mesh(planeGeometry, cloudMaterial);
        this.clouds.rotation.x = -Math.PI / 2;
        this.clouds.position.y = 192.01;
        this.group.add(this.clouds);
        this.cloudOffset = 0;
        this.setCloudMode(this.minecraft.settings.clouds ?? 'fast');

        let scope = this;
        this.lightUpdateInterval = setInterval(function () {
            const deadline = performance.now() + 8;
            while (scope.lightUpdateQueue.length > 0 && performance.now() < deadline) {
                const update = scope.lightUpdateQueue[0];
                if (update.updateBlockLightning(scope, 8000)) {
                    scope.lightUpdateQueue.shift();
                } else {
                    break;
                }
            }
        }, 50);

        this.dynamicLightUpdateInterval = setInterval(function () {
            if (scope.minecraft.settings.dynamicLights && scope.minecraft.player) {
                scope.updateDynamicLighting();
            }
        }, 500);
    }

    getSeed() {
        if (!this.chunkProvider) return 0;
        if (this.chunkProvider.generator) return this.chunkProvider.generator.seed;
        if (this.chunkProvider.seed) return this.chunkProvider.seed;
        return 0;
    }

    cleanup() {
        if (this.lightUpdateInterval !== null) {
            clearInterval(this.lightUpdateInterval);
            this.lightUpdateInterval = null;
        }

        if (this.dynamicLightUpdateInterval !== null) {
            clearInterval(this.dynamicLightUpdateInterval);
            this.dynamicLightUpdateInterval = null;
        }

        this.minecraft.soundManager?.setRainStrength?.(0);
    }

    setChunkProvider(chunkProvider) {
        this.chunkProvider = chunkProvider;
    }

    onTick() {
        this.ticks++;

        for (let i = 0; i < this.entities.length; i++) {
            this.entities[i].onUpdate();
        }

        this.processBlockTicks();

        for (const field of this.getOffGridFields()) {
            if (field.cells.size > 0) {
                field.tickBlocks();
            }
        }

        BearingDrive.tickWorld(this);

        tickSignalNetwork(this);

        this.tickBlockEntities();

        if (this.blockInventories) {
            // Furnaces are ticked by the server, which sends the authoritative
            // inventory state. Only the freezer is ticked on the client.
            for (const [key, inv] of this.blockInventories) {
                if (key.startsWith("freezer:")) {
                    const parts = key.split(":");
                    if (parts.length === 4) {
                        const pos = { x: parseInt(parts[1]), y: parseInt(parts[2]), z: parseInt(parts[3]) };
                        ContainerFreezer.tickFreezer(inv, pos, this, this.minecraft?.player);
                    }
                }
            }
        }

        ThawManager.tick(this);

        tickVillageMutts(this);

        let lightLevel = this.calculateSkylightSubtracted(1.0);
        if (lightLevel !== this.skylightSubtracted) {
            this.skylightSubtracted = lightLevel;

            this.minecraft.worldRenderer.rebuildAll();
        }

        this.updateClouds();
        this.tickWeather();
        this.tickCaveSounds();

        if (this.worldType !== "hellish") {
            this.time++;
        }

        if (this.chunkProvider !== null && typeof this.chunkProvider.updateTerrainChunks === "function") {
            applyQueuedTerrain(this);

            const player = this.minecraft !== null ? this.minecraft.player : null;
            if (player) {
                this.chunkProvider.updateTerrainChunks(player.x, player.z);
            }
        }
    }

    updateClouds() {
        if (this.worldType === "hellish") {
            if (this.clouds) this.clouds.visible = false;
            if (this.fancyClouds) this.fancyClouds.visible = false;
            return;
        }

        const player = this.minecraft.player;
        if (player && Number.isFinite(player.x) && Number.isFinite(player.z)) {
            this.clouds.position.x = player.x;
            this.clouds.position.z = player.z;
            this.cloudTexture.offset.x = player.x * 0.0001 + this.cloudOffset;
            this.cloudTexture.offset.y = -player.z * 0.0001;
            if (this.fancyClouds) {
                const period = 256 * 12;
                this.fancyClouds.position.x = Math.round(player.x / period) * period + this.cloudOffset * 3000;
                this.fancyClouds.position.z = Math.round(player.z / period) * period;
            }
        }

        this.cloudOffset += 0.00001;

        const skyDarken = this.calculateSkylightSubtracted(1.0);
        const daylight = 1 - Math.min(11, skyDarken) / 11;
        const weatherDarkness = Math.min(0.6, this.rainStrength * 0.45 + this.thunderStrength * 0.15);
        const brightness = Math.max(0.05, (0.12 + 0.88 * Math.pow(daylight, 1.7)) * (1 - weatherDarkness));
        this.clouds.material.color.setRGB(brightness, brightness, brightness);
        if (this.fancyClouds) this.fancyClouds.material.color.setRGB(brightness, brightness, brightness);
    }

    setWeather(state) {
        const next = Math.max(0, Math.min(2, Number(state) | 0));
        if (next === this.weather) {
            return;
        }

        const wasThundering = this.weather === WEATHER_THUNDER;
        this.weather = next;

        if (next === WEATHER_THUNDER && !wasThundering && this.worldType !== "hellish") {
            this.lightningFlash = 1.0;
            this.minecraft.soundManager?.playThunder?.(0.8);
        }
    }

    tickWeather() {
        const hellish = this.worldType === "hellish";
        const targetRain = !hellish && this.weather >= WEATHER_RAIN ? 1 : 0;
        const targetThunder = !hellish && this.weather === WEATHER_THUNDER ? 1 : 0;

        this.rainStrength += (targetRain - this.rainStrength) * 0.025;
        this.thunderStrength += (targetThunder - this.thunderStrength) * 0.02;

        if (this.rainStrength < 0.001) this.rainStrength = 0;
        if (this.thunderStrength < 0.001) this.thunderStrength = 0;

        this.lightningFlash = hellish ? 0 : Math.max(0, this.lightningFlash - 0.08);

        if (this.thunderStrength > 0.5 && this.lightningFlash <= 0 && Math.random() < 0.006) {
            this.lightningFlash = 1.0;
            this.minecraft.soundManager?.playThunder?.(0.6 + Math.random() * 0.4);
        }

        const rainVolume = hellish ? 0 : this.rainStrength;
        if (Math.abs(rainVolume - this.lastRainSoundStrength) > 0.02) {
            this.lastRainSoundStrength = rainVolume;
            this.minecraft.soundManager?.setRainStrength?.(rainVolume);
        }
    }

    tickCaveSounds() {
        const player = this.minecraft ? this.minecraft.player : null;
        const soundManager = this.minecraft ? this.minecraft.soundManager : null;
        if (!player || !soundManager) {
            return;
        }

        if (this.caveSoundTimer === null) {
            this.caveSoundTimer = this.nextCaveSoundDelay();
        }

        if (this.caveSoundTimer > 0) {
            this.caveSoundTimer--;
            return;
        }

        if (!this.isCaveAt(player.x, player.y, player.z)) {
            this.caveSoundTimer = 100;
            return;
        }

        this.caveSoundTimer = this.nextCaveSoundDelay();
        soundManager.playCaveSound(0.35 + Math.random() * 0.25);
    }

    nextCaveSoundDelay() {
        return 1200 + Math.floor(Math.random() * 3600);
    }

    isCaveAt(x, y, z) {
        return this.getSavedLightValue(EnumSkyBlock.SKY, Math.floor(x), Math.floor(y), Math.floor(z)) === 0;
    }

    setCloudMode(mode) {
        if (!['off', 'fast', 'fancy'].includes(mode)) mode = 'fast';
        this.minecraft.settings.clouds = mode;

        const hellish = this.worldType === "hellish";
        this.clouds.visible = mode === 'fast' && !hellish;
        if (this.fancyClouds) this.fancyClouds.visible = mode === 'fancy' && !hellish;
        else if (mode === 'fancy' && this.cloudTexture?.image) this.buildFancyClouds(this.cloudTexture.image);
        this.minecraft.settings.save?.();
    }

    buildFancyClouds(image) {
        if (!image || this.fancyClouds) return;
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        context.drawImage(image, 0, 0);
        const { data, width, height } = context.getImageData(0, 0, image.width, image.height);
        const occupied = new Uint8Array(width * height);
        for (let i = 0; i < occupied.length; i++) occupied[i] = data[i * 4 + 3] >= 128 ? 1 : 0;

        const positions = [];
        const cell = 12;
        const thickness = 4;
        const halfW = width * cell / 2;
        const halfH = height * cell / 2;
        const quad = (a, b, c, d) => positions.push(...a, ...b, ...c, ...a, ...c, ...d);
        const has = (x, z) => x >= 0 && z >= 0 && x < width && z < height && occupied[z * width + x] !== 0;
        for (let z = 0; z < height; z++) {
            for (let x = 0; x < width; x++) {
                if (!has(x, z)) continue;
                const x0 = x * cell - halfW, x1 = x0 + cell;
                const z0 = z * cell - halfH, z1 = z0 + cell;
                quad([x0, thickness, z0], [x1, thickness, z0], [x1, thickness, z1], [x0, thickness, z1]);
                quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0]);
                if (!has(x, z - 1)) quad([x0, 0, z0], [x1, 0, z0], [x1, thickness, z0], [x0, thickness, z0]);
                if (!has(x, z + 1)) quad([x1, 0, z1], [x0, 0, z1], [x0, thickness, z1], [x1, thickness, z1]);
                if (!has(x - 1, z)) quad([x0, 0, z1], [x0, 0, z0], [x0, thickness, z0], [x0, thickness, z1]);
                if (!has(x + 1, z)) quad([x1, 0, z0], [x1, 0, z1], [x1, thickness, z1], [x1, thickness, z0]);
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.computeVertexNormals();
        const material = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.82,
            depthWrite: true,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
            side: THREE.DoubleSide
        });
        this.fancyClouds = new THREE.Mesh(geometry, material);
        this.fancyClouds.position.y = this.getCloudY();
        this.fancyClouds.visible = this.minecraft.settings.clouds === 'fancy' && this.worldType !== "hellish";
        this.group.add(this.fancyClouds);
        // Sorting is off, so transparent meshes draw in scene graph order. The
        // clouds are added async, after entities, which made them draw over
        // skin layers. Keep both cloud meshes before every entity group.
        const cloudsIndex = this.group.children.indexOf(this.clouds);
        if (cloudsIndex !== -1) {
            this.group.children.splice(this.group.children.indexOf(this.fancyClouds), 1);
            this.group.children.splice(cloudsIndex, 0, this.fancyClouds);
        }
        this.updateClouds();
    }

    scheduleBlockTick(x, y, z, delay) {
        if (this.minecraft && typeof this.minecraft.isSingleplayer === "function"
            && !this.minecraft.isSingleplayer()) {
            return;
        }

        let key = `${x},${y},${z}`;
        let tickTime = this.time + delay;
        this.scheduledBlockTicks.set(key, { x, y, z, tickTime });
    }

    processBlockTicks() {
        if (!this.minecraft.isSingleplayer()) {
            return;
        }
        
        for (let [key, tick] of this.scheduledBlockTicks) {
            if (this.time >= tick.tickTime) {
                this.scheduledBlockTicks.delete(key);
                this.tickBlock(tick.x, tick.y, tick.z);
            }
        }
    }

    animateBlockMove(x, y, z, toX, toY, toZ, duration = 150, options = {}) {
        if (options.fromServer !== true
            && this.minecraft && typeof this.minecraft.isSingleplayer === "function"
            && !this.minecraft.isSingleplayer()) {
            return false;
        }

        if (y < 0 || y >= World.TOTAL_HEIGHT) return false;
        if (toY < 0 || toY >= World.TOTAL_HEIGHT) return false;
        if (this.chunkProvider === null) return false;
        if (!this.chunkExists(x >> 4, z >> 4) || !this.chunkExists(toX >> 4, toZ >> 4)) return false;

        const blockId = options.blockId !== undefined ? options.blockId : this.getBlockAt(x, y, z);
        if (!blockId) return false;

        const destinationId = this.getBlockAt(toX, toY, toZ);
        if (destinationId !== 0) {
            const destinationBlock = Block.getById(destinationId);
            const canReplace = options.allowNonSolid === true
                && destinationBlock !== null
                && !destinationBlock.isSolid();
            if (!canReplace) return false;
        }

        for (const animation of this.blockAnimations) {
            if (animation.toX === toX && animation.toY === toY && animation.toZ === toZ) return false;
            if (animation.toX === x && animation.toY === y && animation.toZ === z) return false;
        }

        const data = options.data !== undefined ? options.data : (this.getBlockDataAt(x, y, z) || 0);
        this.setBlockAt(x, y, z, 0, 0);

        this.blockAnimations.push({
            blockId: blockId,
            data: data,
            fromX: x,
            fromY: y,
            fromZ: z,
            toX: toX,
            toY: toY,
            toZ: toZ,
            startTime: typeof performance !== "undefined" && typeof performance.now === "function"
                ? performance.now()
                : Date.now(),
            duration: duration
        });

        return true;
    }

    finishBlockAnimation(animation) {
        const index = this.blockAnimations.indexOf(animation);
        if (index !== -1) {
            this.blockAnimations.splice(index, 1);
        }

        if (this.chunkProvider === null) return;
        if (!this.chunkExists(animation.toX >> 4, animation.toZ >> 4)) return;

        if (this.getBlockAt(animation.toX, animation.toY, animation.toZ) === 0) {
            this.setBlockAt(animation.toX, animation.toY, animation.toZ, animation.blockId, animation.data);

            this.scheduleBlockTick(animation.toX, animation.toY, animation.toZ, 0);
        } else if (this.chunkExists(animation.fromX >> 4, animation.fromZ >> 4)
            && this.getBlockAt(animation.fromX, animation.fromY, animation.fromZ) === 0) {
            this.setBlockAt(animation.fromX, animation.fromY, animation.fromZ, animation.blockId, animation.data);
        }
    }

    getCollisionBoxes(region, includeOffGrid = true) {
        let boundingBoxList = [];

        let minX = MathHelper.floor(region.minX);
        let maxX = MathHelper.floor(region.maxX + 1.0);
        let minY = MathHelper.floor(region.minY);
        let maxY = MathHelper.floor(region.maxY + 2.0);
        let minZ = MathHelper.floor(region.minZ);
        let maxZ = MathHelper.floor(region.maxZ + 1.0);

        for (let x = minX; x < maxX; x++) {
            for (let y = minY; y < maxY; y++) {
                for (let z = minZ; z < maxZ; z++) {
                    let collisionBoxes = this.getBlockCollisionBoxesAt(x, y, z);
                    if (collisionBoxes.length > 0) {
                        boundingBoxList.push(...collisionBoxes);
                    }
                }
            }
        }

        if (includeOffGrid) {
            for (const field of this.getOffGridFields()) {
                if (field.cells.size > 0) {
                    field.addCollisionBoxes(region, boundingBoxList);
                }
            }
        }

        return boundingBoxList;
    }

    getBlockCollisionBoxesAt(x, y, z, query = null) {
        if (this.getOffGridFieldAt(x, y, z) !== null) {
            return [];
        }

        let typeId = this.getBlockAt(x, y, z);
        if (typeId === 0) {
            return [];
        }

        let block = Block.getById(typeId);
        if (block === null) {
            return [];
        }

        if (block.multipart && block.usesMultipartShape()) {
            let multipart = block.getMultipart(this, x, y, z);
            if (Array.isArray(multipart) && multipart.length > 0) {
                return multipart.map((part) => {
                    let bbox = Block.getPartBoundingBox(part);
                    if (!bbox) {
                        return null;
                    }

                    let bb = new BoundingBox(
                        x + bbox.minX,
                        y + bbox.minY,
                        z + bbox.minZ,
                        x + bbox.maxX,
                        y + bbox.maxY,
                        z + bbox.maxZ
                    );
                    bb.epsilon = World.COLLISION_EPSILON;
                    return bb;
                }).filter((box) => box !== null);
            }
        }

        if (block.isLiquid()) {
            return [];
        }

        let collisionBb = block.getCollisionBoundingBoxFor(this, x, y, z, query);
        if (collisionBb) {
            let bb = new BoundingBox(
                x + collisionBb.minX,
                y + collisionBb.minY,
                z + collisionBb.minZ,
                x + collisionBb.maxX,
                y + collisionBb.maxY,
                z + collisionBb.maxZ
            );
            bb.epsilon = World.COLLISION_EPSILON;
            return [bb];
        }

        if (block.isSolid()) {
            let bb = new BoundingBox(x, y, z, x + 1, y + 1, z + 1);
            bb.epsilon = World.COLLISION_EPSILON;
            return [bb];
        }

        if (this.isHalfBlockAt(x, y, z)) {
            let bb = new BoundingBox(x, y, z, x + 1, y + 0.5, z + 1);
            bb.epsilon = World.COLLISION_EPSILON;
            return [bb];
        }

        return [];
    }

    isSolidBlockAt(x, y, z) {
        let typeId = this.getBlockAt(x, y, z);
        if (typeId === 0) {
            return false;
        }

        let block = Block.getById(typeId);
        return block !== null && !block.multipart && block.isSolid();
    }

    isHalfBlockAt(x, y, z) {
        let typeId = this.getBlockAt(x, y, z);
        if (typeId === 0) {
            return false;
        }

        let block = Block.getById(typeId);
        return block !== null && block.isHalf(this, x, y, z);
    }

    tickBlock(x, y, z) {
        let typeId = this.getBlockAt(x, y, z);
        if (typeId === 0) return;

        let block = Block.getById(typeId);
        if (block && block.onBlockTick) {
            block.onBlockTick(this, x, y, z);
        }
    }

    getChunkAt(x, z) {
        return this.chunkProvider.getChunkAt(x, z);
    }

    getChunkAtBlock(x, y, z) {
        const chunk = this.getChunkAt(x >> 4, z >> 4);
        if (!chunk) {
            return null;
        }

        const sectionY = y >> 4;
        if (sectionY < 0 || sectionY >= World.TOTAL_HEIGHT / ChunkSection.SIZE) {
            return null;
        }

        return chunk.getSection(sectionY);
    }

    getCollisionBoxes(region, includeOffGrid = true, context = null) {
        let boundingBoxList = [];

        let minX = MathHelper.floor(region.minX);
        let maxX = MathHelper.floor(region.maxX + 1.0);
        let minY = MathHelper.floor(region.minY);
        let maxY = MathHelper.floor(region.maxY + 1.0);
        let minZ = MathHelper.floor(region.minZ);
        let maxZ = MathHelper.floor(region.maxZ + 1.0);

        let query = {
            region: region,
            downward: context !== null && context !== undefined && context.downward === true,
            sneaking: context !== null && context !== undefined && context.sneaking === true
        };

        for (let x = minX; x < maxX; x++) {
            for (let y = minY; y < maxY; y++) {
                for (let z = minZ; z < maxZ; z++) {
                    let collisionBoxes = this.getBlockCollisionBoxesAt(x, y, z, query);
                    if (collisionBoxes.length > 0) {
                        boundingBoxList.push(...collisionBoxes);
                    }
                }
            }
        }

        if (includeOffGrid) {
            const ignoreField = context !== null && context !== undefined
                ? context.ignoreOffGridField
                : undefined;

            for (const field of this.getOffGridFields()) {
                if (field === ignoreField) {
                    continue;
                }
                if (field.cells.size > 0) {
                    field.addCollisionBoxes(region, boundingBoxList);
                }
            }
        }

        if (region.minY < VOID_FLOOR_Y) {
            boundingBoxList.push(new BoundingBox(
                region.minX, VOID_FLOOR_Y - 1.0, region.minZ,
                region.maxX, VOID_FLOOR_Y, region.maxZ
            ));
        }

        return boundingBoxList;
    }

    updateLights() {
        const deadline = performance.now() + 6;
        while (this.lightUpdateQueue.length > 0 && performance.now() < deadline) {
            const update = this.lightUpdateQueue[0];
            if (update.updateBlockLightning(this, 4000)) {
                this.lightUpdateQueue.shift();
            } else {
                break;
            }
        }
        return this.lightUpdateQueue.length > 0;
    }

    updateLight(sourceType, x1, y1, z1, x2, y2, z2, notifyNeighbor = true) {
        let centerX = (x2 + x1) / 2;
        let centerZ = (z2 + z1) / 2;

        if (!this.blockExists(centerX, 64, centerZ)) {
            return;
        }

        let size = this.lightUpdateQueue.length;

        if (notifyNeighbor) {
            let max = 4;
            if (max > size) {
                max = size;
            }
            for (let i = 0; i < max; i++) {
                let meta = this.lightUpdateQueue[(this.lightUpdateQueue.length - i - 1)];
                if (meta.type === sourceType && meta.isOutsideOf(x1, y1, z1, x2, y2, z2)) {
                    return;
                }
            }
        }

        let centerChunk = this.getChunkAt(centerX >> 4, centerZ >> 4);
        if (!centerChunk.loaded) {
            return;
        }

        let section1 = this.getChunkSectionAt(x1 >> 4, y1 >> 4, z1 >> 4);
        let section2 = this.getChunkSectionAt(x2 >> 4, y2 >> 4, z2 >> 4);
        if (section1 === section2 && section1.isEmpty()) {
            return;
        }

        if (this.lightUpdateQueue.length < 9999) {
            this.lightUpdateQueue.push(new MetadataChunkBlock(sourceType, x1, y1, z1, x2, y2, z2));
        }

        if (this.lightUpdateQueue.length > 10000) {
            this.lightUpdateQueue = [];
        }
    }

    updateChunkSkyLight(chunk) {
        if (!chunk || !chunk.loaded) return;

        const worldX = chunk.x * ChunkSection.SIZE;
        const worldZ = chunk.z * ChunkSection.SIZE;

        for (let lx = 0; lx < ChunkSection.SIZE; lx++) {
            for (let lz = 0; lz < ChunkSection.SIZE; lz++) {
                const height = chunk.getHeightAt(lx, lz);
                let light = 15;
                for (let y = World.TOTAL_HEIGHT - 1; y >= 0; y--) {
                    if (y < height) {
                        const typeId = this.getBlockAt(worldX + lx, y, worldZ + lz);
                        const block = Block.getById(typeId);
                        let opacity = block === null || typeId === 0 ? 0 : Math.round(block.getOpacity(this, worldX + lx, y, worldZ + lz, block) * 255);
                        if (opacity === 0) {
                            opacity = 1;
                        }
                        light -= opacity;
                        if (light < 0) {
                            light = 0;
                        }
                    } else {
                        light = 15;
                    }
                    if (light !== this.getSavedLightValue(EnumSkyBlock.SKY, worldX + lx, y, worldZ + lz)) {
                        chunk.getSection(y >> 4).setLightAt(EnumSkyBlock.SKY, lx, y & 15, lz, light);
                    }
                }
            }
        }
    }

    resetChunkBlockLight(chunk) {
        const sectionCount = World.TOTAL_HEIGHT / ChunkSection.SIZE;
        for (let layer = 0; layer < sectionCount; layer++) {
            const section = chunk.getSection(layer);
            for (let k = 0; k < ChunkSection.SIZE * ChunkSection.SIZE * ChunkSection.SIZE; k++) {
                section.setLightAt(EnumSkyBlock.BLOCK, k & 15, (k >> 8) & 15, (k >> 4) & 15, 0);
            }
        }
    }

    updateChunkLight(chunk) {
        if (!chunk || !chunk.loaded) return;

        this.updateChunkSkyLight(chunk);
        this.resetChunkBlockLight(chunk);

        this.queueChunkLight(chunk);
    }

    queueChunkLight(chunk) {
        if (!chunk || !chunk.loaded) return;

        const x1 = chunk.x * ChunkSection.SIZE;
        const z1 = chunk.z * ChunkSection.SIZE;
        if (this.worldType !== "hellish") {
            this.updateLight(EnumSkyBlock.SKY, x1, 0, z1, x1 + ChunkSection.SIZE - 1, World.TOTAL_HEIGHT - 1, z1 + ChunkSection.SIZE - 1);
        }
        this.updateLight(EnumSkyBlock.BLOCK, x1, 0, z1, x1 + ChunkSection.SIZE - 1, World.TOTAL_HEIGHT - 1, z1 + ChunkSection.SIZE - 1);
    }

    relightChunk(chunk) {
        if (!chunk) return;

        const size = ChunkSection.SIZE;
        const x1 = chunk.x * size;
        const z1 = chunk.z * size;

        for (let lx = 0; lx < size; lx++) {
            for (let lz = 0; lz < size; lz++) {
                const height = chunk.getHeightAt(lx, lz);
                for (let y = 0; y < World.TOTAL_HEIGHT; y++) {
                    const section = chunk.getSection(y >> 4);
                    if (section === null) continue;
                    section.setLightAt(EnumSkyBlock.SKY, lx, y & 15, lz, y >= height ? 15 : 0);
                }
            }
        }

        const skyUpdate = new MetadataChunkBlock(EnumSkyBlock.SKY,
            x1, 0, z1, x1 + size - 1, World.TOTAL_HEIGHT - 1, z1 + size - 1);
        skyUpdate.updateBlockLightning(this, 400000);

        const blockUpdate = new MetadataChunkBlock(EnumSkyBlock.BLOCK,
            x1, 0, z1, x1 + size - 1, World.TOTAL_HEIGHT - 1, z1 + size - 1);
        blockUpdate.updateBlockLightning(this, 400000);

        chunk.setModifiedAllSections();
    }

    blockExists(x, y, z) {
        if (y < 0 || y >= World.TOTAL_HEIGHT) {
            return false;
        } else {
            return this.chunkExists(x >> 4, z >> 4);
        }
    }

    chunkExists(chunkX, chunkZ) {
        return this.chunkProvider !== null && this.chunkProvider.chunkExists(chunkX, chunkZ);
    }

    chunkReady(chunkX, chunkZ) {
        if (this.chunkProvider === null) {
            return false;
        }
        if (typeof this.chunkProvider.isChunkReady === "function") {
            return this.chunkProvider.isChunkReady(chunkX, chunkZ);
        }
        return this.chunkExists(chunkX, chunkZ);
    }

    getHeightAt(x, z) {
        if (!this.chunkExists(x >> 4, z >> 4)) {
            return 0;
        }
        return this.getChunkAt(x >> 4, z >> 4).getHeightAt(x & 15, z & 15);
    }

    getHighestBlockAt(x, z) {
        if (!this.chunkExists(x >> 4, z >> 4)) {
            return 0;
        }
        return this.getChunkAt(x >> 4, z >> 4).getHighestBlockAt(x & 15, z & 15);
    }

    isHighestBlock(x, y, z) {
        let chunk = this.getChunkAt(x >> 4, z >> 4)
        return chunk.isHighestBlock(x & 15, y, z & 15);
    }

    isAboveGround(x, y, z) {
        let chunk = this.getChunkAt(x >> 4, z >> 4)
        return chunk.isAboveGround(x & 15, y, z & 15);
    }

    getSavedLightValue(sourceType, x, y, z) {
        if (!this.blockExists(x, y, z)) {
            return 15;
        }

        let section = this.getChunkSectionAt(x >> 4, y >> 4, z >> 4)
        return section.getLightAt(sourceType, x & 15, y & 15, z & 15);
    }

    setLightAt(sourceType, x, y, z, lightLevel) {
        if (!this.blockExists(x, y, z)) {
            return;
        }

        let section = this.getChunkSectionAt(x >> 4, y >> 4, z >> 4);
        if (!section) {
            return;
        }

        if (section.getLightAt(sourceType, x & 15, y & 15, z & 15) === lightLevel) {
            return;
        }

        section.setLightAt(sourceType, x & 15, y & 15, z & 15, lightLevel);

        const lx = x & 15;
        const ly = y & 15;
        const lz = z & 15;
        if (lx === 0 || lx === 15 || ly === 0 || ly === 15 || lz === 0 || lz === 15) {
            this.setModified(x - 1, y - 1, z - 1, x + 1, y + 1, z + 1);
        }
    }

    isSolidBlockAt(x, y, z) {
        let typeId = this.getBlockAt(x, y, z);
        if (typeId === 0) {
            return false;
        }

        let block = Block.getById(typeId);
        return block !== null && block.isSolid();
    }

    isTranslucentBlockAt(x, y, z) {
        let typeId = this.getBlockAt(x, y, z);
        return typeId === 0 || Block.getById(typeId).isTranslucent();
    }

    recordPlayerPlacement(x, y, z, typeId) {
        const key = x + "," + y + "," + z;
        this.recentPlayerPlacements.set(key, { x, y, z, typeId, ticks: this.ticks });
        if (this.recentPlayerPlacements.size > 256) {
            const cutoff = this.ticks - 1200;
            for (const [entryKey, entry] of this.recentPlayerPlacements) {
                if (entry.ticks < cutoff || this.recentPlayerPlacements.size <= 256) {
                    this.recentPlayerPlacements.delete(entryKey);
                }
            }
        }
    }

    isRecentPlayerPlacement(x, y, z) {
        const entry = this.recentPlayerPlacements.get(x + "," + y + "," + z);
        if (!entry) {
            return false;
        }
        if (this.ticks - entry.ticks > 1200 || this.getBlockAt(x, y, z) !== entry.typeId) {
            this.recentPlayerPlacements.delete(x + "," + y + "," + z);
            return false;
        }
        return true;
    }

    setBlockAt(x, y, z, type, data = 0) {
        if (y < 0 || y >= World.TOTAL_HEIGHT) {
            return;
        }

        let oldTypeId = this.getBlockAt(x, y, z);
        let oldBlock = Block.getById(oldTypeId);

        const coveringField = this.getOffGridFieldAt(x, y, z);
        if (coveringField !== null) {
            coveringField.applyWrite(x, y, z, type, data);
            return;
        }

        let chunk = this.getChunkAt(x >> 4, z >> 4);
        chunk.setBlockAt(x & 15, y, z & 15, type, data);

        if (oldTypeId !== type || type === 0) {
            this.removeBlockEntity(x, y, z);
            this.paintTints.delete(World.paintTintKey(this.dimension, x, y, z));
        }

        if (oldBlock && oldBlock.onBlockRemoved && (type === 0 || oldTypeId !== type)) {
            oldBlock.onBlockRemoved(this, x, y, z);
        }

        if (type !== 0 && type !== oldTypeId) {
            let newBlock = Block.getById(type);
            if (newBlock) {
                if (newBlock.onBlockPlaced) {
                    newBlock.onBlockPlaced(this, x, y, z, null);
                }
                if (newBlock.hasBlockEntity && newBlock.hasBlockEntity()) {
                    let entity = newBlock.createBlockEntity(this, x, y, z);
                    if (entity) {
                        if (typeof entity.readFromBlockData === "function") {
                            entity.readFromBlockData(this.getBlockDataAt(x, y, z));
                        }
                        this.setBlockEntity(x, y, z, entity);
                        if (typeof newBlock.onBlockEntityLoaded === "function") {
                            newBlock.onBlockEntityLoaded(this, x, y, z, entity);
                        }
                    }
                }

                if (typeof newBlock.onBlockAdded === "function") {
                    try {
                        newBlock.onBlockAdded(this, x, y, z);
                    } catch (e) {
                        console.error(`onBlockAdded error at ${x},${y},${z}:`, e);
                    }
                }
            }

            this.notifyNeighborBlockChange(x, y, z);
        }

        if (type === 0) {
            this.scheduleNeighborTicks(x, y, z);
            this.notifyNeighborBlockChange(x, y, z);
        }

        this.onBlockChanged(x, y, z);
    }

    setBlockAtNoEvents(x, y, z, type, data = 0) {
        if (y < 0 || y >= World.TOTAL_HEIGHT) {
            return;
        }

        let chunk = this.getChunkAt(x >> 4, z >> 4);
        if (!chunk) {
            return;
        }

        let prevTypeId = this.getBlockAt(x, y, z);
        let prevData = this.getBlockDataAt(x, y, z);
        if (prevTypeId === type && prevData === data) {
            return;
        }

        let section = chunk.getSection(y >> 4);
        section.setBlockAt(x & 15, y & 15, z & 15, type, data);

        if (type !== 0 && type === prevTypeId && prevData !== data) {
            const changedBlock = Block.getById(type);
            if (changedBlock && typeof changedBlock.onBlockDataChanged === "function") {
                changedBlock.onBlockDataChanged(this, x, y, z, data);
            }
        }

        if (prevTypeId !== type || type === 0) {
            this.removeBlockEntity(x, y, z);
            this.paintTints.delete(World.paintTintKey(this.dimension, x, y, z));
        }
        if (type !== 0 && type !== prevTypeId) {
            let newBlock = Block.getById(type);
            if (newBlock && newBlock.hasBlockEntity && newBlock.hasBlockEntity()) {
                let entity = newBlock.createBlockEntity(this, x, y, z);
                if (entity) {
                    if (typeof entity.readFromBlockData === "function") {
                        entity.readFromBlockData(this.getBlockDataAt(x, y, z));
                    }
                    this.setBlockEntity(x, y, z, entity);
                }
            }
        }

        chunk.updateHeightForBlockChange(x & 15, y, z & 15, type);

        this.updateLight(EnumSkyBlock.SKY, x, y, z, x, y, z);
        this.updateLight(EnumSkyBlock.BLOCK, x, y, z, x, y, z);

        this.onBlockChanged(x, y, z);
    }

    static blockEntityKey(x, y, z) {
        return `${x},${y},${z}`;
    }

    getBlockEntity(x, y, z) {
        return this.blockEntities.get(World.blockEntityKey(x, y, z)) || null;
    }

    setBlockEntity(x, y, z, entity) {
        if (!entity) {
            this.removeBlockEntity(x, y, z);
            return;
        }
        entity.world = this;
        entity.setPosition(x, y, z);

        let chunk = this.chunkExists(x >> 4, z >> 4) ? this.getChunkAt(x >> 4, z >> 4) : null;
        if (chunk && typeof chunk.addBlockEntity === "function") {
            chunk.addBlockEntity(entity);
        }

        this.blockEntities.set(World.blockEntityKey(x, y, z), entity);
    }

    removeBlockEntity(x, y, z) {
        let key = World.blockEntityKey(x, y, z);
        let entity = this.blockEntities.get(key);
        if (!entity) return null;

        if (typeof entity.onClose === "function") {
            try { entity.onClose(); } catch (e) { console.warn("BlockEntity onClose error:", e); }
        }

        this.blockEntities.delete(key);

        let chunk = this.chunkExists(x >> 4, z >> 4) ? this.getChunkAt(x >> 4, z >> 4) : null;
        if (chunk && typeof chunk.removeBlockEntity === "function") {
            chunk.removeBlockEntity(entity);
        }
        return entity;
    }

    moveBlockEntity(fromX, fromY, fromZ, toX, toY, toZ) {
        let entity = this.removeBlockEntity(fromX, fromY, fromZ);
        if (entity) {
            entity.setPosition(toX, toY, toZ);
            this.setBlockEntity(toX, toY, toZ, entity);
        }
        return entity;
    }

    onBlockEntityChanged(entity) {
        if (!entity) return;
        let chunk = this.chunkExists(entity.x >> 4, entity.z >> 4)
            ? this.getChunkAt(entity.x >> 4, entity.z >> 4)
            : null;
        if (chunk) chunk.isModified = true;

        let typeId = this.getBlockAt(entity.x, entity.y, entity.z);
        let block = Block.getById(typeId);
        if (block && typeof block.onBlockEntityChanged === "function") {
            block.onBlockEntityChanged(this, entity.x, entity.y, entity.z, entity);
        }
    }

    tickBlockEntities() {
        if (this.blockEntities.size === 0) return;
        for (let entity of Array.from(this.blockEntities.values())) {
            if (entity.isClosed && entity.isClosed()) continue;
            if (typeof entity.update === "function") {
                try {
                    entity.update();
                } catch (e) {
                    console.warn("BlockEntity update error:", e);
                }
            }
        }
    }

    getBlockEntitiesInChunk(chunkX, chunkZ) {
        if (!this.chunkExists(chunkX, chunkZ)) return [];
        let chunk = this.getChunkAt(chunkX, chunkZ);
        return chunk && typeof chunk.getBlockEntities === "function"
            ? chunk.getBlockEntities()
            : [];
    }

    loadBlockEntities(chunk) {
        if (!chunk || !Array.isArray(chunk.blockEntities)) return;
        for (let entity of chunk.blockEntities) {
            entity.world = this;
            this.blockEntities.set(World.blockEntityKey(entity.x, entity.y, entity.z), entity);
        }
    }

    unloadBlockEntities(chunk) {
        if (!chunk || !Array.isArray(chunk.blockEntities)) return;
        for (let entity of chunk.blockEntities) {
            let key = World.blockEntityKey(entity.x, entity.y, entity.z);
            let current = this.blockEntities.get(key);
            if (current === entity) {
                if (typeof entity.onClose === "function") {
                    try { entity.onClose(); } catch (e) { console.warn(e); }
                }
                this.blockEntities.delete(key);
            }
        }
        chunk.blockEntities = [];
    }

    scheduleNeighborTicks(x, y, z) {
        let faces = [
            { x: 1, y: 0, z: 0 },
            { x: -1, y: 0, z: 0 },
            { x: 0, y: 0, z: 1 },
            { x: 0, y: 0, z: -1 },
            { x: 0, y: 1, z: 0 },
            { x: 0, y: -1, z: 0 }
        ];

        for (let face of faces) {
            let checkX = x + face.x;
            let checkY = y + face.y;
            let checkZ = z + face.z;

            let typeId = this.getBlockAt(checkX, checkY, checkZ);
            if (typeId !== 0) {
                let block = Block.getById(typeId);
                if (block && block.onBlockTick) {
                    this.scheduleBlockTick(checkX, checkY, checkZ, 1);
                }
            }
        }
    }

    notifyNeighborBlockChange(x, y, z) {
        this.neighborUpdateQueue.push([x, y, z]);
        if (this.processingNeighborUpdates) return;

        this.processingNeighborUpdates = true;
        try {
            const faces = [
                { x: 1, y: 0, z: 0 },
                { x: -1, y: 0, z: 0 },
                { x: 0, y: 0, z: 1 },
                { x: 0, y: 0, z: -1 },
                { x: 0, y: 1, z: 0 },
                { x: 0, y: -1, z: 0 }
            ];

            let steps = 0;
            while (this.neighborUpdateQueue.length > 0 && steps < 16384) {
                const [cx, cy, cz] = this.neighborUpdateQueue.pop();
                steps++;

                for (let face of faces) {
                    let checkX = cx + face.x;
                    let checkY = cy + face.y;
                    let checkZ = cz + face.z;

                    let typeId = this.getBlockAt(checkX, checkY, checkZ);
                    if (typeId === 0) continue;

                    let block = Block.getById(typeId);
                    if (block && typeof block.onNeighborBlockChange === "function") {
                        block.onNeighborBlockChange(this, checkX, checkY, checkZ);
                    }
                }
            }

            if (steps >= 16384) {
                console.warn("notifyNeighborBlockChange: propagation cascade capped after 16384 steps (oscillating redstone circuit?)");
            }
        } finally {
            this.neighborUpdateQueue = [];
            this.processingNeighborUpdates = false;
        }
    }

    setBlockDataAt(x, y, z, data) {
        const dataField = this.getOffGridFieldAt(x, y, z);
        if (dataField !== null) {
            dataField.applyWrite(x, y, z, dataField.getBlockAt(x, y, z), data);
            return;
        }

        this.getChunkAt(x >> 4, z >> 4).setBlockDataAt(x & 15, y, z & 15, data);

        let entity = this.getBlockEntity(x, y, z);
        if (entity && typeof entity.readFromBlockData === "function") {
            entity.readFromBlockData(data);
        }
    }

    getOffGridFields() {
        const fields = [];
        if (this.offGridField !== null) {
            fields.push(this.offGridField);
        }
        for (const field of this.extraOffGridFields) {
            if (field && field.cells.size > 0) {
                fields.push(field);
            }
        }
        return fields;
    }

    getOffGridFieldAt(x, y, z) {
        for (const field of this.getOffGridFields()) {
            if (field.isPosed()) continue;
            if (field.covers(x, y, z)) {
                return field;
            }
        }
        return null;
    }

    getBlockAt(x, y, z) {
        if (this.offGridField !== null || this.extraOffGridFields.length > 0) {
            for (const field of this.getOffGridFields()) {
                if (field.isPosed()) continue;
                const fieldTypeId = field.getBlockAt(x, y, z);
                if (fieldTypeId !== -1) return fieldTypeId;
            }
        }
        let chunkSection = this.getChunkAtBlock(x, y, z);
        return chunkSection == null ? 0 : chunkSection.getBlockAt(x & 15, y & 15, z & 15);
    }

    getBlockDataAt(x, y, z) {
        if (this.offGridField !== null || this.extraOffGridFields.length > 0) {
            for (const field of this.getOffGridFields()) {
                if (field.isPosed()) continue;
                const fieldData = field.getBlockDataAt(x, y, z);
                if (fieldData !== -1) return fieldData;
            }
        }
        let chunkSection = this.getChunkAtBlock(x, y, z);
        return chunkSection == null ? 0 : chunkSection.getBlockDataAt(x & 15, y & 15, z & 15);
    }

    getBlockAtFace(x, y, z, face) {
        return this.getBlockAt(x + face.x, y + face.y, z + face.z);
    }

    static paintTintKey(dimension, x, y, z) {
        return `${dimension},${x},${y},${z}`;
    }

    getBlockTintIndex(x, y, z, dimension = this.dimension) {
        const index = this.paintTints.get(World.paintTintKey(dimension, x, y, z));
        return index === undefined ? 0 : index;
    }

    getBlockTint(x, y, z) {
        if (this.paintTints.size === 0) {
            return 0xffffff;
        }
        const index = this.paintTints.get(World.paintTintKey(this.dimension, x, y, z));
        return index === undefined ? 0xffffff : PaintPalette.getColor(index);
    }

    setBlockTint(x, y, z, index, dimension = this.dimension) {
        if (index === undefined || index === null || PaintPalette.isUndyed(index)) {
            this.clearBlockTint(x, y, z, dimension);
            return;
        }

        const key = World.paintTintKey(dimension, x, y, z);
        if (this.paintTints.get(key) === index) {
            return;
        }

        this.paintTints.set(key, index);
        if (dimension === this.dimension) {
            this.onBlockChanged(x, y, z);
        }
    }

    clearBlockTint(x, y, z, dimension = this.dimension) {
        if (this.paintTints.delete(World.paintTintKey(dimension, x, y, z))
            && dimension === this.dimension) {
            this.onBlockChanged(x, y, z);
        }
    }

    setRopes(list) {
        this.ropes.clear();
        for (const entry of Array.isArray(list) ? list : []) {
            const rope = Rope.normalize(entry);
            if (rope !== null) {
                this.ropes.set(rope.id, rope);
            }
        }
        this.ropeVersion++;
    }

    addRope(entry) {
        const rope = Rope.normalize(entry);
        if (rope === null) {
            return false;
        }

        if (this.ropes.has(rope.id)) {
            return true;
        }

        this.ropes.set(rope.id, rope);
        this.ropeVersion++;
        return true;
    }

    removeRope(id) {
        if (!this.ropes.delete(String(id))) {
            return false;
        }

        this.ropeVersion++;
        return true;
    }

    getRopesAttachedTo(dimension, x, y, z) {
        const attached = [];
        for (const rope of this.ropes.values()) {
            if (rope.dimension !== dimension) continue;

            const first = rope.x1 === x && rope.y1 === y && rope.z1 === z;
            const second = rope.x2 === x && rope.y2 === y && rope.z2 === z;
            if (first || second) {
                attached.push(rope);
            }
        }
        return attached;
    }

    getChunkSectionAt(chunkX, layerY, chunkZ) {
        const chunk = this.getChunkAt(chunkX, chunkZ);
        if (!chunk) {
            return null;
        }

        if (layerY < 0 || layerY >= World.TOTAL_HEIGHT / ChunkSection.SIZE) {
            return null;
        }

        return chunk.getSection(layerY);
    }

    onBlockChanged(x, y, z) {
        this.setModified(x - 1, y - 1, z - 1, x + 1, y + 1, z + 1);

        if (!this.entities || this.entities.length === 0) {
            return;
        }

        for (const entity of this.entities) {
            if (entity && typeof entity.onBlockChanged === "function") {
                entity.onBlockChanged(x, y, z);
            }
        }
    }

    setModified(minX, minY, minZ, maxX, maxY, maxZ) {
        minX = minX >> 4;
        maxX = maxX >> 4;
        minY = minY >> 4;
        maxY = maxY >> 4;
        minZ = minZ >> 4;
        maxZ = maxZ >> 4;

        const maxSectionY = Math.max(0, Math.floor(World.TOTAL_HEIGHT / ChunkSection.SIZE) - 1);

        minY = Math.max(0, minY);
        maxY = Math.min(maxSectionY, maxY);

        for (let x = minX; x <= maxX; x++) {
            for (let y = minY; y <= maxY; y++) {
                for (let z = minZ; z <= maxZ; z++) {
                    if (this.chunkExists(x, z)) {
                        const section = this.getChunkSectionAt(x, y, z);
                        if (section) {
                            section.isModified = true;
                        }
                    }
                }
            }
        }
    }

    rayTraceBlocks(from, to, slab = false) {
        let best = this.traceWorldRay(from, to, slab);
        let bestDistance = best !== null && typeof best !== "number"
            ? from.squareDistanceTo(best.vector)
            : Infinity;

        for (const field of this.getOffGridFields()) {
            if (field.cells.size === 0 || !field.isPosed()) continue;

            const hit = field.rayTrace(from, to, slab);
            if (hit === null) continue;
            if (typeof hit === "number") return hit;

            const distance = from.squareDistanceTo(hit.vector);
            if (distance < bestDistance) {
                hit.fieldCell = true;
                hit.offGridField = field;
                best = hit;
                bestDistance = distance;
            }
        }

        return best;
    }

    getRayTraceBlockAt(x, y, z) {
        const field = this.getOffGridFieldAt(x, y, z);
        if (field !== null && field.cells.size > 0) {
            if (field.isPosed()) {
                this.rayTraceFieldCell = false;
                this.rayTraceOffGridField = null;
                return 0;
            }
            this.rayTraceFieldCell = true;
            this.rayTraceOffGridField = field;
            return field.getBlockAt(x, y, z);
        }
        this.rayTraceFieldCell = false;
        this.rayTraceOffGridField = null;
        return this.getBlockAt(x, y, z);
    }

   traceWorldRay(from, to, slab = false) {
        let toX = MathHelper.floor(to.x);
        let toY = MathHelper.floor(to.y);
        let toZ = MathHelper.floor(to.z);
    
        let x = MathHelper.floor(from.x);
        let y = MathHelper.floor(from.y);
        let z = MathHelper.floor(from.z);
    
        let blockId = this.getRayTraceBlockAt(x, y, z);
        let block = Block.getById(blockId);
    
        if (block != null && block.canInteract()) {
            let hit = block.collisionRayTrace(this, x, y, z, from, to);
            if (hit != null) {
                hit.fieldCell = this.rayTraceFieldCell;
                hit.offGridField = this.rayTraceFieldCell ? this.rayTraceOffGridField : null;
                if (slab) {
                    if (hit.face === EnumBlockFace.TOP) {
                        return 0;
                    }
                    if (hit.face === EnumBlockFace.BOTTOM) {
                        return 1;
                    }
                    if (from.y - y >= 0.5) {
                        return 1;
                    }
                }
                return hit;
            }
        }
    
        let lastHit = null;
    
        let counter = 200;
        while (counter-- >= 0) {
            if (x === toX && y === toY && z === toZ) {
                return lastHit;
            }
    
            let hitX = true;
            let hitY = true;
            let hitZ = true;
    
            let nearestX1 = 999.0;
            let nearestY1 = 999.0;
            let nearestZ1 = 999.0;
    
            if (toX > x) {
                nearestX1 = x + 1.0;
            } else if (toX < x) {
                nearestX1 = x;
            } else {
                hitX = false;
            }
    
            if (toY > y) {
                nearestY1 = y + 1.0;
            } else if (toY < y) {
                nearestY1 = y;
            } else {
                hitY = false;
            }
    
            if (toZ > z) {
                nearestZ1 = z + 1.0;
            } else if (toZ < z) {
                nearestZ1 = z;
            } else {
                hitZ = false;
            }
    
            let nearestX = 999.0;
            let nearestY = 999.0;
            let nearestZ = 999.0;
    
            let diffX = to.x - from.x;
            let diffY = to.y - from.y;
            let diffZ = to.z - from.z;
    
            if (hitX) {
                nearestX = (nearestX1 - from.x) / diffX;
            }
            if (hitY) {
                nearestY = (nearestY1 - from.y) / diffY;
            }
            if (hitZ) {
                nearestZ = (nearestZ1 - from.z) / diffZ;
            }
    
            if (nearestX === -0.0) {
                nearestX = -1.0E-4;
            }
            if (nearestY === -0.0) {
                nearestY = -1.0E-4;
            }
            if (nearestZ === -0.0) {
                nearestZ = -1.0E-4;
            }
    
            let face;
            if (nearestX < nearestY && nearestX < nearestZ) {
                face = toX > x ? EnumBlockFace.WEST : EnumBlockFace.EAST;
                from = new Vector3(nearestX1, from.y + diffY * nearestX, from.z + diffZ * nearestX);
            } else if (nearestY < nearestZ) {
                face = toY > y ? EnumBlockFace.BOTTOM : EnumBlockFace.TOP;
                from = new Vector3(from.x + diffX * nearestY, nearestY1, from.z + diffZ * nearestY);
            } else {
                face = toZ > z ? EnumBlockFace.NORTH : EnumBlockFace.SOUTH;
                from = new Vector3(from.x + diffX * nearestZ, from.y + diffY * nearestZ, nearestZ1);
            }
    
            x = MathHelper.floor(from.x) - (face === EnumBlockFace.EAST ? 1 : 0);
            y = MathHelper.floor(from.y) - (face === EnumBlockFace.TOP ? 1 : 0);
            z = MathHelper.floor(from.z) - (face === EnumBlockFace.SOUTH ? 1 : 0);
    
            blockId = this.getRayTraceBlockAt(x, y, z);
            block = Block.getById(blockId);

            if (blockId === 0) { 
                let blockBelowId = this.getRayTraceBlockAt(x, y - 1, z);
                
                if (blockBelowId !== 0) { 
                    let blockBelow = Block.getById(blockBelowId);
                    
                    if (blockBelow != null && blockBelow.boundingBox && blockBelow.boundingBox.maxY > 1.0) {
                        y -= 1; 
                        blockId = blockBelowId;
                    }
                }
            }
    
            if (block != null && block.canInteract()) {
                let hit = block.collisionRayTrace(this, x, y, z, from, to);
                if (hit != null) {
                    hit.fieldCell = this.rayTraceFieldCell;
                hit.offGridField = this.rayTraceFieldCell ? this.rayTraceOffGridField : null;
                    if (slab) {
                        if (hit.face === EnumBlockFace.TOP) {
                            return 0;
                        }
                        if (hit.face === EnumBlockFace.BOTTOM) {
                            return 1;
                        }
                        if (from.y - y >= 0.5) {
                            return 1;
                        }
                    }
                    return hit;
                }
            }
        }
    
        return lastHit;
    }

    getCelestialAngle(partialTicks) {
        if (this.minecraft?.creditsScene?.active) {
            return MathHelper.calculateCelestialAngle(13500, 0);
        }
        return MathHelper.calculateCelestialAngle(this.time, partialTicks);
    }

    getCloudY() {
        return this.worldType === "islands" ? 0.01 : 192.01;
    }

    setWorldType(worldType) {
        this.worldType = worldType || "normal";

        const hellish = this.worldType === "hellish";
        const cloudY = this.getCloudY();
        if (this.clouds) {
            this.clouds.position.y = cloudY;
            this.clouds.visible = !hellish && this.minecraft.settings.clouds === 'fast';
        }
        if (this.fancyClouds) {
            this.fancyClouds.position.y = cloudY;
            this.fancyClouds.visible = !hellish && this.minecraft.settings.clouds === 'fancy';
        }
    }

    setBiomeSource(seedText, worldType = this.worldType) {
        const seed = String(seedText ?? '').trim();
        const type = worldType || 'normal';
        const key = `${type}:${seed}`;
        if (this.biomeSourceKey === key) return;
        this.biomeSourceKey = key;
        this.biomeSource = null;
        if (seed.length === 0) return;

        try {
            const seedLong = seedTextToLong(seed);
            const stub = { seed: seedLong, getBlockAt: () => 0 };
            if (type === 'islands') {
                this.biomeSource = new IslandsWorldGenerator(stub, seedLong);
            } else if (type === 'normal' || type === 'amplified') {
                this.biomeSource = new WorldGenerator(stub, seedLong, type);
            }
        } catch (error) {
            this.biomeSource = null;
        }
    }

    ensureChunkBiomes(chunk) {
        if (!chunk || chunk.biomeMapKnown || !this.biomeSource) return;
        const baseX = chunk.x * 16;
        const baseZ = chunk.z * 16;
        for (let lx = 0; lx < 16; lx++) {
            for (let lz = 0; lz < 16; lz++) {
                const biome = this.biomeSource.getBiomeAt(baseX + lx, baseZ + lz);
                chunk.biomeMap[lz * 16 + lx] = biome ? biome.id : 0;
            }
        }
        chunk.biomeMapKnown = true;
    }

    resolveBiomeAt(x, z) {
        let chunk = this.getChunkAt(x >> 4, z >> 4);
        if (!chunk || !chunk.biomeMap || typeof chunk.getBiomeAt !== 'function') return null;
        if (!chunk.biomeMapKnown) {
            if (!this.biomeSource) return null;
            this.ensureChunkBiomes(chunk);
        }
        let biomeId = chunk.getBiomeAt(x & 15, z & 15);
        return BiomeRegistry.getById(biomeId) || null;
    }

    getBiomeAt(x, z) {
        return this.resolveBiomeAt(x, z);
    }

    getTemperature(x, y, z) {
        const biome = this.resolveBiomeAt(x, z);
        return biome ? biome.getTemperature() : 0.75;
    }

    getHumidity(x, y, z) {
        const biome = this.resolveBiomeAt(x, z);
        return biome ? biome.getHumidity() : 0.85;
    }

    getGrassColorAt(x, y, z) {
        const biome = this.resolveBiomeAt(x, z);
        if (biome && typeof biome.getGrassColor === 'function') {
            const color = biome.getGrassColor();
            if (color !== null && color !== undefined) return color;
        }

        const colorizer = this.minecraft?.grassColorizer;
        if (!colorizer) return 0x7cbd6b;

        const temperature = biome ? biome.getTemperature() : this.getTemperature(x, y, z);
        const humidity = biome ? biome.getHumidity() : this.getHumidity(x, y, z);
        return colorizer.getColor(temperature, humidity);
    }

    getSkyColor(x, z, partialTicks) {
        if (this.worldType === "hellish") {
            return new Vector3(0.35, 0.05, 0.03);
        }
        if (this.minecraft?.creditsScene?.active) {
            return new Vector3(0.82, 0.38, 0.2);
        }

        let angle = this.getCelestialAngle(partialTicks);
        let brightness = Math.cos(angle * 3.141593 * 2.0) * 2.0 + 0.5;

        if (brightness < 0.0) {
            brightness = 0.0;
        }
        if (brightness > 1.0) {
            brightness = 1.0;
        }

        let temperature = this.getTemperature(x, 0, z);
        let rgb = this.getSkyColorByTemp(temperature);

        let red = (rgb >> 16 & 0xff) / 255;
        let green = (rgb >> 8 & 0xff) / 255;
        let blue = (rgb & 0xff) / 255;

        red *= brightness;
        green *= brightness;
        blue *= brightness;

        const overcast = Math.min(1, this.rainStrength * 0.9 + this.thunderStrength * 0.5);
        if (overcast > 0) {
            const grey = brightness * (0.55 - this.thunderStrength * 0.1);
            red += (grey - red) * overcast;
            green += (grey - green) * overcast;
            blue += (grey - blue) * overcast;
        }

        if (this.lightningFlash > 0) {
            const flash = this.lightningFlash * 0.85;
            red = Math.min(1, red + flash);
            green = Math.min(1, green + flash);
            blue = Math.min(1, blue + flash);
        }

        return new Vector3(red, green, blue);
    }

    getFogColor(partialTicks) {
        if (this.worldType === "hellish") {
            return new Vector3(0.55, 0.09, 0.05);
        }
        if (this.minecraft?.creditsScene?.active) {
            return new Vector3(0.96, 0.5, 0.24);
        }

        let angle = this.getCelestialAngle(partialTicks);
        let rotation = Math.cos(angle * Math.PI * 2.0) * 2.0 + 0.5;
        rotation = MathHelper.clamp(rotation, 0.0, 1.0);

        let x = 0.7529412;
        let y = 0.84705883;
        let z = 1.0;

        x = x * (rotation * 0.94 + 0.06);
        y = y * (rotation * 0.94 + 0.06);
        z = z * (rotation * 0.91 + 0.09);

        const overcast = Math.min(1, this.rainStrength * 0.9 + this.thunderStrength * 0.4);
        if (overcast > 0) {
            const target = 0.5 - this.thunderStrength * 0.12;
            x += (target - x) * overcast;
            y += (target - y) * overcast;
            z += (target - z) * overcast;
        }

        return new Vector3(x, y, z);
    }

    getSunriseSunsetColor(partialTicks) {
        if (this.minecraft?.creditsScene?.active) {
            return new Vector4(1.0, 0.46, 0.14, 1.0);
        }
        let angle = this.getCelestialAngle(partialTicks);
        let rotation = Math.cos(angle * Math.PI * 2.0);

        let min = 0;
        let max = 0.4;

        if (rotation >= -max && rotation <= max) {
            let factor = ((rotation - min) / max) * 0.5 + 0.5;
            let strength = Math.pow(1.0 - (1.0 - Math.sin(factor * Math.PI)) * 0.99, 2);

            return new Vector4(
                factor * 0.3 + 0.7,
                factor * factor * 0.7 + 0.2,
                0.2,
                strength
            );
        } else {
            return null;
        }
    }

    getStarBrightness(partialTicks) {
        if (this.worldType === "hellish") {
            return 0;
        }

        let angle = this.getCelestialAngle(partialTicks);
        let rotation = 1.0 - (Math.cos(angle * Math.PI * 2.0) * 2.0 + 0.75);
        rotation = MathHelper.clamp(rotation, 0.0, 1.0);
        return rotation * rotation * 0.5 * (1 - this.rainStrength);
    }

    getLightBrightnessForEntity(entity) {
        let level = this.getTotalLightAt(Math.floor(entity.x), Math.floor(entity.y), Math.floor(entity.z));
        return Math.max(level / 15, 0.1);
    }

    getLightBrightness(x, y, z) {
        let level = this.getTotalLightAt(x, y, z);
        return Math.max(level / 15, 0.1);
    }

    getItemLightValue(itemTypeId) {
        if (!this.minecraft.settings.dynamicLights) {
            return 0;
        }

        const block = Block.getById(itemTypeId);
        if (block) {
            return block.getLightValue(this, 0, 0, 0);
        }

        return 0;
    }

    updateDynamicLighting() {
        if (!this.minecraft.player) return;
        if (!this.minecraft.settings || !this.minecraft.settings.dynamicLights) return;

        const player = this.minecraft.player;
        const playerX = Math.floor(player.x);
        const playerY = Math.floor(player.y);
        const playerZ = Math.floor(player.z);

        if (playerX !== this.lastPlayerX || playerY !== this.lastPlayerY || playerZ !== this.lastPlayerZ) {
            this.lastPlayerX = playerX;
            this.lastPlayerY = playerY;
            this.lastPlayerZ = playerZ;

            const stack = player.inventory.getItemInSelectedSlot();
            if (this.getItemLightValue(stack.getType()) > 0) {
                this.markChunksAroundPlayerDirty();
            }
        }
    }

    markChunksAroundPlayerDirty() {
        if (!this.minecraft.player || !this.chunkProvider) return;

        const player = this.minecraft.player;
        const playerChunkX = Math.floor(player.x) >> 4;
        const playerChunkZ = Math.floor(player.z) >> 4;
        const playerSectionY = Math.floor(player.y) >> 4;
        const lightRadius = 1; 

        for (let dx = -lightRadius; dx <= lightRadius; dx++) {
            for (let dz = -lightRadius; dz <= lightRadius; dz++) {
                const chunkX = playerChunkX + dx;
                const chunkZ = playerChunkZ + dz;

                const chunk = this.chunkProvider.getChunkAt(chunkX, chunkZ);
                if (chunk) {
                    const sectionsToUpdate = [playerSectionY - 1, playerSectionY, playerSectionY + 1];
                    
                    for (let sectionY of sectionsToUpdate) {
                        if (sectionY >= 0 && sectionY < 16) {
                            const section = chunk.sections[sectionY];
                            if (section && !section.isEmpty()) {
                                section.isModified = true;
                                if (this.minecraft.worldRenderer) {
                                    this.minecraft.worldRenderer.queueChunkSection(section);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    getTotalLightAt(x, y, z) {
        if (this.offGridField !== null || this.extraOffGridFields.length > 0) {
            for (const field of this.getOffGridFields()) {
                if (!field.isPosed() && field.covers(x, y, z)) {
                    return 15;
                }
            }
        }

        if (!this.blockExists(x, y, z)) {
            return 15;
        }

        let section = this.getChunkSectionAt(x >> 4, y >> 4, z >> 4);
        let baseLight = section.getTotalLightAt(x & 15, y & 15, z & 15);
        if (this.worldType === "hellish" && baseLight < 8) {
            baseLight = 8;
        }

        if (this.minecraft.settings.dynamicLights && this.minecraft.player) {
            const player = this.minecraft.player;
            const playerX = Math.floor(player.x);
            const playerY = Math.floor(player.y);
            const playerZ = Math.floor(player.z);

            const dx = x - playerX;
            const dy = y - playerY;
            const dz = z - playerZ;
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

            if (distance < 8) { 
                const heldItem = player.inventory.getItemInSelectedSlot();
                const itemLight = this.getItemLightValue(heldItem.getType());

                if (itemLight > 0) {
                    const falloff = Math.max(0, 1 - (distance / 8));
                    const dynamicLight = Math.floor(itemLight * falloff);
                    baseLight = Math.max(baseLight, dynamicLight);
                }
            }
        }

        return baseLight;
    }

    getSkyColorByTemp(temperature) {
        temperature /= 3;
        if (temperature < -1) {
            temperature = -1;
        }
        if (temperature > 1.0) {
            temperature = 1.0;
        }
        return MathHelper.hsbToRgb(0.6222222 - temperature * 0.05, 0.5 + temperature * 0.1, 1.0);
    }

    calculateSkylightSubtracted(partialTicks) {
        let angle = this.getCelestialAngle(partialTicks);
        let level = 1.0 - (Math.cos(angle * 3.141593 * 2.0) * 2.0 + 0.5);
        if (level < 0.0) {
            level = 0.0;
        }
        if (level > 1.0) {
            level = 1.0;
        }
        return Math.floor(level * 11);
    }

    addEntity(entity) {
        if (entity.id === -2 || entity.id === undefined) {
            entity.id = this.nextEntityId++;
        }

        let existing = this.getEntityById(entity.id);
        if (existing !== null) {
            console.warn(`Entity with ID ${entity.id} already exists, removing old entity`);
            this.removeEntityById(entity.id);
        }

        this.entities.push(entity);
        try {
            entity.initRenderer();
            this.group.add(entity.renderer.group);
        } catch (e) {
            console.error(`Failed to initialize renderer for entity ${entity.id}:`, e);
            this.entities.pop();
        }
    }

    removeEntityById(id) {
        let entity = this.getEntityById(id);
        if (entity !== null) {
            let index = this.entities.indexOf(entity);
            if (index !== -1) {
                this.entities.splice(index, 1);
            }
            if (typeof entity.onEntityRemoved === "function") {
                entity.onEntityRemoved();
            }
            if (entity.renderer && entity.renderer.group) {
                this.group.remove(entity.renderer.group);
                entity.renderer.group.traverse(node => {
                    if (!node.isMesh) return;
                    if (node.geometry) node.geometry.dispose();
                    if (node.material) {
                        if (Array.isArray(node.material)) node.material.forEach(material => material.dispose());
                        else node.material.dispose();
                    }
                });
            }
            if (entity.renderer && entity.renderer.nametagGroup) {
                const overlay = this.minecraft.worldRenderer.overlay;
                if (entity.renderer.nametagGroup.parent === overlay) {
                    overlay.remove(entity.renderer.nametagGroup);
                }
                if (entity.renderer.nametagTexture) {
                    entity.renderer.nametagTexture.dispose();
                }
            }
            if (entity.renderer && entity.renderer.shadowGroup) {
                this.minecraft.worldRenderer.scene.remove(entity.renderer.shadowGroup);
                if (entity.renderer.shadowMesh) {
                    if (entity.renderer.shadowMesh.geometry) {
                        entity.renderer.shadowMesh.geometry.dispose();
                    }
                    if (entity.renderer.shadowMesh.material) {
                        entity.renderer.shadowMesh.material.dispose();
                    }
                }
            }
            if (entity.renderer && typeof entity.renderer.dispose === "function") {
                entity.renderer.dispose();
            }
        }
    }

    getEntityById(id) {
        for (let entity of this.entities) {
            if (entity && entity.id === id) {
                return entity;
            }
        }
        return null;
    }

    getSpawn() {
        return this.spawn;
    }

    setSpawn(x, z) {
        let y = this.getHeightAt(x, z);
        this.spawn = new Vector3(x, y + 8, z);
    }

    loadSpawnChunks() {
        let viewDistance = this.minecraft.settings.viewDistance;
        let spawnChunkX = this.spawn.x >> 4;
        let spawnChunkZ = this.spawn.z >> 4;
        for (let x = -viewDistance; x <= viewDistance; x++) {
            for (let z = -viewDistance; z <= viewDistance; z++) {
                this.getChunkAt(spawnChunkX + x, spawnChunkZ + z);
            }
        }
        this.spawn.y = this.getHeightAt(this.spawn.x, this.spawn.z) + 8;
    }

    getChunkProvider() {
        return this.chunkProvider;
    }

    clearChunks() {
        if (this.chunkProvider !== null) {
            this.chunkProvider.clearChunks();
        }
    }

    clearEntities() {
        for (const entity of [...this.entities]) {
            if (entity) this.removeEntityById(entity.id);
        }
    }

}