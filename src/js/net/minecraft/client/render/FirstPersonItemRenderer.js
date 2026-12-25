import * as THREE from "../../../../../../libraries/three.module.js";
import Block from "../world/block/Block.js";
import BlockRenderType from "../../util/BlockRenderType.js";
import EnumBlockFace from "../../util/EnumBlockFace.js";
import { applyHeldItemDisplay } from './HeldItemModel.js';
import Tessellator from "./Tessellator.js";

export default class FirstPersonItemRenderer {

    constructor(worldRenderer, offhand = false) {
        this.worldRenderer = worldRenderer;
        this.offhand = offhand;
        this.scene = new THREE.Scene();
        // With shadows enabled the tessellator hands out lambert materials, and
        // this scene has no lights of its own, so the held item would shade to
        // black. Light brightness is applied as the material colour each frame,
        // which an ambient-only light reproduces exactly.
        this.scene.add(new THREE.AmbientLight(0xffffff, 1.0));
        this.camera = new THREE.PerspectiveCamera(70, 1, 0.05, 100);
        this.cameraGroup = new THREE.Object3D();
        this.armTransformGroup = new THREE.Object3D();
        this.armTransformGroup.matrixAutoUpdate = false;
        this.cameraGroup.add(this.armTransformGroup);
        this.scene.add(this.cameraGroup);
        this.itemId = -1;
        this.generatedItem = false;
        this.textureName = null;
        this.spriteTexture = null;
        this.poseMatrix = new THREE.Matrix4();
        this.transformMatrix = new THREE.Matrix4();
        this.viewportSize = new THREE.Vector2();
    }

    clearModel() {
        while (this.armTransformGroup.children.length > 0) {
            const child = this.armTransformGroup.children[0];
            this.armTransformGroup.remove(child);
            child.traverse(node => {
                if (!node.isMesh) return;
                node.geometry?.dispose();
                node.material?.map?.dispose();
                node.material?.dispose();
            });
        }
        this.itemId = -1;
        this.generatedItem = false;
        this.textureName = null;
        this.spriteTexture = null;
    }

    rebuild(itemStack, brightness) {
        this.clearModel();

        const block = Block.getById(itemStack.getType());
        if (!block) return;

        const displayGroup = new THREE.Object3D();
        let model = null;

        if (block.getRenderType() === BlockRenderType.ITEM) {
            model = block.tex === 'trident'
                ? this.worldRenderer.blockRenderer.createTridentItemModel()
                : this.worldRenderer.blockRenderer.createGeneratedItemMesh(block, brightness, true);
            if (!model) return;
            this.generatedItem = true;
            applyHeldItemDisplay(displayGroup, block.tex, false, true, block.itemDisplay?.firstperson_righthand);
            displayGroup.position.multiplyScalar(1 / 16);
            if (block.tex === 'trident') model.scale.multiplyScalar(1 / 16);
        } else {
            const renderer = this.worldRenderer.blockRenderer;
            const meshGroup = new THREE.Object3D();
            renderer.tessellator.startDrawing();
            renderer.renderBlock(null, block, false, 0, 0, 0);
            model = renderer.tessellator.draw(meshGroup);
            model.geometry.center();
            displayGroup.rotation.y = Math.PI / 4;
            displayGroup.scale.setScalar(0.4);
        }

        model.traverse(node => {
            if (!node.isMesh) return;
            node.material = node.material.clone();
            if (this.generatedItem && node.material.map) {
                this.spriteTexture = node.material.map;
            }
            // The clone loses the shader hooks, including the tint filter,
            // so always put them back.
            Tessellator.applyTileWrap(node.material);
            node.material.depthTest = true;
            node.material.depthWrite = true;
            node.renderOrder = 1;
        });
        displayGroup.add(model);
        this.armTransformGroup.add(displayGroup);
        this.itemId = itemStack.getType();
        this.textureName = this.generatedItem
            ? this.worldRenderer.blockRenderer.getHeldItemTextureName(block)
            : null;
    }

    update(itemStack, brightness, equipProgress, swingProgress, partialTicks, currentSwing = null, usingItem = null) {
        const block = Block.getById(itemStack.getType());
        const textureName = block && block.getRenderType() === BlockRenderType.ITEM
            ? this.worldRenderer.blockRenderer.getHeldItemTextureName(block)
            : null;

        if (this.itemId !== itemStack.getType() || this.armTransformGroup.children.length === 0) {
            this.rebuild(itemStack, brightness);
        } else if (textureName !== null && textureName !== this.textureName) {
            if (this.spriteTexture
                && this.worldRenderer.blockRenderer.updateSpriteItemTexture(this.spriteTexture, textureName)) {
                this.textureName = textureName;
            } else {
                this.rebuild(itemStack, brightness);
            }
        }

        this.cameraGroup.visible = true;
        this.cameraGroup.position.set(0, 0, 0);
        this.cameraGroup.rotation.set(0, 0, 0, 'ZYX');
        this.cameraGroup.scale.set(1, 1, 1);

        const player = this.worldRenderer.minecraft.player;
        if (this.worldRenderer.minecraft.settings.viewBobbing) {
            this.worldRenderer.bobbingAnimation(player, this.cameraGroup, partialTicks);
        }

        const pitchArm = player.prevRenderArmPitch + (player.renderArmPitch - player.prevRenderArmPitch) * partialTicks;
        const yawArm = player.prevRenderArmYaw + (player.renderArmYaw - player.prevRenderArmYaw) * partialTicks;
        this.cameraGroup.rotateX((player.rotationPitch - pitchArm) * Math.PI / 1800);
        this.cameraGroup.rotateY((player.rotationYaw - yawArm) * Math.PI / 1800);

        const light = Math.max(0, Math.min(1, Number(brightness) || 0));
        // Sprites are drawn white, so the held item also needs the block's own
        // tint, the same one the item icons use.
        const stackColor = itemStack && typeof itemStack.getColor === 'function' ? itemStack.getColor() : null;
        const tint = stackColor !== null && stackColor !== undefined
            ? stackColor
            : (block ? block.getColor(null, 0, 0, 0, EnumBlockFace.NORTH) : 0xffffff);
        const tintRed = ((tint >> 16 & 255) / 255) * light;
        const tintGreen = ((tint >> 8 & 255) / 255) * light;
        const tintBlue = ((tint & 255) / 255) * light;
        this.armTransformGroup.traverse(node => {
            if (node.isMesh && node.material?.color) {
                node.material.color.setRGB(tintRed, tintGreen, tintBlue);
            }
        });

        const hand = this.offhand ? 'off_hand' : 'main_hand';
        const matrix = this.poseMatrix.identity();
        if (usingItem?.hand === hand) {
            this.applyEatTransform(
                matrix,
                usingItem.remainingTicks,
                partialTicks,
                usingItem.durationTicks
            );
            this.applyItemArmTransform(matrix, equipProgress);
        } else {
            this.applyItemArmTransform(matrix, equipProgress);
        }

        // Pre-1.9 sword blocking: the blocking sword is raised across the view.
        // When the main hand holds a sword, only it gets the block pose.
        const mainStack = player.inventory?.getItemInSelectedSlot?.();
        const mainIsSword = mainStack && !mainStack.isEmpty()
            && Block.getById(mainStack.getType())?.toolType === 'sword';
        const blocking = player.isBlocking?.() === true && block?.toolType === 'sword'
            && (this.offhand ? !mainIsSword : true);
        if (blocking) {
            this.applyBlockTransform(matrix);
        }

        if (!usingItem && currentSwing?.hand === hand) {
            this.applySwingTransform(matrix, swingProgress, currentSwing.animation?.type);
        }
        this.armTransformGroup.matrix.copy(matrix);
        this.armTransformGroup.matrixWorldNeedsUpdate = true;
    }

    applyItemArmTransform(matrix, equipProgress) {
        const x = this.offhand ? -0.56 : 0.56;
        matrix.multiply(this.transformMatrix.makeTranslation(x, -0.52 - (1 - equipProgress) * 0.6, -0.72));
    }

    applyEatTransform(matrix, remainingTicks, partialTicks, durationTicks) {
        const useTicks = (remainingTicks - partialTicks) + 1;
        const useProgress = useTicks / Math.max(1, durationTicks);

        if (useProgress < 0.8) {
            const jiggle = Math.abs(Math.cos(useTicks / 4 * Math.PI)) * 0.1;
            matrix.multiply(this.transformMatrix.makeTranslation(0, jiggle, 0));
        }

        const animation = 1 - Math.pow(useProgress, 27);
        matrix.multiply(this.transformMatrix.makeTranslation(
            animation * 0.6,
            animation * -0.5,
            0
        ));
        matrix.multiply(this.transformMatrix.makeRotationY(animation * 90 * Math.PI / 180));
        matrix.multiply(this.transformMatrix.makeRotationX(animation * 10 * Math.PI / 180));
        matrix.multiply(this.transformMatrix.makeRotationZ(animation * 30 * Math.PI / 180));
    }

    // Vanilla 1.8 first-person block pose: the sword is turned to lie flat
    // across the view. The base pose already carries the item transform, so
    // only the block offset and turns are added here.
    applyBlockTransform(matrix) {
        matrix.multiply(this.transformMatrix.makeTranslation(-0.2, 0.08, 0));
        matrix.multiply(this.transformMatrix.makeRotationX(-102.25 * Math.PI / 180));
        matrix.multiply(this.transformMatrix.makeRotationY(13.365 * Math.PI / 180));
        matrix.multiply(this.transformMatrix.makeRotationZ(78.05 * Math.PI / 180));
        return matrix;
    }

    applySwingTransform(matrix, swingProgress, swingType) {
        const progress = Math.max(0, Math.min(1, swingProgress));
        const type = String(swingType || 'whack').toLowerCase();
        if (type === 'none') {
            return;
        }

        if (type === 'stab') {
            const segment = (value, start, end) => Math.max(0, Math.min(1, (value - start) / (end - start)));
            const inOutSine = value => -(Math.cos(Math.PI * value) - 1) / 2;
            const outBack = value => {
                const x = value - 1;
                return 1 + 2.70158 * x * x * x + 1.70158 * x * x;
            };
            const inOutExpo = value => {
                if (value === 0 || value === 1) return value;
                return value < 0.5
                    ? Math.pow(2, 20 * value - 10) / 2
                    : (2 - Math.pow(2, -20 * value + 10)) / 2;
            };
            const a = inOutSine(segment(progress, 0, 0.05));
            const b = outBack(segment(progress, 0.05, 0.2));
            const c = inOutExpo(segment(progress, 0.4, 1));
            matrix.multiply(this.transformMatrix.makeTranslation(
                0.1 * (a - b),
                -0.075 * (a - c),
                0.65 * (a - b)
            ));
            matrix.multiply(this.transformMatrix.makeRotationX(-70 * (a - c) * Math.PI / 180));
            matrix.multiply(this.transformMatrix.makeTranslation(0, 0, -0.25 * (c - b)));
            return;
        }

        const sqrtSwing = Math.sqrt(progress);
        const sinSqrtSwing = Math.sin(sqrtSwing * Math.PI);
        matrix.multiply(this.transformMatrix.makeTranslation(
            -0.4 * sinSqrtSwing,
            0.2 * Math.sin(sqrtSwing * Math.PI * 2),
            -0.2 * Math.sin(progress * Math.PI)
        ));
        matrix.multiply(this.transformMatrix.makeRotationY((45 - 20 * Math.sin(progress * progress * Math.PI)) * Math.PI / 180));
        matrix.multiply(this.transformMatrix.makeRotationZ(-20 * sinSqrtSwing * Math.PI / 180));
        matrix.multiply(this.transformMatrix.makeRotationX(-80 * sinSqrtSwing * Math.PI / 180));
        matrix.multiply(this.transformMatrix.makeRotationY(-Math.PI / 4));
    }

    render(renderer) {
        if (!this.cameraGroup.visible) return;

        const size = renderer.getSize(this.viewportSize);
        const aspect = size.width / Math.max(1, size.height);
        if (this.camera.aspect !== aspect) {
            this.camera.aspect = aspect;
            this.camera.updateProjectionMatrix();
        }

        this.scene.updateMatrixWorld(true);
        renderer.clearDepth();
        renderer.render(this.scene, this.camera);
    }
}
