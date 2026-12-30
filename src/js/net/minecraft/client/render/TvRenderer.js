import * as THREE from "../../../../../../libraries/three.module.js";
import Hls from "../../../../../../libraries/hls.mjs";
import { BlockRegistry } from "../world/block/BlockRegistry.js";
import BlockTv from "../world/block/type/BlockTv.js";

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
        for (const tile of tiles) {
            const tileUrl = BlockTv.getUrl(world, tile.x, tile.y, tile.z);
            if (tileUrl) {
                url = tileUrl;
                break;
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
            url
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
            stream: null,
            showingVideo: false,
            nearestDistance: Infinity,
            programActive: false,
            programCanvas: null,
            programCtx: null,
            programCols: 0,
            programRows: 0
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

    refreshGroups(world) {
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
            if (!group.stream) {
                this.drawNoSignal(group);
            }
            return true;
        }
        if (!type.startsWith("tv:")) return false;

        const data = message.data && typeof message.data === "object" ? message.data : {};
        const canvas = this.ensureProgramCanvas(group);
        const ctx = group.programCtx;
        const cellW = canvas.width / PROGRAM_GRID;
        const cellH = canvas.height / PROGRAM_GRID;
        const color = parseColor(data.color);
        const gridX = Number(data.x) || 0;
        const gridY = Number(data.y) || 0;

        switch (type) {
            case "tv:clear":
            case "tv:fill": {
                ctx.fillStyle = color;
                ctx.fillRect(0, 0, canvas.width, canvas.height);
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
        if (group.programActive && group.programCanvas) {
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
        ctx.fillStyle = "#06080c";
        ctx.fillRect(0, 0, width, height);

        ctx.fillStyle = "#2b3444";
        ctx.font = `bold ${Math.max(8, Math.round(shortSide * 0.14))}px monospace`;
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
            if (!video.paused) {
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
            this.refreshGroups(world);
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
                let nearest = Infinity;
                for (const group of stream.groups) {
                    if (group.nearestDistance < nearest) {
                        nearest = group.nearestDistance;
                    }
                }
                const falloff = nearest >= AUDIO_RANGE ? 0 : 1 - nearest / AUDIO_RANGE;
                stream.targetVolume = falloff * falloff;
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
