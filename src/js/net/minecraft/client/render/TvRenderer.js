import * as THREE from "../../../../../../libraries/three.module.js";
import Hls from "../../../../../../libraries/hls.mjs";
import { BlockRegistry } from "../world/block/BlockRegistry.js";
import BlockTv from "../world/block/type/BlockTv.js";
import { collectReachableDevices, readBlockState } from "../world/SignalNetwork.js";

// The screen is a canvas texture drawn on the front of the TV block(s). The
// canvas resolution changes with the player's distance: close TVs get a sharp
// picture, far TVs use fewer pixels.
const SCREEN_SIZES = [
    { maxDistance: 8, size: 240 },
    { maxDistance: 20, size: 160 },
    { maxDistance: 48, size: 80 },
    { maxDistance: Infinity, size: 40 }
];
const DEFAULT_SCREEN_SIZE = 80;
const MAX_CANVAS_DIMENSION = 1024;
const SCREEN_INSET = 0.25;
const SCREEN_OFFSET = 0.002;
const DRAW_INTERVAL_MS = 1000 / 30;
const URL_CHECK_INTERVAL_MS = 500;
const RETRY_DELAY_MS = 5000;
const PLAY_RETRY_MS = 1000;

// The TV stops when the player is farther than this, so it is not audible or
// visible across the whole world.
const VIEW_RANGE = 64;
const AUDIO_RANGE = 24;

// Programmable TV screens use a 64 x 64 grid for pixel commands.
const PROGRAM_GRID = 64;
const PROGRAM_TILE_PIXELS = 32;
const PROGRAM_MAX_SIDE = 512;

// The audio streaming server proxies HLS streams: it adds CORS headers and
// rewrites playlist URLs so segments also load through it.
const PROXY_BASE = "https://livestreammusic.breakmine.com";

function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
    }
    return Date.now();
}

function screenSizeForDistance(distance) {
    if (!Number.isFinite(distance)) {
        return SCREEN_SIZES[SCREEN_SIZES.length - 1].size;
    }
    for (const level of SCREEN_SIZES) {
        if (distance <= level.maxDistance) {
            return level.size;
        }
    }
    return SCREEN_SIZES[SCREEN_SIZES.length - 1].size;
}

function isProxyUrl(url) {
    try {
        const parsed = new URL(url);
        return parsed.pathname === "/proxy" && parsed.searchParams.has("url");
    } catch (e) {
        return false;
    }
}

function proxiedUrl(url) {
    if (!url) {
        return "";
    }
    if (isProxyUrl(url)) {
        return url;
    }
    return `${PROXY_BASE}/proxy?url=${encodeURIComponent(url)}`;
}

function clamp01(value) {
    if (!Number.isFinite(value)) {
        return 0;
    }
    return Math.max(0, Math.min(1, value));
}

function parseColor(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
        return `#${(Math.max(0, Math.floor(value)) & 0xFFFFFF).toString(16).padStart(6, "0")}`;
    }
    if (typeof value === "string" && value.trim().length > 0) {
        return value;
    }
    return "#ffffff";
}

function colorToRGBA(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
        const n = Math.max(0, Math.floor(value));
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
    }
    if (typeof value === "string") {
        const text = value.trim();
        let match = /^#([0-9a-f]{3})$/i.exec(text);
        if (match) {
            const h = match[1];
            return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 255];
        }
        match = /^#([0-9a-f]{6})$/i.exec(text);
        if (match) {
            const h = match[1];
            return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255];
        }
        match = /^rgba?\(([^)]+)\)$/i.exec(text);
        if (match) {
            const parts = match[1].split(",").map((part) => Number(part.trim()));
            if (parts.length >= 3 && parts.every((part) => Number.isFinite(part))) {
                const alpha = parts.length >= 4 ? Math.max(0, Math.min(1, parts[3])) : 1;
                return [
                    Math.max(0, Math.min(255, Math.round(parts[0]))),
                    Math.max(0, Math.min(255, Math.round(parts[1]))),
                    Math.max(0, Math.min(255, Math.round(parts[2]))),
                    Math.round(alpha * 255)
                ];
            }
        }
    }
    return [255, 255, 255, 255];
}

function readBufferData(data) {
    if (Array.isArray(data) || ArrayBuffer.isView(data)) {
        return { pixels: data, width: 0, height: 0, x: 0, y: 0 };
    }
    if (data && typeof data === "object") {
        const pixels = data.pixels ?? data.data ?? data.buffer;
        if (Array.isArray(pixels) || ArrayBuffer.isView(pixels)) {
            return {
                pixels,
                width: Number(data.width) || 0,
                height: Number(data.height) || 0,
                x: Number(data.x) || 0,
                y: Number(data.y) || 0
            };
        }
    }
    return null;
}

function readVec3(value, fallback) {
    if (Array.isArray(value) && value.length >= 3) {
        const out = [Number(value[0]), Number(value[1]), Number(value[2])];
        if (out.every((part) => Number.isFinite(part))) return out;
    } else if (value && typeof value === "object") {
        const out = [Number(value.x), Number(value.y), Number(value.z)];
        if (out.every((part) => Number.isFinite(part))) return out;
    }
    return fallback.slice();
}

function readVertices(value) {
    if (!Array.isArray(value) && !ArrayBuffer.isView(value)) return null;
    const out = [];
    if (value.length > 0 && (Array.isArray(value[0]) || ArrayBuffer.isView(value[0]))) {
        for (const point of value) {
            if (!point || point.length < 3) continue;
            out.push(Number(point[0]) || 0, Number(point[1]) || 0, Number(point[2]) || 0);
        }
    } else {
        for (let i = 0; i + 2 < value.length; i += 3) {
            const x = Number(value[i]);
            const y = Number(value[i + 1]);
            const z = Number(value[i + 2]);
            if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
                out.push(x, y, z);
            }
        }
    }
    return out.length >= 9 ? out : null;
}

function readIndices(value) {
    if (!Array.isArray(value) && !ArrayBuffer.isView(value)) return null;
    const out = [];
    for (const item of value) {
        const index = Number(item);
        if (Number.isInteger(index) && index >= 0) out.push(index);
    }
    return out.length >= 3 ? out : null;
}

function defaultGlState() {
    return {
        clear: "#101018",
        fov: 60,
        camera: [0, 2, 5],
        target: [0, 0, 0],
        up: [0, 1, 0],
        ambient: "#404040",
        light: { position: [3, 5, 4], color: "#ffffff", intensity: 0.9 },
        objects: []
    };
}

export default class TvRenderer {

    constructor(worldRenderer) {
        this.worldRenderer = worldRenderer;
        this.minecraft = worldRenderer.minecraft;

        // One entry per TV block. Tiles next to each other with the same
        // facing make one big screen (a group).
        this.tiles = new Map();
        this.groups = new Map();
        this.streams = new Map();

        this.lastDraw = 0;
        this.lastUrlCheck = 0;
        this.gestureRetryBound = false;
        this.audioUnlocked = false;
        this.groupsDirty = false;

        // Bind early so the click or key press that saves the TV URL also
        // unlocks sound for the stream that starts right after it.
        this.bindGestureRetry();
    }

    getWorld() {
        return this.minecraft ? this.minecraft.world : null;
    }

    isChunkLoadedAt(world, x, z) {
        if (!world) return false;
        const chunkX = Math.floor(x) >> 4;
        const chunkZ = Math.floor(z) >> 4;
        if (typeof world.chunkExists === "function" && !world.chunkExists(chunkX, chunkZ)) {
            return false;
        }
        const provider = typeof world.getChunkProvider === "function" ? world.getChunkProvider() : null;
        if (provider && typeof provider.getChunkAt === "function") {
            const chunk = provider.getChunkAt(chunkX, chunkZ);
            if (!chunk || chunk.loaded === false) return false;
        }
        return true;
    }

    attach(world, x, y, z) {
        if (!world) {
            return;
        }
        const key = `${x},${y},${z}`;
        if (this.tiles.has(key)) {
            return;
        }
        this.tiles.set(key, { key, x, y, z, facing: 2 });
        this.groupsDirty = true;
    }

    remove(x, y, z) {
        const key = `${x},${y},${z}`;
        if (this.tiles.delete(key)) {
            this.groupsDirty = true;
        }
    }

    clear() {
        for (const group of Array.from(this.groups.values())) {
            this.disposeGroup(group);
        }
        for (const stream of Array.from(this.streams.values())) {
            this.destroyStream(stream);
        }
        this.groups.clear();
        this.tiles.clear();
        this.streams.clear();
        this.groupsDirty = false;
    }

    scan(world) {
        if (!world) return;
        const provider = typeof world.getChunkProvider === "function" ? world.getChunkProvider() : null;
        const chunks = provider && typeof provider.getChunks === "function" ? provider.getChunks() : null;
        if (!chunks) return;

        const tvId = BlockRegistry.TV ? BlockRegistry.TV.id : null;
        if (tvId === null || tvId === undefined) return;

        for (const chunk of chunks.values()) {
            if (!chunk) continue;
            const baseX = chunk.x * 16;
            const baseZ = chunk.z * 16;
            const height = chunk.sections.length * 16;

            for (let x = 0; x < 16; x++) {
                for (let z = 0; z < 16; z++) {
                    for (let y = 0; y < height; y++) {
                        if (chunk.getBlockAt(x, y, z) === tvId) {
                            this.attach(world, baseX + x, y, baseZ + z);
                        }
                    }
                }
            }
        }
    }

    disposeGroup(group) {
        this.stopStream(group);
        this.worldRenderer.scene.remove(group.root);
        for (const mesh of group.meshes) {
            mesh.geometry.dispose();
        }
        group.material.dispose();
        group.texture.dispose();
        group.meshes = [];
    }

    validateTiles(world) {
        const tvId = BlockRegistry.TV ? BlockRegistry.TV.id : null;
        if (tvId === null || tvId === undefined) return;

        for (const tile of Array.from(this.tiles.values())) {
            if (!this.isChunkLoadedAt(world, tile.x, tile.z)) {
                continue;
            }
            if (world.getBlockAt(tile.x, tile.y, tile.z) !== tvId) {
                this.tiles.delete(tile.key);
                this.groupsDirty = true;
                continue;
            }
            const data = world.getBlockDataAt ? world.getBlockDataAt(tile.x, tile.y, tile.z) : 0;
            const facing = BlockTv.facingFromData(data);
            if (tile.facing !== facing) {
                tile.facing = facing;
                this.groupsDirty = true;
            }
        }
    }

    buildSpec(world, start) {
        const facing = start.facing;
        const horizontalIsZ = facing === 4 || facing === 5;
        const stack = [start];
        const seen = new Set([start.key]);
        const tiles = [];

        while (stack.length > 0) {
            const tile = stack.pop();
            tiles.push(tile);

            const neighbors = horizontalIsZ
                ? [[tile.x, tile.y, tile.z + 1], [tile.x, tile.y, tile.z - 1], [tile.x, tile.y + 1, tile.z], [tile.x, tile.y - 1, tile.z]]
                : [[tile.x + 1, tile.y, tile.z], [tile.x - 1, tile.y, tile.z], [tile.x, tile.y + 1, tile.z], [tile.x, tile.y - 1, tile.z]];

            for (const [nx, ny, nz] of neighbors) {
                const key = `${nx},${ny},${nz}`;
                if (seen.has(key)) continue;
                const neighbor = this.tiles.get(key);
                if (!neighbor || neighbor.facing !== facing) continue;
                if (!this.isChunkLoadedAt(world, nx, nz)) continue;
                seen.add(key);
                stack.push(neighbor);
            }
        }

        let minH = Infinity;
        let maxH = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let fixed = 0;

        for (const tile of tiles) {
            const h = horizontalIsZ ? tile.z : tile.x;
            if (h < minH) minH = h;
            if (h > maxH) maxH = h;
            if (tile.y < minY) minY = tile.y;
            if (tile.y > maxY) maxY = tile.y;
            fixed = horizontalIsZ ? tile.x : tile.z;
        }

        tiles.sort((a, b) => (a.y - b.y) || (a.x - b.x) || (a.z - b.z));

        let url = "";
        let speakerId = "";
        for (const tile of tiles) {
            if (!url) {
                url = BlockTv.getUrl(world, tile.x, tile.y, tile.z);
            }
            if (!speakerId) {
                speakerId = BlockTv.getSpeakerId(world, tile.x, tile.y, tile.z);
            }
        }

        return {
            key: `${facing}|${tiles.map((t) => t.key).join(";")}`,
            facing,
            tiles,
            tileKeys: new Set(tiles.map((t) => t.key)),
            cols: maxH - minH + 1,
            rows: maxY - minY + 1,
            minH,
            maxH,
            minY,
            maxY,
            fixed,
            url,
            speakerId
        };
    }

    createGroup(spec) {
        const canvas = document.createElement("canvas");
        canvas.width = DEFAULT_SCREEN_SIZE;
        canvas.height = DEFAULT_SCREEN_SIZE;
        const ctx = canvas.getContext("2d");

        const texture = new THREE.CanvasTexture(canvas);
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;

        const material = new THREE.MeshBasicMaterial({
            map: texture,
            depthTest: true,
            depthWrite: true,
            side: THREE.FrontSide,
            transparent: false
        });

        // One mesh per connected TV tile. Tiles that are not part of the
        // connected shape get no mesh, so holes in non-rectangular walls stay
        // empty instead of drawing a screen over them.
        const root = new THREE.Group();
        root.visible = false;
        this.worldRenderer.scene.add(root);

        const group = {
            key: spec.key,
            facing: spec.facing,
            tiles: spec.tiles,
            tileKeys: spec.tileKeys,
            cols: spec.cols,
            rows: spec.rows,
            minH: spec.minH,
            maxH: spec.maxH,
            minY: spec.minY,
            maxY: spec.maxY,
            fixed: spec.fixed,
            canvas,
            ctx,
            texture,
            material,
            root,
            meshes: [],
            url: "",
            speakerId: "",
            speakerPositions: [],
            stream: null,
            showingVideo: false,
            nearestDistance: Infinity,
            programActive: false,
            programCanvas: null,
            programCtx: null,
            programCols: 0,
            programRows: 0,
            bufferCanvas: null,
            bufferCtx: null,
            glActive: false,
            glState: null
        };

        this.applyGroupLayout(group);
        this.drawNoSignal(group);
        return group;
    }

    updateGroupFromSpec(group, spec) {
        group.key = spec.key;
        group.facing = spec.facing;
        group.tiles = spec.tiles;
        group.tileKeys = spec.tileKeys;
        group.cols = spec.cols;
        group.rows = spec.rows;
        group.minH = spec.minH;
        group.maxH = spec.maxH;
        group.minY = spec.minY;
        group.maxY = spec.maxY;
        group.fixed = spec.fixed;
        if (group.speakerId !== spec.speakerId) {
            group.speakerId = spec.speakerId;
            group.speakerPositions = [];
        }
        this.applyGroupLayout(group);
    }

    applyGroupLayout(group) {
        const currentKeys = group.meshes.map((mesh) => mesh.userData.tileKey);
        const nextKeys = group.tiles.map((tile) => tile.key);
        const same = currentKeys.length === nextKeys.length
            && currentKeys.every((key, index) => key === nextKeys[index]);
        if (!same) {
            this.rebuildGroupMeshes(group);
        } else {
            this.updateGroupUVs(group);
            this.positionGroupTiles(group);
        }

        if (group.programCanvas && (group.programCols !== Math.max(1, group.cols) || group.programRows !== Math.max(1, group.rows))) {
            const wasActive = group.programActive;
            group.programCanvas = null;
            group.programCtx = null;
            if (wasActive) {
                this.ensureProgramCanvas(group);
                if (group.glActive && group.glState) {
                    this.renderGroupGl(group);
                }
                this.paintProgramCanvas(group);
            }
        }
    }

    rebuildGroupMeshes(group) {
        for (const mesh of group.meshes) {
            group.root.remove(mesh);
            mesh.geometry.dispose();
        }
        group.meshes = [];

        for (const tile of group.tiles) {
            const geometry = new THREE.PlaneGeometry(1, 1);
            const mesh = new THREE.Mesh(geometry, group.material);
            mesh.userData.tileKey = tile.key;
            mesh.userData.tile = tile;
            group.root.add(mesh);
            group.meshes.push(mesh);
        }

        this.updateGroupUVs(group);
        this.positionGroupTiles(group);
    }

    updateGroupUVs(group) {
        const { cols, rows, minH, maxH, maxY, facing } = group;
        const horizontalIsZ = facing === 4 || facing === 5;
        const flipHorizontal = facing === 2 || facing === 5;

        for (const mesh of group.meshes) {
            const tile = mesh.userData.tile;
            const h = horizontalIsZ ? tile.z : tile.x;
            const col = flipHorizontal ? (maxH - h) : (h - minH);
            const rowFromTop = maxY - tile.y;
            const u0 = col / cols;
            const u1 = (col + 1) / cols;
            const vTop = 1 - rowFromTop / rows;
            const vBottom = 1 - (rowFromTop + 1) / rows;

            const uv = mesh.geometry.attributes.uv;
            uv.setXY(0, u0, vTop);
            uv.setXY(1, u1, vTop);
            uv.setXY(2, u0, vBottom);
            uv.setXY(3, u1, vBottom);
            uv.needsUpdate = true;
        }
    }

    positionGroupTiles(group) {
        for (const mesh of group.meshes) {
            const tile = mesh.userData.tile;
            this.positionTileMesh(mesh, group.facing, tile.x, tile.y, tile.z);
        }
    }

    positionTileMesh(mesh, facing, x, y, z) {
        const centerY = y + 0.5;

        if (facing === 2) {
            mesh.position.set(x + 0.5, centerY, z - SCREEN_OFFSET);
            mesh.rotation.set(0, Math.PI, 0);
        } else if (facing === 3) {
            mesh.position.set(x + 0.5, centerY, z + 1 + SCREEN_OFFSET);
            mesh.rotation.set(0, 0, 0);
        } else if (facing === 4) {
            mesh.position.set(x - SCREEN_OFFSET, centerY, z + 0.5);
            mesh.rotation.set(0, -Math.PI / 2, 0);
        } else {
            mesh.position.set(x + 1 + SCREEN_OFFSET, centerY, z + 0.5);
            mesh.rotation.set(0, Math.PI / 2, 0);
        }

        mesh.scale.set(1, 1, 1);
    }

    refreshGroups(world, checkSpeaker = false) {
        const specs = [];
        const assigned = new Set();

        for (const tile of this.tiles.values()) {
            if (assigned.has(tile.key)) continue;
            if (!this.isChunkLoadedAt(world, tile.x, tile.z)) continue;
            const spec = this.buildSpec(world, tile);
            for (const key of spec.tileKeys) assigned.add(key);
            specs.push(spec);
        }

        const oldTileToGroup = new Map();
        for (const group of this.groups.values()) {
            for (const key of group.tileKeys) {
                oldTileToGroup.set(key, group);
            }
        }

        const nextGroups = new Map();
        const usedOld = new Set();

        for (const spec of specs) {
            let group = null;
            for (const key of spec.tileKeys) {
                const old = oldTileToGroup.get(key);
                if (old && !usedOld.has(old)) {
                    group = old;
                    usedOld.add(old);
                    break;
                }
            }
            if (group) {
                this.updateGroupFromSpec(group, spec);
            } else {
                group = this.createGroup(spec);
            }
            nextGroups.set(spec.key, group);

            if (group.url !== spec.url) {
                this.startStream(group, spec.url);
            }
            if (group.speakerId !== spec.speakerId) {
                group.speakerId = spec.speakerId;
                group.speakerPositions = [];
            }
            if (checkSpeaker) {
                this.refreshGroupSpeakers(world, group);
            }
        }

        for (const group of this.groups.values()) {
            if (!usedOld.has(group)) {
                this.disposeGroup(group);
            }
        }

        this.groups = nextGroups;
        this.groupsDirty = false;
    }

    ensureProgramCanvas(group) {
        const cols = Math.max(1, group.cols);
        const rows = Math.max(1, group.rows);
        if (group.programCanvas && group.programCols === cols && group.programRows === rows) {
            return group.programCanvas;
        }

        let width = cols * PROGRAM_TILE_PIXELS;
        let height = rows * PROGRAM_TILE_PIXELS;
        const scale = Math.min(1, PROGRAM_MAX_SIDE / Math.max(width, height));
        if (scale < 1) {
            width = Math.max(8, Math.round(width * scale));
            height = Math.max(8, Math.round(height * scale));
        }

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(8, width);
        canvas.height = Math.max(8, height);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        group.programCanvas = canvas;
        group.programCtx = ctx;
        group.programCols = cols;
        group.programRows = rows;
        return canvas;
    }

    paintProgramCanvas(group) {
        if (!group.programCanvas) return;
        const ctx = group.ctx;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(group.programCanvas, 0, 0, group.canvas.width, group.canvas.height);
        group.texture.needsUpdate = true;
        group.showingVideo = false;
    }

    // Draw pixels sent by a JavaScript Computer through the data wire bus.
    handleSignal(x, y, z, message) {
        if (!message || typeof message.type !== "string") return false;
        const key = `${x},${y},${z}`;
        let group = null;
        for (const candidate of this.groups.values()) {
            if (candidate.tileKeys && candidate.tileKeys.has(key)) {
                group = candidate;
                break;
            }
        }
        if (!group) return false;

        const type = message.type;
        if (type === "tv:video" || type === "tv:off") {
            group.programActive = false;
            group.glActive = false;
            if (!group.stream) {
                this.drawNoSignal(group);
            }
            return true;
        }
        if (!type.startsWith("tv:")) return false;
        if (!type.startsWith("tv:gl:")) {
            group.glActive = false;
        }

        const data = message.data && typeof message.data === "object" ? message.data : {};
        const canvas = this.ensureProgramCanvas(group);
        const ctx = group.programCtx;
        const cellW = canvas.width / PROGRAM_GRID;
        const cellH = canvas.height / PROGRAM_GRID;
        const color = parseColor(data.color);
        const gridX = Number(data.x) || 0;
        const gridY = Number(data.y) || 0;

        switch (type) {
            case "tv:gl:begin":
            case "tv:gl:box":
            case "tv:gl:mesh":
            case "tv:gl:end": {
                if (!this.handleGlMessage(group, type, data)) return false;
                group.glActive = true;
                group.programActive = true;
                this.renderGroupGl(group);
                this.paintProgramCanvas(group);
                return true;
            }
            case "tv:clear":
            case "tv:fill": {
                ctx.fillStyle = type === "tv:clear" && data.color === undefined ? "#000000" : color;
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                break;
            }
            case "tv:buffer": {
                if (!this.drawPixelBuffer(group, data)) return false;
                break;
            }
            case "tv:pixel": {
                const size = Math.max(1, Number(data.size) || 1);
                ctx.fillStyle = color;
                ctx.fillRect(
                    Math.floor(gridX * cellW),
                    Math.floor(gridY * cellH),
                    Math.max(1, Math.ceil(cellW * size)),
                    Math.max(1, Math.ceil(cellH * size))
                );
                break;
            }
            case "tv:rect": {
                const w = Number(data.w) || 1;
                const h = Number(data.h) || 1;
                ctx.fillStyle = color;
                ctx.fillRect(
                    Math.floor(gridX * cellW),
                    Math.floor(gridY * cellH),
                    Math.max(1, Math.ceil(w * cellW)),
                    Math.max(1, Math.ceil(h * cellH))
                );
                break;
            }
            case "tv:text": {
                const size = Math.max(1, Number(data.size) || 8);
                ctx.fillStyle = color;
                ctx.font = `bold ${Math.max(6, Math.round(size * cellH))}px monospace`;
                ctx.textAlign = "left";
                ctx.textBaseline = "top";
                ctx.fillText(String(data.text ?? ""), Math.floor(gridX * cellW), Math.floor(gridY * cellH));
                break;
            }
            default:
                return false;
        }

        group.programActive = true;
        this.paintProgramCanvas(group);
        return true;
    }

    // Draw many pixels in one message. Accepts a flat row-major color array
    // (default width 64) or { pixels, width, height, x, y }. Pixels can be
    // numbers (0xRRGGBB) or CSS color strings. Also accepts [x, y, color] lists.
    drawPixelBuffer(group, data) {
        const parsed = readBufferData(data);
        if (!parsed || !group.programCanvas) return false;
        const pixels = parsed.pixels;
        const ctx = group.programCtx;
        const canvas = group.programCanvas;
        const cellW = canvas.width / PROGRAM_GRID;
        const cellH = canvas.height / PROGRAM_GRID;

        if (pixels.length > 0 && (Array.isArray(pixels[0]) || ArrayBuffer.isView(pixels[0]))) {
            for (const entry of pixels) {
                if (!entry || entry.length < 3) continue;
                const x = Number(entry[0]) || 0;
                const y = Number(entry[1]) || 0;
                const rgba = colorToRGBA(entry[2]);
                ctx.fillStyle = `rgba(${rgba[0]},${rgba[1]},${rgba[2]},${rgba[3] / 255})`;
                ctx.fillRect(Math.floor(x * cellW), Math.floor(y * cellH), Math.max(1, Math.ceil(cellW)), Math.max(1, Math.ceil(cellH)));
            }
            return true;
        }

        const width = Math.max(1, Math.floor(parsed.width || 64));
        const height = Math.max(1, Math.floor(parsed.height || Math.ceil(pixels.length / width)));
        if (!group.bufferCanvas) {
            group.bufferCanvas = document.createElement("canvas");
            group.bufferCtx = group.bufferCanvas.getContext("2d");
        }
        const off = group.bufferCanvas;
        if (off.width !== width || off.height !== height) {
            off.width = width;
            off.height = height;
        }
        const octx = group.bufferCtx;
        const image = octx.createImageData(width, height);
        const bytes = image.data;
        const count = Math.min(pixels.length, width * height);
        for (let i = 0; i < count; i++) {
            const rgba = colorToRGBA(pixels[i]);
            const offset = i * 4;
            bytes[offset] = rgba[0];
            bytes[offset + 1] = rgba[1];
            bytes[offset + 2] = rgba[2];
            bytes[offset + 3] = rgba[3];
        }
        octx.putImageData(image, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, parsed.x * cellW, parsed.y * cellH, width * cellW, height * cellH);
        return true;
    }

    // WebGL 3D scenes for the TV. Commands are sent as tv:gl:* messages.
    handleGlMessage(group, type, data) {
        if (type === "tv:gl:begin") {
            const fov = Number(data.fov);
            const lightData = data.light && typeof data.light === "object" ? data.light : {};
            const lightPosition = readVec3(
                data.lightPosition !== undefined
                    ? data.lightPosition
                    : (data.light !== undefined ? data.light : lightData.position),
                [3, 5, 4]
            );
            group.glState = {
                clear: parseColor(data.clear !== undefined ? data.clear : 0x101018),
                fov: Number.isFinite(fov) ? Math.max(10, Math.min(120, fov)) : 60,
                camera: readVec3(data.camera, [0, 2, 5]),
                target: readVec3(data.target, [0, 0, 0]),
                up: readVec3(data.up, [0, 1, 0]),
                ambient: parseColor(data.ambient !== undefined ? data.ambient : 0x404040),
                light: {
                    position: lightPosition,
                    color: parseColor(lightData.color !== undefined ? lightData.color : (data.lightColor !== undefined ? data.lightColor : 0xffffff)),
                    intensity: Number.isFinite(Number(data.lightIntensity ?? lightData.intensity))
                        ? Number(data.lightIntensity ?? lightData.intensity)
                        : 0.9
                },
                objects: []
            };
            return true;
        }

        if (!group.glState) {
            group.glState = defaultGlState();
        }

        if (type === "tv:gl:end") {
            return true;
        }

        if (type === "tv:gl:box") {
            group.glState.objects.push({
                kind: "box",
                x: Number(data.x) || 0,
                y: Number(data.y) || 0,
                z: Number(data.z) || 0,
                w: Math.max(0.001, Number(data.w ?? data.width) || 1),
                h: Math.max(0.001, Number(data.h ?? data.height) || 1),
                d: Math.max(0.001, Number(data.d ?? data.depth) || 1),
                rx: Number(data.rx) || 0,
                ry: Number(data.ry) || 0,
                rz: Number(data.rz) || 0,
                color: parseColor(data.color !== undefined ? data.color : 0xffffff),
                unlit: !!data.unlit
            });
            return true;
        }

        if (type === "tv:gl:mesh") {
            const vertices = readVertices(data.vertices);
            if (!vertices) return false;
            const scaleValue = data.scale;
            let scale = [1, 1, 1];
            if (typeof scaleValue === "number" && Number.isFinite(scaleValue)) {
                scale = [scaleValue, scaleValue, scaleValue];
            } else if (scaleValue !== undefined) {
                scale = readVec3(scaleValue, [1, 1, 1]);
            }
            const position = data.position !== undefined
                ? readVec3(data.position, [0, 0, 0])
                : [Number(data.x) || 0, Number(data.y) || 0, Number(data.z) || 0];
            const rotation = data.rotation !== undefined
                ? readVec3(data.rotation, [0, 0, 0])
                : [Number(data.rx) || 0, Number(data.ry) || 0, Number(data.rz) || 0];
            group.glState.objects.push({
                kind: "mesh",
                vertices,
                indices: readIndices(data.indices),
                position,
                rotation,
                scale,
                color: parseColor(data.color !== undefined ? data.color : 0xffffff),
                unlit: !!data.unlit
            });
            return true;
        }

        return false;
    }

    ensureGlRenderer() {
        if (this.glRenderer) return this.glRenderer;
        if (typeof document === "undefined") return null;
        try {
            const canvas = document.createElement("canvas");
            canvas.width = 256;
            canvas.height = 256;
            const renderer = new THREE.WebGLRenderer({
                canvas,
                antialias: true,
                alpha: true,
                preserveDrawingBuffer: true
            });
            renderer.setPixelRatio(1);
            renderer.setClearColor(0x101018, 1);
            this.glCanvas = canvas;
            this.glRenderer = renderer;
        } catch (err) {
            console.warn("[TV] WebGL is not available:", err);
            this.glRenderer = null;
        }
        return this.glRenderer;
    }

    renderGroupGl(group) {
        const canvas = group.programCanvas;
        const state = group.glState;
        const renderer = this.ensureGlRenderer();
        if (!canvas || !state || !renderer) return false;

        const width = Math.max(8, canvas.width);
        const height = Math.max(8, canvas.height);
        if (this.glCanvas.width !== width || this.glCanvas.height !== height) {
            renderer.setSize(width, height, false);
        }

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(parseColor(state.clear));

        const camera = new THREE.PerspectiveCamera(state.fov, width / height, 0.05, 1000);
        camera.position.set(state.camera[0], state.camera[1], state.camera[2]);
        camera.up.set(state.up[0], state.up[1], state.up[2]);
        camera.lookAt(state.target[0], state.target[1], state.target[2]);

        scene.add(new THREE.AmbientLight(new THREE.Color(state.ambient), 1));
        const directional = new THREE.DirectionalLight(new THREE.Color(state.light.color), state.light.intensity);
        directional.position.set(state.light.position[0], state.light.position[1], state.light.position[2]);
        scene.add(directional);

        const disposable = [];
        for (const object of state.objects) {
            let geometry;
            if (object.kind === "box") {
                geometry = new THREE.BoxGeometry(object.w, object.h, object.d);
            } else {
                geometry = new THREE.BufferGeometry();
                geometry.setAttribute("position", new THREE.Float32BufferAttribute(object.vertices, 3));
                if (object.indices) geometry.setIndex(object.indices);
                geometry.computeVertexNormals();
            }
            const material = object.unlit
                ? new THREE.MeshBasicMaterial({ color: new THREE.Color(object.color) })
                : new THREE.MeshLambertMaterial({ color: new THREE.Color(object.color) });
            const mesh = new THREE.Mesh(geometry, material);
            if (object.kind === "box") {
                mesh.position.set(object.x, object.y, object.z);
                mesh.rotation.set(object.rx, object.ry, object.rz);
            } else {
                mesh.position.set(object.position[0], object.position[1], object.position[2]);
                mesh.rotation.set(object.rotation[0], object.rotation[1], object.rotation[2]);
                mesh.scale.set(object.scale[0], object.scale[1], object.scale[2]);
            }
            scene.add(mesh);
            disposable.push(geometry, material);
        }

        renderer.render(scene, camera);

        const ctx = group.programCtx;
        if (ctx) {
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(this.glCanvas, 0, 0, width, height);
        }
        for (const item of disposable) {
            try { item.dispose(); } catch (err) {
            }
        }
        return true;
    }

    resizeGroup(group, baseSize) {
        let width = Math.max(1, Math.round(baseSize * group.cols));
        let height = Math.max(1, Math.round(baseSize * group.rows));
        const scale = Math.min(1, MAX_CANVAS_DIMENSION / Math.max(width, height));
        if (scale < 1) {
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
        }
        if (group.canvas.width === width && group.canvas.height === height) {
            return;
        }
        group.canvas.width = width;
        group.canvas.height = height;
        // three.js r141 allocates WebGL2 texture storage once with the first
        // canvas size. Disposing the texture makes the renderer allocate it
        // again at the new size, so video frames keep uploading for big TVs.
        group.texture.dispose();
        if (group.programActive && group.programCanvas) {
            if (group.glActive && group.glState) {
                this.renderGroupGl(group);
            }
            this.paintProgramCanvas(group);
        } else {
            this.drawNoSignal(group);
        }
    }

    drawNoSignal(group) {
        const ctx = group.ctx;
        const width = group.canvas.width;
        const height = group.canvas.height;
        const shortSide = Math.min(width, height);
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, width, height);

        ctx.fillStyle = "#fff";
        ctx.font = `bold ${Math.max(8, Math.round(shortSide * 0.14))}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("NO SIGNAL", width / 2, height / 2);

        group.texture.needsUpdate = true;
        group.showingVideo = false;
    }

    bindGestureRetry() {
        if (this.gestureRetryBound || typeof document === "undefined") {
            return;
        }
        this.gestureRetryBound = true;

        // Browsers only allow sound after a click or key press. Unlock audio
        // on the first one and restart any muted stream with sound.
        const unlock = () => {
            this.audioUnlocked = true;
            for (const stream of this.streams.values()) {
                if (stream.video) {
                    this.tryPlay(stream, true);
                }
            }
        };

        document.addEventListener("pointerdown", unlock, true);
        document.addEventListener("keydown", unlock, true);
    }

    playbackUrl(stream) {
        // Always play through the proxy, even when the stored URL is a plain
        // stream URL. Playlist child URLs are rewritten by the proxy too.
        return proxiedUrl(stream.url);
    }

    createStream(url) {
        const stream = {
            url,
            video: null,
            hls: null,
            groups: new Set(),
            retryTimer: null,
            lastPlayAttempt: 0,
            targetVolume: 1
        };
        this.streams.set(url, stream);
        this.setupMedia(stream);
        this.bindGestureRetry();
        return stream;
    }

    setupMedia(stream) {
        if (stream.retryTimer !== null) {
            clearTimeout(stream.retryTimer);
            stream.retryTimer = null;
        }

        if (stream.hls) {
            try {
                stream.hls.destroy();
            } catch (e) {
            }
            stream.hls = null;
        }

        if (stream.video) {
            try {
                stream.video.pause();
                stream.video.removeAttribute("src");
                stream.video.load();
            } catch (e) {
            }
            stream.video.remove();
            stream.video = null;
        }

        const video = document.createElement("video");
        video.crossOrigin = "anonymous";
        video.muted = true;
        video.defaultMuted = true;
        video.playsInline = true;
        video.loop = false;
        video.autoplay = true;
        video.preload = "auto";
        video.volume = clamp01(stream.targetVolume);
        // Keep the element in the page (hidden). Some browsers mute or stop
        // detached media, so this keeps sound working.
        video.style.cssText = "position:fixed;left:-10px;top:-10px;width:1px;height:1px;opacity:0;pointer-events:none";
        if (document.body) {
            document.body.appendChild(video);
        }
        stream.video = video;

        const playbackUrl = this.playbackUrl(stream);

        if (Hls.isSupported()) {
            const hls = new Hls({
                enableWorker: true,
                lowLatencyMode: false,
                liveSyncDurationCount: 3,
                liveMaxLatencyDurationCount: 10,
                maxLiveSyncPlaybackRate: 1.5,
                backBufferLength: 30
            });
            stream.hls = hls;

            hls.on(Hls.Events.ERROR, (event, data) => {
                if (!data || stream.hls !== hls) {
                    return;
                }
                if (!data.fatal) {
                    if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
                        this.tryPlay(stream);
                    }
                    return;
                }
                if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                    try {
                        hls.recoverMediaError();
                        return;
                    } catch (e) {
                    }
                }

                console.warn("[TV] stream error:", stream.url, data.type, data.details);
                this.scheduleRetry(stream);
            });

            hls.loadSource(playbackUrl);
            hls.attachMedia(video);
        } else {
            video.src = playbackUrl;
        }

        video.addEventListener("error", () => {
            if (stream.video === video) {
                this.scheduleRetry(stream);
            }
        });

        const play = () => {
            if (stream.video === video) {
                this.tryPlay(stream);
            }
        };
        video.addEventListener("loadeddata", play);
        video.addEventListener("canplay", play);
        video.addEventListener("ended", () => {
            if (stream.video !== video) {
                return;
            }
            // VOD: start again from the beginning.
            try {
                video.currentTime = 0;
            } catch (e) {
            }
            this.tryPlay(stream, true);
        });

        this.tryPlay(stream);
    }

    tryPlay(stream, force = false) {
        const video = stream.video;
        if (!video || stream.retryTimer !== null) {
            return;
        }
        if (!video.paused && video.readyState >= 2) {
            if (this.audioUnlocked && video.muted && stream.targetVolume > 0) {
                video.muted = false;
            }
            if (!force) {
                return;
            }
        }

        const now = nowMs();
        if (now - stream.lastPlayAttempt < PLAY_RETRY_MS && video.readyState < 2) {
            return;
        }
        stream.lastPlayAttempt = now;

        video.volume = clamp01(stream.targetVolume);
        video.muted = !this.audioUnlocked || stream.targetVolume <= 0;

        try {
            const result = video.play();
            if (result && typeof result.catch === "function") {
                result.catch(() => {
                    if (stream.video !== video || video.muted) {
                        return;
                    }
                    // Sound needs a click or key press first. Keep the picture
                    // running muted and unlock the sound on the next gesture.
                    this.audioUnlocked = false;
                    video.muted = true;
                    try {
                        const mutedResult = video.play();
                        if (mutedResult && typeof mutedResult.catch === "function") {
                            mutedResult.catch(() => {
                            });
                        }
                    } catch (e) {
                    }
                });
            }
        } catch (e) {
        }
    }

    // Find speaker blocks with the group's speaker ID that connect to any TV
    // tile through data wires.
    refreshGroupSpeakers(world, group) {
        if (!group.speakerId) {
            group.speakerPositions = [];
            return;
        }
        const seen = new Set();
        const positions = [];
        for (const tile of group.tiles) {
            const devices = collectReachableDevices(world, tile);
            for (const device of devices.values()) {
                if (!device.block || !device.block.isSpeaker) continue;
                const key = `${device.x},${device.y},${device.z}`;
                if (seen.has(key)) continue;
                const state = readBlockState(world, device.x, device.y, device.z);
                if (state.id.trim() !== group.speakerId) continue;
                seen.add(key);
                positions.push({ x: device.x, y: device.y, z: device.z });
            }
        }
        group.speakerPositions = positions;
    }

    groupAudioVolume(group, playerX, playerY, playerZ) {
        if (group.speakerId) {
            let loudest = 0;
            for (const pos of group.speakerPositions || []) {
                const dx = playerX - (pos.x + 0.5);
                const dy = playerY - (pos.y + 0.5);
                const dz = playerZ - (pos.z + 0.5);
                const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
                const falloff = distance >= AUDIO_RANGE ? 0 : 1 - distance / AUDIO_RANGE;
                loudest = Math.max(loudest, falloff * falloff);
            }
            return loudest;
        }
        const nearest = group.nearestDistance;
        const falloff = nearest >= AUDIO_RANGE ? 0 : 1 - nearest / AUDIO_RANGE;
        return falloff * falloff;
    }

    applyStreamAudio(stream) {
        const video = stream.video;
        if (!video) {
            return;
        }
        const volume = clamp01(stream.targetVolume);
        video.volume = volume;

        if (volume <= 0) {
            // Player is out of hearing range: stop the sound and the playback.
            video.muted = true;
            if (!video.paused && !stream.speakerConfigured) {
                try {
                    video.pause();
                } catch (e) {
                }
            }
            return;
        }

        if (this.audioUnlocked) {
            video.muted = false;
            if (video.paused) {
                this.tryPlay(stream);
            }
        } else {
            video.muted = true;
        }
    }

    scheduleRetry(stream) {
        if (stream.retryTimer !== null) {
            return;
        }
        stream.retryTimer = setTimeout(() => {
            stream.retryTimer = null;
            if (stream.groups.size === 0) {
                return;
            }
            this.setupMedia(stream);
        }, RETRY_DELAY_MS);
    }

    destroyStream(stream) {
        this.streams.delete(stream.url);
        if (stream.retryTimer !== null) {
            clearTimeout(stream.retryTimer);
            stream.retryTimer = null;
        }
        if (stream.hls) {
            try {
                stream.hls.destroy();
            } catch (e) {
            }
            stream.hls = null;
        }
        if (stream.video) {
            try {
                stream.video.pause();
                stream.video.removeAttribute("src");
                stream.video.load();
            } catch (e) {
            }
            stream.video.remove();
            stream.video = null;
        }
    }

    keepLiveSync(stream) {
        const hls = stream.hls;
        const video = stream.video;
        if (!hls || !video || video.paused || video.seeking || video.readyState < 2) {
            return;
        }

        const level = hls.levels ? hls.levels[hls.currentLevel] : null;
        const details = level ? level.details : null;
        if (!details || !details.live) {
            if (video.playbackRate !== 1) {
                try {
                    video.playbackRate = 1;
                } catch (e) {
                }
            }
            return;
        }

        const livePos = hls.liveSyncPosition;
        if (typeof livePos !== "number" || !Number.isFinite(livePos)) {
            return;
        }

        const drift = livePos - video.currentTime;
        if (drift > 10) {
            // Too far behind the live edge: jump forward instead of drifting.
            try {
                video.currentTime = Math.max(0, livePos - 1);
            } catch (e) {
            }
        } else if (drift > 1.5) {
            // Slightly behind: play a little faster until back in sync.
            const rate = Math.min(1.25, 1 + drift * 0.05);
            if (Math.abs(video.playbackRate - rate) > 0.01) {
                try {
                    video.playbackRate = rate;
                } catch (e) {
                }
            }
        } else if (drift < 0.5 && video.playbackRate > 1) {
            try {
                video.playbackRate = 1;
            } catch (e) {
            }
        }
    }

    startStream(group, url) {
        this.stopStream(group);
        group.url = url;
        group.showingVideo = false;
        group.programActive = false;
        group.glActive = false;

        if (!url) {
            this.drawNoSignal(group);
            return;
        }

        let stream = this.streams.get(url);
        if (!stream) {
            stream = this.createStream(url);
        }
        stream.groups.add(group);
        group.stream = stream;
        this.drawNoSignal(group);
    }

    stopStream(group) {
        const stream = group.stream;
        group.stream = null;
        group.showingVideo = false;

        if (!stream) {
            return;
        }

        stream.groups.delete(group);
        if (stream.groups.size === 0) {
            this.destroyStream(stream);
        }
    }

    updateGroupRange(group, playerX, playerY, playerZ) {
        let nearest = Infinity;
        for (const tile of group.tiles) {
            if (!this.isChunkLoadedAt(this.getWorld(), tile.x, tile.z)) {
                continue;
            }
            const dx = playerX - (tile.x + 0.5);
            const dy = playerY - (tile.y + 0.5);
            const dz = playerZ - (tile.z + 0.5);
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (distance < nearest) {
                nearest = distance;
            }
        }
        group.nearestDistance = nearest;
    }

    update() {
        const world = this.getWorld();

        if (!world) {
            if (this.tiles.size > 0 || this.groups.size > 0) {
                this.clear();
            }
            return;
        }

        const now = nowMs();
        const checkUrl = now - this.lastUrlCheck >= URL_CHECK_INTERVAL_MS;
        if (checkUrl) {
            this.lastUrlCheck = now;
            this.validateTiles(world);
            this.refreshGroups(world, true);
        } else if (this.groupsDirty) {
            this.refreshGroups(world);
        }

        const player = this.minecraft ? this.minecraft.player : null;
        const playerX = player ? player.x : null;
        const playerY = player ? player.y : null;
        const playerZ = player ? player.z : null;

        for (const group of this.groups.values()) {
            let nearest = Infinity;
            if (playerX !== null) {
                this.updateGroupRange(group, playerX, playerY, playerZ);
                nearest = group.nearestDistance;
            }

            const visible = nearest <= VIEW_RANGE;
            if (!visible) {
                group.root.visible = false;
                this.stopStream(group);
                continue;
            }

            group.root.visible = true;

            if (playerX !== null) {
                this.resizeGroup(group, screenSizeForDistance(nearest));
            }

            if (checkUrl && group.url && !group.stream) {
                this.startStream(group, group.url);
            }
        }

        if (playerX !== null) {
            for (const stream of this.streams.values()) {
                let loudest = 0;
                let speakerConfigured = false;
                for (const group of stream.groups) {
                    if (group.speakerId) {
                        speakerConfigured = true;
                    }
                    loudest = Math.max(loudest, this.groupAudioVolume(group, playerX, playerY, playerZ));
                }
                stream.targetVolume = loudest;
                stream.speakerConfigured = speakerConfigured;
                this.applyStreamAudio(stream);
            }
        }

        if (now - this.lastDraw < DRAW_INTERVAL_MS) {
            return;
        }
        this.lastDraw = now;

        for (const group of this.groups.values()) {
            if (!group.root.visible) {
                continue;
            }

            if (group.programActive && group.programCanvas) {
                const ctx = group.ctx;
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(group.programCanvas, 0, 0, group.canvas.width, group.canvas.height);
                group.texture.needsUpdate = true;
                group.showingVideo = false;
                continue;
            }

            const stream = group.stream;
            const video = stream ? stream.video : null;

            if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
                if (video.paused && stream.targetVolume > 0) {
                    this.tryPlay(stream);
                }

                this.keepLiveSync(stream);

                const ctx = group.ctx;
                ctx.imageSmoothingEnabled = true;
                ctx.drawImage(video, 0, 0, group.canvas.width, group.canvas.height);
                group.texture.needsUpdate = true;
                group.showingVideo = true;
            } else if (group.showingVideo) {
                this.drawNoSignal(group);
            }
        }
    }
}
