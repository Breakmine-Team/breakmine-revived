import * as THREE from "../../../../../../../libraries/three.module.js";
import BlockRenderType from "../../../util/BlockRenderType.js";
import EnumBlockFace from "../../../util/EnumBlockFace.js";

export default class ItemRenderer {

    constructor(minecraft, window) {
        this.minecraft = minecraft;
        this.window = window;

        this.items = [];
        this.itemSprites = new Map();
        this.cursorItems = [];
        this.cursorSprites = new Map();
        this.dirtyGroups = new Set();
        this.zIndex = 0;

        this.revision = 0;
        this.drawnRevision = -1;
        this.cursorRevision = 0;
        this.drawnCursorRevision = -1;
        this.drawnGuiScale = -1;
        this.drawnCanvasWidth = -1;
        this.drawnCanvasHeight = -1;
        this.drawnItemsWidth = -1;
        this.drawnItemsHeight = -1;
        this.drawnAtlasImage = null;
    }

    initialize() {
        this.camera = new THREE.OrthographicCamera(0, 0, 0, 0, -15, 15);
        this.camera.rotation.order = 'ZYX';
        this.camera.up = new THREE.Vector3(0, 1, 0);

        this.scene = new THREE.Scene();
        this.scene.matrixAutoUpdate = false;

        this.webRenderer = new THREE.WebGLRenderer({
            canvas: this.window.canvasItems,
            antialias: true
        });

        this.webRenderer.setSize(this.window.width, this.window.height);
        this.webRenderer.shadowMap.enabled = true;
        this.webRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.webRenderer.autoClear = false;
        this.webRenderer.sortObjects = false;
        this.webRenderer.setClearColor(0x000000, 0);
        this.webRenderer.clear();

        // The item held on the inventory cursor gets its own layer so it can
        // be drawn after the stack count text, above it.
        this.cursorScene = new THREE.Scene();
        this.cursorScene.matrixAutoUpdate = false;
        this.cursorCanvas = document.createElement('canvas');
        this.cursorWebRenderer = new THREE.WebGLRenderer({
            canvas: this.cursorCanvas,
            antialias: true
        });
        this.cursorWebRenderer.setSize(this.window.width, this.window.height);
        this.cursorWebRenderer.autoClear = false;
        this.cursorWebRenderer.sortObjects = false;
        this.cursorWebRenderer.setClearColor(0x000000, 0);
        this.cursorWebRenderer.clear();

        this.canvas2d = document.createElement('canvas');
        this.ctx2d = this.canvas2d.getContext('2d');
        this.ctx2d.imageSmoothingEnabled = false;

        this.tintCanvas = document.createElement('canvas');
        this.tintCanvas.width = 16;
        this.tintCanvas.height = 16;
        this.tintCtx = this.tintCanvas.getContext('2d');
        this.tintCtx.imageSmoothingEnabled = false;
    }

    render(partialTicks) {
        let atlas = this.minecraft.worldRenderer?.textureAtlas;
        let image = (atlas && atlas.isLoaded()) ? atlas.canvas : null;
        let fallbackImage = this.minecraft.worldRenderer?.textureTerrain?.image;
        let guiScale = Math.min(this.window.scaleFactor, 4);

        let needsRedraw = this.revision !== this.drawnRevision
            || guiScale !== this.drawnGuiScale
            || this.canvas2d.width !== this.drawnCanvasWidth
            || this.canvas2d.height !== this.drawnCanvasHeight
            || this.window.canvasItems.width !== this.drawnItemsWidth
            || this.window.canvasItems.height !== this.drawnItemsHeight
            || image !== this.drawnAtlasImage;

        if (needsRedraw) {
            this.drawnRevision = this.revision;
            this.drawnGuiScale = guiScale;
            this.drawnCanvasWidth = this.canvas2d.width;
            this.drawnCanvasHeight = this.canvas2d.height;
            this.drawnItemsWidth = this.window.canvasItems.width;
            this.drawnItemsHeight = this.window.canvasItems.height;
            this.drawnAtlasImage = image;

            this.webRenderer.clear();

            this.updateCamera();
            if (this.scene.children.length > 0) {
                this.webRenderer.render(this.scene, this.camera);
            }

            this.ctx2d.clearRect(0, 0, this.canvas2d.width, this.canvas2d.height);
            if (image || fallbackImage) {
                this.ctx2d.save();
                this.ctx2d.scale(guiScale, guiScale);

                let sorted = Array.from(this.itemSprites.values()).sort((a, b) => a.zIndex - b.zIndex);
                for (const entry of sorted) {
                    this._drawSprite(entry, image || fallbackImage);
                }

                this.ctx2d.restore();
            }
        }

        this.renderCursorScene();
    }

    updateCamera() {
        this.camera.left = -this.window.width / 2;
        this.camera.right = this.window.width / 2;
        this.camera.top = this.window.height / 2;
        this.camera.bottom = -this.window.height / 2;
        this.camera.setViewOffset(this.window.width, this.window.height, this.window.width / 2, this.window.height / 2, this.window.width, this.window.height);
        this.camera.updateProjectionMatrix();
    }

    renderCursorScene() {
        const targetWidth = this.window.canvasItems.width || this.window.width;
        const targetHeight = this.window.canvasItems.height || this.window.height;
        let resized = false;
        if (this.cursorCanvas.width !== targetWidth || this.cursorCanvas.height !== targetHeight) {
            this.cursorWebRenderer.setSize(targetWidth, targetHeight);
            resized = true;
        }

        if (!resized && this.cursorRevision === this.drawnCursorRevision) {
            return;
        }

        this.drawnCursorRevision = this.cursorRevision;
        this.cursorWebRenderer.clear();
        if (this.cursorScene.children.length > 0) {
            this.updateCamera();
            this.cursorWebRenderer.render(this.cursorScene, this.camera);
        }
    }

    // Drawn by the container screen after the slot count text: the held item
    // sits above those numbers instead of under them.
    renderCursor(stack) {
        if (this.cursorScene.children.length > 0) {
            this.renderCursorScene();
            stack.save();
            stack.setTransform(1, 0, 0, 1, 0, 0);
            stack.drawImage(this.cursorCanvas, 0, 0, this.window.canvas.width, this.window.canvas.height);
            stack.restore();
        }

        if (this.cursorSprites.size === 0) {
            return;
        }

        let atlas = this.minecraft.worldRenderer?.textureAtlas;
        let image = (atlas && atlas.isLoaded()) ? atlas.canvas : this.minecraft.worldRenderer?.textureTerrain?.image;
        if (!image) {
            return;
        }

        for (const entry of this.cursorSprites.values()) {
            this._drawSprite(entry, image, stack);
        }
    }

    
    hasBlockItems() {
        return this.scene.children.length > 0;
    }

    
    hasSprites() {
        return this.itemSprites.size > 0;
    }

    prepareRender(groupId) {
        if (this.dirtyGroups.has(groupId)) {
            this.dirtyGroups.delete(groupId);
            this.destroy(groupId);
        }
    }

    renderItemInGui(groupId, renderId, block, x, y, brightness = 1, world = this.minecraft.world, itemStack = null) {
        if (block.getRenderType() === BlockRenderType.BLOCK) {
            this._renderBlockInGui(groupId, renderId, block, x, y, brightness);
        } else {
            this._renderSpriteInGui(groupId, renderId, block, x, y, brightness, world, itemStack);
        }
    }

    _isCursorLayer(groupId, renderId) {
        return groupId === 'inventory' && renderId === 'cursor';
    }

    _renderBlockInGui(groupId, renderId, block, x, y, brightness) {
        let pairId = groupId + ':' + renderId;
        let cursor = this._isCursorLayer(groupId, renderId);
        let items = cursor ? this.cursorItems : this.items;
        let scene = cursor ? this.cursorScene : this.scene;
        let meta = items[pairId];
        if (typeof meta === "undefined") {
            let meta = {};

            let group = new THREE.Group();
            this.minecraft.worldRenderer.blockRenderer.renderGuiBlock(group, block, x, y, 10, brightness);
            group.position.z = this.zIndex;
            group.updateMatrix();
            scene.add(group);

            meta.renderId = renderId;
            meta.groupId = groupId;
            meta.group = group;
            meta.brightness = brightness;
            meta.typeId = block.getId();
            meta.x = x;
            meta.y = y;
            meta.zIndex = this.zIndex;
            meta.dirty = false;
            items[pairId] = meta;
            if (cursor) {
                this.cursorRevision++;
            } else {
                this.revision++;
            }
        } else {
            if (meta.dirty || meta.typeId !== block.getId() || meta.x !== x || meta.y !== y || meta.brightness !== brightness || meta.zIndex !== this.zIndex) {
                scene.remove(meta.group);
                delete items[pairId];
                this._renderBlockInGui(groupId, renderId, block, x, y, brightness);
            }
        }
    }

    _renderSpriteInGui(groupId, renderId, block, x, y, brightness, world = this.minecraft.world, itemStack = null) {
        let pairId = groupId + ':' + renderId;
        let cursor = this._isCursorLayer(groupId, renderId);
        let sprites = cursor ? this.cursorSprites : this.itemSprites;
        let textureName = block.getTextureForFace(EnumBlockFace.NORTH, undefined, 0, 0, 0, world);
        const stackColor = itemStack && typeof itemStack.getColor === 'function' ? itemStack.getColor() : null;
        const tint = stackColor !== null && stackColor !== undefined
            ? stackColor
            : block.getColor(null, 0, 0, 0, EnumBlockFace.NORTH);
        let existing = sprites.get(pairId);

        if (existing && existing.block.getId() === block.getId()
            && existing.x === x && existing.y === y
            && existing.brightness === brightness && existing.zIndex === this.zIndex
            && existing.textureName === textureName && existing.tint === tint) {
            return;
        }

        sprites.set(pairId, {
            groupId,
            renderId,
            block,
            x,
            y,
            brightness,
            zIndex: this.zIndex,
            textureName,
            tint
        });
        if (cursor) {
            this.cursorRevision++;
        } else {
            this.revision++;
        }
    }

    _drawSprite(entry, image, ctx = this.ctx2d) {
        let { block, x, y, brightness, textureName, tint } = entry;

        let sx, sy, sw, sh;
        let atlas = this.minecraft.worldRenderer?.textureAtlas;

        if (atlas && atlas.isLoaded() && atlas.canvas === image) {
            let coords = atlas.getTextureCoords(textureName);
            sx = coords.x;
            sy = coords.y;
            sw = 16;
            sh = 16;
        } else {
            let textureIndex = block.getTextureForFace(EnumBlockFace.NORTH);
            let texPerRow = 16;
            let spriteSize = 16;
            sx = (textureIndex % texPerRow) * spriteSize;
            sy = Math.floor(textureIndex / texPerRow) * spriteSize;
            sw = spriteSize;
            sh = spriteSize;
        }

        let color = tint !== undefined && tint !== null
            ? tint
            : block.getColor(null, 0, 0, 0, EnumBlockFace.NORTH);
        let isTinted = color !== 0xffffff;

        ctx.save();
        ctx.globalAlpha = Math.min(1, Math.max(0, brightness));

        if (isTinted) {
            let red = color >> 16 & 255;
            let green = color >> 8 & 255;
            let blue = color & 255;

            let tctx = this.tintCtx;
            tctx.globalCompositeOperation = 'source-over';
            tctx.globalAlpha = 1;
            tctx.clearRect(0, 0, 16, 16);
            tctx.drawImage(image, sx, sy, sw, sh, 0, 0, 16, 16);
            tctx.globalCompositeOperation = 'multiply';
            tctx.fillStyle = `rgb(${red},${green},${blue})`;
            tctx.fillRect(0, 0, 16, 16);
            tctx.globalCompositeOperation = 'destination-in';
            tctx.drawImage(image, sx, sy, sw, sh, 0, 0, 16, 16);

            ctx.drawImage(this.tintCanvas, x - 8, y - 8);
        } else {
            ctx.drawImage(image, sx, sy, sw, sh, x - 8, y - 8, 16, 16);
        }
        ctx.restore();
    }

    rebuildAllItems() {
        for (let i in this.items) {
            this.items[i].dirty = true;
        }
        for (let i in this.cursorItems) {
            this.cursorItems[i].dirty = true;
        }
        this.itemSprites.clear();
        this.cursorSprites.clear();
        this.revision++;
        this.cursorRevision++;
    }

    reset() {
        for (let i in this.items) {
            this.scene.remove(this.items[i].group);
        }
        for (let i in this.cursorItems) {
            this.cursorScene.remove(this.cursorItems[i].group);
        }
        this.items = [];
        this.cursorItems = [];
        this.itemSprites.clear();
        this.cursorSprites.clear();
        this.webRenderer.clear();
        this.cursorWebRenderer.clear();
        this.ctx2d.clearRect(0, 0, this.canvas2d.width, this.canvas2d.height);
        this.revision++;
        this.cursorRevision++;
    }

    scheduleDirty(groupId) {
        this.dirtyGroups.add(groupId);
    }

    destroy(groupId, renderId = null) {
        let changed = false;

        for (let i in this.items) {
            if (this.items[i].groupId === groupId && (renderId === null || this.items[i].renderId === renderId)) {
                this.scene.remove(this.items[i].group);
                delete this.items[i];
                changed = true;
            }
        }
        for (const [key, entry] of this.itemSprites) {
            if (entry.groupId === groupId && (renderId === null || entry.renderId === renderId)) {
                this.itemSprites.delete(key);
                changed = true;
            }
        }
        for (const [key, entry] of this.cursorSprites) {
            if (entry.groupId === groupId && (renderId === null || entry.renderId === renderId)) {
                this.cursorSprites.delete(key);
                changed = true;
            }
        }
        let cursorChanged = false;
        for (let i in this.cursorItems) {
            if (this.cursorItems[i].groupId === groupId && (renderId === null || this.cursorItems[i].renderId === renderId)) {
                this.cursorScene.remove(this.cursorItems[i].group);
                delete this.cursorItems[i];
                cursorChanged = true;
            }
        }

        if (changed) {
            this.revision++;
        }
        if (cursorChanged) {
            this.cursorRevision++;
        }
    }
}
