import { BlockRegistry } from "./world/block/BlockRegistry.js";

export default class CctvManager {

    static MAX_CAMERAS = 20;

    constructor(minecraft) {
        this.minecraft = minecraft;

        this.camera = null;
        this.viewing = false;
        this.networkManager = null;
        this.statusText = null;
    }

    onJoin(networkManager) {
        this.networkManager = networkManager || null;
        this.viewing = false;
        this.camera = null;
        this.updateStatusText();
        this.syncMovementLock();
    }

    onLeave() {
        this.networkManager = null;
        this.viewing = false;
        this.camera = null;
        this.updateStatusText();
        this.syncMovementLock();
    }

    getViewerStack() {
        const inventory = this.minecraft?.player?.inventory;
        if (!inventory || typeof inventory.getItemInSelectedSlot !== "function") return null;

        const stack = inventory.getItemInSelectedSlot();
        if (!stack) return null;
        const empty = typeof stack.isEmpty === "function" ? stack.isEmpty() : !!stack.isEmpty;
        if (empty) return null;
        if (stack.getType() !== BlockRegistry.ITEM_CCTV_VIEWER?.id) return null;

        return stack;
    }

    static sanitizeCameras(list) {
        if (!Array.isArray(list)) return [];

        const cameras = [];
        for (const entry of list) {
            if (cameras.length >= CctvManager.MAX_CAMERAS) break;
            if (!entry || typeof entry !== "object") continue;

            const x = Math.floor(Number(entry.x));
            const y = Math.floor(Number(entry.y));
            const z = Math.floor(Number(entry.z));
            if (![x, y, z].every((value) => Number.isFinite(value))) continue;

            if (cameras.some((cam) => cam.x === x && cam.y === y && cam.z === z)) continue;
            cameras.push({ x, y, z });
        }

        return cameras;
    }

    getCameras(stack = null) {
        const viewer = stack || this.getViewerStack();
        if (!viewer || typeof viewer.getData !== "function") return [];

        const data = viewer.getData();
        return CctvManager.sanitizeCameras(data && data.cameras);
    }

    setCameras(cameras, stack = null) {
        const viewer = stack || this.getViewerStack();
        if (!viewer || typeof viewer.setData !== "function") return false;

        const data = viewer.getData();
        const nextData = data && typeof data === "object" ? { ...data } : {};
        nextData.cameras = CctvManager.sanitizeCameras(cameras);
        viewer.setData(nextData);

        this.minecraft?.player?.inventory?.notifyInventoryChanged?.();
        return true;
    }

    addCamera(pos, stack = null) {
        const viewer = stack || this.getViewerStack();
        if (!viewer) return "no_viewer";
        if (!pos) return "no_viewer";

        const camera = {
            x: Math.floor(Number(pos.x)),
            y: Math.floor(Number(pos.y)),
            z: Math.floor(Number(pos.z))
        };
        if (![camera.x, camera.y, camera.z].every((value) => Number.isFinite(value))) {
            return "no_viewer";
        }

        const cameras = this.getCameras(viewer);
        if (cameras.some((cam) => cam.x === camera.x && cam.y === camera.y && cam.z === camera.z)) {
            return "duplicate";
        }
        if (cameras.length >= CctvManager.MAX_CAMERAS) {
            return "full";
        }

        cameras.push(camera);
        this.setCameras(cameras, viewer);
        return "ok";
    }

    describePairResult(result) {
        switch (result) {
            case "ok": return "Paired CCTV camera.";
            case "duplicate": return "This camera is already paired.";
            case "full": return "This viewer already has " + CctvManager.MAX_CAMERAS + " paired cameras.";
            default: return "Hold a CCTV Viewer to pair a camera.";
        }
    }

    removeCamera(index) {
        if (!Number.isInteger(index) || index < 0) return false;

        const viewer = this.getViewerStack();
        if (!viewer) return false;

        const cameras = this.getCameras(viewer);
        if (index >= cameras.length) return false;

        const removed = cameras[index];
        if (this.isViewingCameraAt(removed.x, removed.y, removed.z)) {
            this.stopViewing();
        }

        cameras.splice(index, 1);
        this.setCameras(cameras, viewer);
        return true;
    }

    viewCamera(index) {
        if (!Number.isInteger(index) || index < 0) return false;

        const cameras = this.getCameras();
        if (index >= cameras.length) return false;

        const camera = cameras[index];
        const world = this.minecraft?.world;
        if (!world || world.getBlockAt(camera.x, camera.y, camera.z) !== BlockRegistry.CCTV_CAMERA?.id) {
            return false;
        }

        const previous = this.camera;
        this.camera = { x: camera.x, y: camera.y, z: camera.z };
        this.viewing = true;

        if (previous) this.markCameraDirty(previous);
        this.markCameraDirty(this.camera);

        this.updateStatusText();
        this.syncMovementLock();
        return true;
    }

    stopViewing() {
        if (!this.viewing && this.camera === null) return;

        const previous = this.camera;
        this.viewing = false;
        this.camera = null;

        if (previous) this.markCameraDirty(previous);

        this.updateStatusText();
        this.syncMovementLock();
    }

    handleState(camera) {
    }

    getCamera() {
        return this.camera;
    }

    isViewing() {
        return this.viewing && this.camera !== null;
    }

    isViewingCameraAt(x, y, z) {
        if (!this.isViewing()) return false;
        return this.camera.x === x && this.camera.y === y && this.camera.z === z;
    }

    toggleView() {
        if (this.isViewing()) {
            this.stopViewing();
            return true;
        }

        const cameras = this.getCameras();
        if (cameras.length === 0) return false;
        return this.viewCamera(0);
    }

    onTick() {
        this.updateStatusText();
        this.syncMovementLock();

        if (!this.viewing) return;

        if (!this.getViewerStack()) {
            this.stopViewing();
            return;
        }

        if (this.isCameraGone()) {
            this.stopViewing();
        }
    }

    isCameraGone() {
        const world = this.minecraft?.world;
        if (!world || !this.camera) return true;

        const provider = world.getChunkProvider?.();
        if (typeof provider?.chunkExists === "function"
            && !provider.chunkExists(this.camera.x >> 4, this.camera.z >> 4)) {
            return false;
        }

        return world.getBlockAt(this.camera.x, this.camera.y, this.camera.z) !== BlockRegistry.CCTV_CAMERA?.id;
    }

    markCameraDirty(camera) {
        const world = this.minecraft?.world;
        if (!world || !camera) return;

        world.setModified?.(
            camera.x, camera.y, camera.z,
            camera.x, camera.y, camera.z
        );
        if (this.minecraft?.worldRenderer) {
            this.minecraft.worldRenderer.flushRebuild = true;
        }
    }

    syncMovementLock() {
        if (!this.minecraft) return;

        if (this.isViewing()) {
            this.minecraft.prohibitMovement?.("cctv");
        } else {
            this.minecraft.allowMovement?.("cctv");
        }
    }

    updateStatusText() {
        const overlay = this.minecraft?.ingameOverlay;
        if (!overlay) return;

        const text = this.isViewing()
            ? `CCTV Camera  ${this.camera.x}, ${this.camera.y}, ${this.camera.z}`
            : "";

        if (text === this.statusText) return;
        this.statusText = text;

        if (text) {
            overlay.setStatusText(text);
        } else {
            overlay.clearStatusText();
        }
    }

    getCameraDirection() {
        const world = this.minecraft?.world;
        const camera = this.camera;
        if (!world || !camera) return 0;

        const data = world.getBlockDataAt?.(camera.x, camera.y, camera.z) || 0;
        return (data >> 1) & 3;
    }

    getViewPosition() {
        if (!this.isViewing()) return null;

        const world = this.minecraft?.world;
        const camera = this.camera;
        if (!world || world.getBlockAt(camera.x, camera.y, camera.z) !== BlockRegistry.CCTV_CAMERA?.id) {
            return null;
        }

        return {
            x: camera.x + 0.5,
            y: camera.y + 0.5,
            z: camera.z + 0.5
        };
    }

    getViewRotation() {
        if (!this.isViewing()) return null;

        const direction = this.getCameraDirection();
        let yaw = 0;
        if (direction === 1) yaw = 90;
        else if (direction === 2) yaw = 180;
        else if (direction === 3) yaw = -90;

        return { yaw: yaw, pitch: 0 };
    }

    notify(message) {
        this.minecraft?.addMessageToChat?.(message);
    }

    send(payload) {
        if (this.networkManager?.connected) {
            this.networkManager.sendJson(payload);
        }
    }
}
