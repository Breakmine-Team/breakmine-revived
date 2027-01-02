import ModelPlayer from "../../model/model/ModelPlayer.js";
import { createCapeGeometry } from "../../CapeGeometry.js";
import EntityRenderer from "../EntityRenderer.js";
import Block from "../../../world/block/Block.js";
import BlockRenderType from "../../../../util/BlockRenderType.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import Tessellator from "../../Tessellator.js";
import * as AuthLib from "../../../network/AuthLib.js";
import { attachArmor, clearArmor, getArmorSignature } from "../../model/ArmorModel.js";
import { getSkinMeta } from "../../SkinLayout.js";
import * as THREE from "../../../../../../../../libraries/three.module.js";

const skinLoadVersions = new Map();

export default class PlayerRenderer extends EntityRenderer {

    static instances = new Set();
    static syncedSlimSkins = new Map();

    static setSlimState(username, slim) {
        const key = String(username || '').toLowerCase();
        if (!key) return;

        const value = slim === true;
        if (PlayerRenderer.syncedSlimSkins.get(key) === value) return;
        PlayerRenderer.syncedSlimSkins.set(key, value);

        for (const renderer of PlayerRenderer.instances) {
            const entity = renderer.lastEntity;
            if (!entity || String(entity.username || '').toLowerCase() !== key) continue;
            renderer.group.buildMeta = undefined;
            renderer.rebuild(entity);
        }
    }

    constructor(worldRenderer) {
        super(new ModelPlayer());

        PlayerRenderer.instances.add(this);
        this.worldRenderer = worldRenderer;

        this.defaultTexture = worldRenderer.minecraft.getThreeTexture('char.png');
        this.defaultTexture.magFilter = THREE.NearestFilter;
        this.defaultTexture.minFilter = THREE.NearestFilter;
        this.textureCharacter = this.defaultTexture;

        this.skinTextures = new Map();
        this.pendingSkinLoads = new Map();
        this.skinMeta = new Map();
        this.lastEntity = null;

        this.capeMesh = null;
        this.capeAngle = 0;

        this.handModel = null;
        this.heldItemMesh = null;
        this.heldItemTextureName = null;
        this.firstPersonGroup = new THREE.Object3D();
        this.worldRenderer.overlay.add(this.firstPersonGroup);

        this.armorMeshes = [];

        this.nametagGroup = new THREE.Object3D();
        this.nametagSprite = null;
        this.nametagTexture = null;
        this.worldRenderer.overlay.add(this.nametagGroup);

        this.shadowGroup = new THREE.Object3D();
        this.shadowSprite = null;
        this.worldRenderer.scene.add(this.shadowGroup);

        this.disposed = false;
    }

    dispose() {
        this.disposed = true;
        PlayerRenderer.instances.delete(this);
        this.lastEntity = null;

        clearArmor(this.armorMeshes);
        this.armorMeshes.length = 0;

        const disposeGroup = (group) => {
            if (!group) return;
            if (group.parent) group.parent.remove(group);
            group.traverse(node => {
                if (!node.isMesh) return;
                if (node.geometry) node.geometry.dispose();
                if (node.material) {
                    if (Array.isArray(node.material)) node.material.forEach(material => material.dispose());
                    else node.material.dispose();
                }
            });
            group.clear();
        };

        disposeGroup(this.firstPersonGroup);
        disposeGroup(this.nametagGroup);
        disposeGroup(this.shadowGroup);

        if (this.nametagTexture) {
            this.nametagTexture.dispose();
            this.nametagTexture = null;
        }
        this.nametagSprite = null;
        this.shadowMesh = null;
        this.capeMesh = null;
        this.handModel = null;
        this.heldItemMesh = null;

        if (this.skinTextures) {
            for (const texture of this.skinTextures.values()) {
                if (texture && texture !== this.defaultTexture) {
                    texture.dispose();
                }
            }
            this.skinTextures.clear();
        }
        if (this.pendingSkinLoads) this.pendingSkinLoads.clear();
        if (this.skinMeta) this.skinMeta.clear();
    }

    static invalidateSkinCache(username) {
        const nextVersion = (skinLoadVersions.get(username) || 0) + 1;
        skinLoadVersions.set(username, nextVersion);
        AuthLib.invalidateApiImage(AuthLib.getSkinPath(username));

        for (const renderer of PlayerRenderer.instances) {
            if (renderer.skinTextures) {
                renderer.skinTextures.delete(username);
            }
            if (renderer.pendingSkinLoads) {
                renderer.pendingSkinLoads.delete(username);
            }
            if (renderer.skinMeta) {
                renderer.skinMeta.delete(String(username).toLowerCase());
            }
            if (renderer.lastEntity) {
                renderer.rebuild(renderer.lastEntity);
            } else {
                renderer.group.buildMeta = undefined;
            }
        }
    }

    getSkinMetaForEntity(entity) {
        const username = entity && entity.username ? entity.username : null;
        const key = username ? String(username).toLowerCase() : null;
        const stored = key ? this.skinMeta.get(key) : null;
        const modern = stored ? stored.modern === true : false;
        const scale = stored ? stored.scale : 1;

        let slim;
        if (entity === this.worldRenderer.minecraft.player) {
            slim = this.worldRenderer.minecraft.settings.isSlimSkin();
        } else {
            const synced = key ? PlayerRenderer.syncedSlimSkins.get(key) : undefined;
            slim = typeof synced === 'boolean' ? synced : (stored ? stored.slim === true : false);
        }

        return { modern, slim: Boolean(slim), scale };
    }

    getSlimSkinState(entity) {
        return this.getSkinMetaForEntity(entity).slim;
    }

    getTextureForEntity(entity) {
        const username = entity && entity.username ? entity.username : null;
        const isSelf = entity === this.worldRenderer?.minecraft?.player;
        const sessionUsername = isSelf ? this.worldRenderer?.minecraft?.getSession?.()?.getProfile?.()?.getUsername?.() : null;
        const effectiveUsername = username || sessionUsername || null;

        if (!effectiveUsername) {
            return this.defaultTexture;
        }

        if (this.skinTextures.has(effectiveUsername)) {
            return this.skinTextures.get(effectiveUsername);
        }

        if (!this.pendingSkinLoads.has(effectiveUsername)) {
            this.pendingSkinLoads.set(effectiveUsername, this.loadSkinTexture(effectiveUsername, entity));
        }

        return this.defaultTexture;
    }

    async loadSkinTexture(username, entity) {
        const skinVersion = skinLoadVersions.get(username) || 0;

        try {
            const image = new Image();
            image.onload = () => {
                if (this.disposed) return;
                if ((skinLoadVersions.get(username) || 0) !== skinVersion) {
                    return;
                }

                const texture = new THREE.CanvasTexture(image);
                texture.magFilter = THREE.NearestFilter;
                texture.minFilter = THREE.NearestFilter;
                texture.generateMipmaps = false;

                this.skinTextures.set(username, texture);
                this.skinMeta.set(String(username).toLowerCase(), getSkinMeta(image));
                this.pendingSkinLoads.delete(username);

                this.group.buildMeta = undefined;
                if (this.lastEntity) {
                    this.rebuild(this.lastEntity);
                }
            };
            image.onerror = () => {
                if (this.disposed) return;
                if ((skinLoadVersions.get(username) || 0) !== skinVersion) {
                    return;
                }

                this.pendingSkinLoads.delete(username);
                this.skinMeta.delete(String(username).toLowerCase());
                this.skinTextures.set(username, this.defaultTexture);
            };
            image.src = await AuthLib.getSkinImageUrl(username);
        } catch (error) {
            if (this.disposed) return null;
            this.pendingSkinLoads.delete(username);
            this.skinMeta.delete(String(username).toLowerCase());
            this.skinTextures.set(username, this.defaultTexture);
            console.warn(`Failed to load skin for ${username}:`, error);
        }

        return null;
    }

    rebuild(entity) {
        this.heldItemMesh = null;
        this.heldItemTextureName = null;

        const skinMeta = this.getSkinMetaForEntity(entity);
        this.model.setSkinLayout(skinMeta.modern, skinMeta.slim, skinMeta.scale);

        let isSelf = entity === this.worldRenderer.minecraft.player;
        let firstPerson = this.worldRenderer.minecraft.settings.thirdPersonView === 0;
        let itemStack = firstPerson && isSelf ? this.worldRenderer.itemToRender : entity.inventory.getItemInSelectedSlot();
        let itemId = itemStack.getType();
        let hasItem = !itemStack.isEmpty();

        if (firstPerson && hasItem && isSelf) {
            super.rebuild(entity);
            clearArmor(this.armorMeshes);

            this.firstPersonGroup.clear();
            let itemGroup = new THREE.Object3D();
            this.firstPersonGroup.add(itemGroup);

            let block = Block.getById(itemId);
            if (block !== null) {
                this.worldRenderer.blockRenderer.renderBlockInFirstPerson(itemGroup, block, entity.getEntityBrightness());

                if (itemGroup.children.length > 0) {
                    let mesh = itemGroup.children[0];
                    mesh.material = mesh.material.clone();
                    Tessellator.applyTileWrap(mesh.material);
                    mesh.material.depthTest = false;
                }
            }
        } else {
            this.tessellator.bindTexture(this.getTextureForEntity(entity));
            super.rebuild(entity);
            clearArmor(this.armorMeshes);

            this.firstPersonGroup.clear();
            this.handModel = this.model.rightArm.clone();
            this.firstPersonGroup.add(this.handModel.bone);

            for (const handNode of this.handModel.bone.children) {
                if (!handNode.isMesh) continue;
                handNode.material = this.tessellator.unlitMaterial.clone();
                handNode.material.depthTest = false;
                if (handNode.userData.overlay) {
                    handNode.material.alphaTest = 0.01;
                    handNode.material.transparent = true;
                    handNode.material.depthWrite = false;
                    handNode.material.side = THREE.FrontSide;
                    handNode.renderOrder = 1;
                }
            }

            attachArmor(this.model, entity.inventory, entity.getEntityBrightness?.() ?? 1, this.armorMeshes, this.worldRenderer.minecraft);

            if (hasItem) {
                let block = Block.getById(itemId);
                if (block !== null) {
                    let group = this.model.rightArm.bone;
                    this.worldRenderer.blockRenderer.renderBlockInHandThirdPerson(group, block, entity.getEntityBrightness());

                    if (group.children.length > 0) {
                        let itemMesh = group.children[group.children.length - 1];
                        itemMesh.material.depthTest = true;
                        itemMesh.material.depthWrite = true;

                        this.heldItemMesh = itemMesh;
                        this.heldItemTextureName = block.getRenderType() === BlockRenderType.ITEM
                            ? this.worldRenderer.blockRenderer.getHeldItemTextureName(block, entity)
                            : null;

                        if (this.heldItemTextureName !== null) {
                            const stackColor = typeof itemStack.getColor === 'function' ? itemStack.getColor() : null;
                            const tint = stackColor !== null && stackColor !== undefined
                                ? stackColor
                                : block.getColor(null, 0, 0, 0, EnumBlockFace.NORTH);
                            if (tint !== 0xffffff) {
                                itemMesh.material.color?.setHex(tint);
                            }
                        }
                    }
                }
            }

            const offhandStack = entity.inventory.getItemInSlot(40);
            if (offhandStack && !offhandStack.isEmpty()) {
                const offBlock = Block.getById(offhandStack.getType());
                if (offBlock !== null) {
                    let offGroup = this.model.leftArm.bone;
                    this.worldRenderer.blockRenderer.renderBlockInHandThirdPerson(offGroup, offBlock, entity.getEntityBrightness());

                    if (offGroup.children.length > 0) {
                        let offMesh = offGroup.children[offGroup.children.length - 1];
                        offMesh.material.depthTest = true;
                        offMesh.material.depthWrite = true;

                        if (offBlock.getRenderType() === BlockRenderType.ITEM) {
                            const offTextureName = this.worldRenderer.blockRenderer.getHeldItemTextureName(offBlock, entity);
                            if (offTextureName !== null) {
                                const stackColor = typeof offhandStack.getColor === 'function' ? offhandStack.getColor() : null;
                                const tint = stackColor !== null && stackColor !== undefined
                                    ? stackColor
                                    : offBlock.getColor(null, 0, 0, 0, EnumBlockFace.NORTH);
                                if (tint !== 0xffffff) {
                                    offMesh.material.color?.setHex(tint);
                                }
                            }
                        }
                    }
                }
            }

        }

        const capeService = this.worldRenderer.minecraft.modLoader?.getService('cape_plus');
        if (capeService) {
            this.capeMesh = null;
            capeService.onRendererRebuilt?.(this, entity);
        } else {
            this.buildCape(entity);
        }
    }

    updateHeldItemTexture(entity) {
        if (!this.heldItemMesh || !this.heldItemTextureName) return;

        const itemStack = entity.inventory.getItemInSelectedSlot();
        const block = Block.getById(itemStack.getType());
        if (!block || block.getRenderType() !== BlockRenderType.ITEM) return;

        const textureName = this.worldRenderer.blockRenderer.getHeldItemTextureName(block, entity);
        if (textureName === this.heldItemTextureName) return;

        if (this.worldRenderer.blockRenderer.updateSpriteItemTexture(this.heldItemMesh.material?.map, textureName)) {
            this.heldItemTextureName = textureName;
        }
    }

    buildCape(entity) {
        this.capeMesh = null;
        this.capeAngle = 0;

        const texture = this.worldRenderer.minecraft.capeManager?.getTexture(entity?.username);
        if (!texture || !this.model?.body?.bone) return;

        const userData = texture.userData || {};
        const geometry = createCapeGeometry(userData.capeWidth || 64, userData.capeHeight || 32);

        const rawBrightness = entity?.getEntityBrightness?.();
        const brightness = Number.isFinite(rawBrightness) ? Math.max(0, Math.min(1, rawBrightness)) : 1;
        const vertexCount = geometry.getAttribute('position').count;
        const baseColors = geometry.getAttribute('color');
        const colors = new Float32Array(vertexCount * 3);
        for (let i = 0; i < vertexCount; i++) {
            const r = baseColors ? baseColors.getX(i) : 1;
            const g = baseColors ? baseColors.getY(i) : 1;
            const b = baseColors ? baseColors.getZ(i) : 1;
            colors[i * 3] = r * brightness;
            colors[i * 3 + 1] = g * brightness;
            colors[i * 3 + 2] = b * brightness;
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

        const material = new THREE.MeshBasicMaterial({
            map: texture,
            vertexColors: true,
            transparent: true,
            alphaTest: 0.5,
            side: THREE.DoubleSide,
            depthWrite: true
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(0, 0, 2.05);
        mesh.castShadow = false;
        mesh.receiveShadow = false;

        this.model.body.bone.add(mesh);
        this.capeMesh = mesh;
    }

    updateCape(entity) {
        if (!this.capeMesh) return;

        const dx = entity.x - entity.prevX;
        const dz = entity.z - entity.prevZ;
        const dy = entity.y - entity.prevY;

        const horizontal = Math.min(0.1, Math.hypot(dx, dz));
        let target = 0.06 + horizontal * 4.0;

        if (dy < 0) {
            target += Math.min(0.8, -dy * 3.0);
        } else {
            target -= Math.min(0.2, dy * 2.0);
        }

        target += Math.sin(entity.ticksExisted * 0.35) * 0.015;
        target = Math.max(0.02, Math.min(1.1, target));

        this.capeAngle += (target - this.capeAngle) * 0.2;
        this.capeMesh.rotation.x = this.capeAngle;
    }

    render(entity, partialTicks) {
        this.lastEntity = entity;

        let swingProgress = entity.swingProgress - entity.prevSwingProgress;
        if (swingProgress < 0.0) {
            swingProgress++;
        }
        this.model.swingProgress = entity.prevSwingProgress + swingProgress * partialTicks;
        this.model.hasItemInHand = !entity.inventory.getItemInSelectedSlot().isEmpty();
        this.model.isSneaking = entity.isSneaking();
        this.model.isSitting = typeof entity.isSitting === 'function' && entity.isSitting() === true;
        this.model.isSleeping = typeof entity.isSleeping === 'function' && entity.isSleeping() === true;
        this.model.isBlocking = typeof entity.isBlocking === 'function' && entity.isBlocking() === true;

        if (entity !== this.worldRenderer.minecraft.player) {
            this.firstPersonGroup.visible = false;
        }

        super.render(entity, partialTicks);

        this.updateHeldItemTexture(entity);
        this.updateCape(entity);
        this.updateOverlaySides(entity, partialTicks);

        const capeService = this.worldRenderer.minecraft.modLoader?.getService('cape_plus');
        capeService?.render?.(this, entity, partialTicks);

        this.renderShadow(entity, partialTicks);

        let isThirdPerson = this.worldRenderer.minecraft.settings.thirdPersonView !== 0;
        const isSelf = entity === this.worldRenderer.minecraft.player;
        const viewingCamera = this.worldRenderer.minecraft.cctvManager?.isViewing() === true;
        const creditsScene = this.worldRenderer.minecraft.creditsScene;

        if ((!isSelf || (isThirdPerson && !viewingCamera)) && creditsScene?.active !== true && entity.username && !entity.isSneaking()) {
            this.renderNametag(entity, partialTicks);
        } else {
            this.nametagGroup.visible = false;
        }
    }

    updateOverlaySides(entity, partialTicks) {
        const camera = this.worldRenderer.camera;
        if (!camera) return;

        const x = entity.prevX + (entity.x - entity.prevX) * partialTicks;
        const y = entity.prevY + (entity.y - entity.prevY) * partialTicks + 1.0;
        const z = entity.prevZ + (entity.z - entity.prevZ) * partialTicks;
        const dx = x - camera.position.x;
        const dy = y - camera.position.y;
        const dz = z - camera.position.z;
        const side = dx * dx + dy * dy + dz * dz <= 49 ? THREE.DoubleSide : THREE.FrontSide;

        this.group.traverse((node) => {
            if (!node.isMesh || !node.userData.overlay || !node.material) return;
            if (node.material.side !== side) node.material.side = side;
        });
    }

    renderShadow(entity, partialTicks) {
        if (this.worldRenderer.shadowsEnabled) {
            this.shadowGroup.visible = false;
            return;
        }

        if (!entity.onGround) {
            this.shadowGroup.visible = false;
            return;
        }

        if (!this.shadowMesh) {
            const texture = this.worldRenderer.minecraft.getThreeTexture('terrain/pack/minecraft/textures/misc/shadow.png');
            if (!texture) {
                this.shadowGroup.visible = false;
                return;
            }

            const material = new THREE.MeshBasicMaterial({
                map: texture,
                transparent: true,
                opacity: 0.5,
                depthWrite: false,
                side: THREE.DoubleSide
            });

            const geometry = new THREE.PlaneGeometry(1, 1);
            this.shadowMesh = new THREE.Mesh(geometry, material);
            this.shadowMesh.rotation.x = -Math.PI / 2;
            this.shadowGroup.add(this.shadowMesh);
        }

        let interpolatedX = entity.prevX + (entity.x - entity.prevX) * partialTicks;
        let interpolatedY = entity.prevY + (entity.y - entity.prevY) * partialTicks;
        let interpolatedZ = entity.prevZ + (entity.z - entity.prevZ) * partialTicks;

        this.shadowGroup.position.set(interpolatedX, interpolatedY + 0.01, interpolatedZ);

        this.shadowGroup.visible = true;
    }

    updateFirstPerson(player) {
        this.prepareModel(player);

        this.firstPersonGroup.visible = true;
    }

    renderRightHand(player, partialTicks) {
        this.updateFirstPerson(player);

        this.model.swingProgress = 0;
        this.model.hasItemInHand = false;
        this.model.isSneaking = false;
        this.model.isSitting = false;
        this.model.setRotationAngles(player, 0, 0, 0, 0, 0, 0);
        this.handModel.copyTransformOf(this.model.rightArm);
        // Keep the first-person hand at its old offset now that the right arm
        // pivot sits on the body side.
        this.handModel.rotationPointX = this.model.rightArm.rotationPointX + 2.0;
        this.handModel.rotationPointZ = this.model.rightArm.rotationPointZ - 2.0;

        this.handModel.render();
    }

    fillMeta(entity, meta) {
        super.fillMeta(entity, meta);

        let firstPerson = this.worldRenderer.minecraft.settings.thirdPersonView === 0;

        meta.firstPerson = firstPerson;
        meta.slim = this.getSlimSkinState(entity);
        meta.itemInHand = firstPerson ? this.worldRenderer.itemToRender : entity.inventory.getItemInSelectedSlot();
        const offhand = entity.inventory.getItemInSlot(40);
        meta.offhand = offhand && !offhand.isEmpty() ? offhand.getType() : 0;
        meta.armor = getArmorSignature(entity.inventory);

        const capeService = this.worldRenderer.minecraft.modLoader?.getService('cape_plus');
        if (capeService?.getVersion) {
            meta.cape = capeService.getVersion(entity);
        }
    }

    renderNametag(entity, partialTicks) {
        if (!this.nametagTexture || this.nametagUsername !== entity.username) {
            this.nametagUsername = entity.username;

            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            const fontRenderer = this.worldRenderer.minecraft.fontRenderer;

            let textWidth = 0;
            for (let i = 0; i < entity.username.length; i++) {
                textWidth += fontRenderer.charWidths[entity.username.charCodeAt(i)] || 6;
            }

            let padX = 4;
            let padY = 2;
            canvas.width = textWidth + padX * 2;
            canvas.height = 8 + padY * 2;

            ctx.imageSmoothingEnabled = false;

            ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            fontRenderer.drawStringRaw(ctx, entity.username, padX, padY, 0xFFFFFF, false, "8", false);

            if (this.nametagTexture) {
                this.nametagTexture.dispose();
            }
            this.nametagTexture = new THREE.CanvasTexture(canvas);
            this.nametagTexture.magFilter = THREE.NearestFilter;
            this.nametagTexture.minFilter = THREE.NearestFilter;
        }

        if (!this.nametagSprite) {
            const material = new THREE.SpriteMaterial({
                map: this.nametagTexture,
                transparent: true,
                depthTest: false
            });
            this.nametagSprite = new THREE.Sprite(material);
            this.nametagGroup.add(this.nametagSprite);
        }

        this.nametagSprite.material.map = this.nametagTexture;

        let interpolatedX = entity.prevX + (entity.x - entity.prevX) * partialTicks;
        let interpolatedY = entity.prevY + (entity.y - entity.prevY) * partialTicks;
        let interpolatedZ = entity.prevZ + (entity.z - entity.prevZ) * partialTicks;

        const nameLift = typeof entity.isSitting === 'function' && entity.isSitting()
            ? 2.0 - ModelPlayer.SEATED_LIFT
            : 2.0;

        this.nametagGroup.position.set(interpolatedX, interpolatedY + nameLift, interpolatedZ);

        const worldScale = 0.016;
        this.nametagSprite.scale.set(
            this.nametagTexture.image.width * worldScale,
            this.nametagTexture.image.height * worldScale,
            1
        );

        this.nametagGroup.visible = true;
        this.nametagSprite.visible = true;
        this.nametagGroup.lookAt(this.worldRenderer.camera.position);
    }

}
