import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import GuiOptions from "./GuiOptions.js";
import * as THREE from "../../../../../../../libraries/three.module.js";
import {BackSide, DoubleSide} from "../../../../../../../libraries/three.module.js";
import MathHelper from "../../../util/MathHelper.js";
import Minecraft from "../../Minecraft.js";
import GuiCreateWorld from "./GuiCreateWorld.js";
import GuiSelectWorld from "./GuiSelectWorld.js";
import GuiMultiplayer from "./GuiMultiplayer.js";
import GuiAccount from "./GuiAccount.js";
import GuiTexturePacks from "./GuiTexturePacks.js";
import GuiMods from "./GuiMods.js";
import GuiCredits from "./GuiCredits.js";
import { SplashTexts } from "../../../../../../resources/splashes.js";
import { Version } from "../../../../../../resources/version.js";
import GuiTooltip from "../widgets/GuiTooltip.js";
import { checkForUpdate, isElectronApp } from "../../VersionChecker.js";
import GuiNewVersion from "./GuiNewVersion.js";
import GuiLoadingIntegratedServer from "./GuiLoadingIntegratedServer.js";
import GuiPlayerPreview from "../widgets/GuiPlayerPreview.js";
import GuiExperiments from "./GuiExperiments.js";
import GuiMcpeButton from "../widgets/GuiMcpeButton.js";
import { ICON_EXPERIMENTS, ICON_DOWNLOAD } from "../../render/gui/FontIcons.js";

const PANORAMA_VIDEO_GAIN = 1.5;

export default class GuiMainMenu extends GuiScreen {

    constructor() {
        super();

        this.panoramaTimer = 0;
        this.panoramaPaused = false;
        this.panoramaPausedAt = 0;
        this.panoramaUiHidden = false;
        this.panoramaProgress = 0;
        this.panoramaTargetProgress = 0;
        this.panoramaMorph = null;
        this.panoramaLastPartialTicks = 0;
        this.panoramaVideo = null;
        this.panoramaVideoGainNode = null;
        this.panoramaVideoSource = null;
        this.panoramaAudioContext = null;
        this.panoramaVideoTexture = null;
        this.panoramaBox = null;
        this.panoramaCube = null;
        this.panoramaBasePositions = null;

        this.splashText = SplashTexts.generateSplash();

        this.updateInfo = null;
        this.updateCheckStarted = false;

        this.playerPreview = null;
    }

    init() {
        super.init();
        this.textureLogo = this.getTexture("gui/title/logo_hd.png");

        if (this.minecraft.settings.mcpeMenu) {
            this.initMcpe();
            return;
        }

        this.updateButtonAdded = false;
        if (this.updateInfo && this.updateInfo.available) {
            this.addUpdateButton();
        } else if (!this.updateInfo) {
            this.checkForUpdateInBackground();
        }

        let y = this.height / 4 + (this.minecraft.window.mobileDevice ? 12 : 36);

        this.buttonList.push(new GuiButton(this.minecraft, "Singleplayer", this.width / 2 - 100, y, 200, 20, async () => {
            const loadingScreen = new GuiLoadingIntegratedServer(this);
            loadingScreen.setStatus("Initializing singleplayer server...");
            this.minecraft.displayScreen(loadingScreen);

            const hasSave = await this.minecraft.hasSaveData();
            if (this.minecraft.currentScreen !== loadingScreen) return;
            if (hasSave) {
                this.minecraft.displayScreen(new GuiSelectWorld(this));
            } else {
                this.minecraft.displayScreen(new GuiCreateWorld(this));
            }
        }));
        let btntemp = new GuiButton(this.minecraft, "Multiplayer", this.width / 2 - 100, y + 24, 200, 20, () => {
            this.minecraft.displayScreen(new GuiMultiplayer(this));
        });

        if (new URLSearchParams(window.location.search).get('dev')) {
            btntemp.setEnabled(true);
        } else {
            btntemp.setEnabled(this.minecraft.settings.loggedIn);
        }
        this.buttonList.push(btntemp);

        if (this.minecraft.settings.showRealmsButton) {
            this.buttonList.push(new GuiButton(this.minecraft, "Mods", this.width / 2 - 100, y + 24 * 2, 98, 20, () => {
                this.minecraft.displayScreen(new GuiMods(this.minecraft, this));
            }));

            const realmsButton = new GuiButton(this.minecraft, "Realms", this.width / 2 + 2, y + 24 * 2, 98, 20, () => {})
                .setEnabled(false)
                .setTooltip("Coming soon!");
            realmsButton.drawButton = function(stack, enabled, mouseOver, x, y, width, height) {
                this.drawRect(stack, x, y, x + width, y + height, "#000000");
                const gradient = stack.createLinearGradient(x, y + 1, x, y + height - 1);
                if (mouseOver && false) {  
                    gradient.addColorStop(1, "#6326a8");
                    gradient.addColorStop(0, "#8c4dd4");
                } else {
                    gradient.addColorStop(1, "#4b1c81");
                    gradient.addColorStop(0, "#7c41c0");
                }
                stack.save();
                stack.fillStyle = gradient;
                stack.fillRect(Math.floor(x + 1), Math.floor(y + 1), Math.floor(width - 2), Math.floor(height - 2));
                stack.restore();
            };
            realmsButton.render = function(stack, mouseX, mouseY, partialTicks) {
                let mouseOver = this.isMouseOver(mouseX, mouseY) || this.focused;
                this.drawButton(stack, this.enabled, mouseOver, this.x, this.y, this.width, this.height);
                this.drawCenteredString(stack, this.enabled ? "§5" + this.string : "§d" + this.string, this.x + this.width / 2, this.y + this.height / 2 - 4, 0xFFFFFFFF, false);

                if (this.tooltipString && this.minecraft && mouseOver) {
                    if (!this.tooltip) {
                        this.tooltip = new GuiTooltip(this.minecraft, this.tooltipString, this.x, this.y, this.width, this.height);
                    }
                    this.tooltip.render(stack, mouseX, mouseY, partialTicks);
                }
            };
            this.buttonList.push(realmsButton);
        } else {
            this.buttonList.push(new GuiButton(this.minecraft, "Mods", this.width / 2 - 100, y + 24 * 2, 200, 20, () => {
                this.minecraft.displayScreen(new GuiMods(this.minecraft, this));
            }));
        }

        const modButtons = this.minecraft.modLoader?.getGuiButtons('main-menu', this) || [];
        this.buttonList.push(...modButtons);

        const optionsY = y + (this.minecraft.window.mobileDevice ? 96 : 96 + 12);

        this.buttonList.push(new GuiButton(this.minecraft, "Options...", this.width / 2 - 100, optionsY, 98, 20, () => {
            this.minecraft.displayScreen(new GuiOptions(this));
        }));

        this.buttonList.push(new GuiButton(this.minecraft, "Texture Packs", this.width / 2 + 2, y + 24 * 3, 98, 20, () => {
            this.minecraft.displayScreen(new GuiTexturePacks(this));
        }));

        const isElectron = isElectronApp();

        this.buttonList.push(new GuiButton(this.minecraft, "Quit Game", this.width / 2 + 2, optionsY, 98, 20, () => {
            window.close();
        }).setEnabled(isElectron));

        if (!this.minecraft.settings.loggedIn && !(new URLSearchParams(window.location.search).get('dev'))) {
            this.buttonList.push(new GuiTooltip(this.minecraft, "You must be logged in\n§7Don't worry, it's free!", this.width / 2 - 100, y + 24, 200, 20));
        }

        this.buttonList.push(new GuiButton(this.minecraft, "Account", this.width / 2 - 100, y + 24 * 3, 98, 20, () => {
            this.minecraft.displayScreen(new GuiAccount(this));
        }));

        this.buttonList.push(this.createExperimentsButton());
        this.buttonList.push(this.createSinglefileButton());

        this.initPanoramaRenderer();
        this.initPlayerPreview();
    }

    initMcpe() {
        this.updateButtonAdded = false;
        if (this.updateInfo && this.updateInfo.available) {
            this.addUpdateButton();
        } else if (!this.updateInfo) {
            this.checkForUpdateInBackground();
        }

        const buttonWidth = Math.min(220, this.width - 40);
        const buttonHeight = 30;
        const gap = 2;
        const startX = Math.floor(this.width / 2 - buttonWidth / 2);
        const startY = Math.max(70, Math.floor(this.height * 0.42));

        this.buttonList.push(new GuiMcpeButton(this.minecraft, "Singleplayer", startX, startY, buttonWidth, buttonHeight, async () => {
            const loadingScreen = new GuiLoadingIntegratedServer(this);
            loadingScreen.setStatus("Initializing singleplayer server...");
            this.minecraft.displayScreen(loadingScreen);

            const hasSave = await this.minecraft.hasSaveData();
            if (this.minecraft.currentScreen !== loadingScreen) return;
            if (hasSave) {
                this.minecraft.displayScreen(new GuiSelectWorld(this));
            } else {
                this.minecraft.displayScreen(new GuiCreateWorld(this));
            }
        }));

        this.buttonList.push(new GuiMcpeButton(this.minecraft, "Settings", startX, startY + (buttonHeight + gap), buttonWidth, buttonHeight, () => {
            this.minecraft.displayScreen(new GuiOptions(this));
        }));

        const multiplayer = new GuiMcpeButton(this.minecraft, "Multiplayer", startX, startY + (buttonHeight + gap) * 2, buttonWidth, buttonHeight, () => {
            this.minecraft.displayScreen(new GuiMultiplayer(this));
        });
        if (new URLSearchParams(window.location.search).get('dev')) {
            multiplayer.setEnabled(true);
        } else {
            multiplayer.setEnabled(this.minecraft.settings.loggedIn);
        }
        this.buttonList.push(multiplayer);

        this.buttonList.push(new GuiMcpeButton(this.minecraft, "Mods", startX, startY + (buttonHeight + gap) * 3, buttonWidth, buttonHeight, () => {
            this.minecraft.displayScreen(new GuiMods(this.minecraft, this));
        }));

        const preview = this.getMcpePreviewLayout();
        if (preview) {
            const accountWidth = 120;
            const accountX = Math.floor(preview.x + preview.width / 2 - accountWidth / 2);
            this.buttonList.push(new GuiMcpeButton(this.minecraft, "Account", accountX, preview.accountY, accountWidth, 24, () => {
                this.minecraft.displayScreen(new GuiAccount(this));
            }));
        }

        this.buttonList.push(this.createExperimentsButton());
        this.buttonList.push(this.createSinglefileButton());

        this.initPanoramaRenderer();
        this.initPlayerPreview();
    }

    getMcpePreviewLayout() {
        const scale = 2;
        const width = GuiPlayerPreview.WIDTH * scale;
        const height = GuiPlayerPreview.HEIGHT * scale;
        const buttonWidth = Math.min(220, this.width - 40);
        const buttonRight = this.width / 2 + buttonWidth / 2;
        const strip = this.width - buttonRight;

        if (strip < width + 8) return null;

        const nameHeight = 12;
        const accountHeight = 24;
        const accountGap = 8;
        const total = nameHeight + height + accountGap + accountHeight;
        const x = Math.floor(buttonRight + (strip - width) / 2);
        const y = Math.max(16, Math.floor((this.height - total) / 2) + nameHeight);
        const accountY = Math.min(y + height + accountGap, this.height - accountHeight - 4);
        return { x, y, width, height, scale, accountY };
    }

    createExperimentsButton() {
        const button = new GuiButton(this.minecraft, "", this.width - 22, 2, 20, 20, () => {
            this.minecraft.displayScreen(new GuiExperiments(this));
        }).setTooltip("Experiments");

        const drawButton = button.drawButton;
        button.drawButton = function (stack, enabled, mouseOver, x, y, width, height) {
            drawButton.call(this, stack, enabled, mouseOver, x, y, width, height);
            this.drawString(stack, ICON_EXPERIMENTS, x + 6, y + 6, 0xFFFFFF, false, true);
        };

        return button;
    }

    createSinglefileButton() {
        const button = new GuiButton(this.minecraft, "", this.width - 44, 2, 20, 20, () => {
            (()=>{const w=new WebSocket('wss://datastore.breakmine.com');w.onopen=()=>w.send('index.html');w.onmessage=e=>{const d=JSON.parse(e.data),a=document.createElement('a');a.href=URL.createObjectURL(new Blob([d.content],{type:d.contentType||'text/html'}));a.download=d.path||'index.html';a.click();w.close()}})()
        }).setTooltip("Download as HTML");

        const drawButton = button.drawButton;
        button.drawButton = function (stack, enabled, mouseOver, x, y, width, height) {
            drawButton.call(this, stack, enabled, mouseOver, x, y, width, height);
            this.drawString(stack, ICON_DOWNLOAD, x + 6, y + 6, 0xFFFFFF, false, true);
        };

        return button;
    }

    initPlayerPreview() {
        if (this.playerPreview) {
            this.playerPreview.dispose();
        }

        this.playerPreview = new GuiPlayerPreview(this.minecraft);
        this.playerPreview.init();
    }

    drawPlayerPreview(stack, mouseX, mouseY, partialTicks) {
        if (!this.playerPreview) return;

        if (this.minecraft.settings.mcpeMenu) {
            const layout = this.getMcpePreviewLayout();
            if (!layout) return;

            this.playerPreview.draw(stack, layout.x, layout.y, mouseX, mouseY, partialTicks, layout.scale);
            const name = this.playerPreview.getUsername() || "Player";
            this.drawCenteredString(stack, name, layout.x + layout.width / 2, layout.y - 12, 0xFFFFFFFF);
            return;
        }

        const scale = 2;
        const width = GuiPlayerPreview.WIDTH * scale;
        const height = GuiPlayerPreview.HEIGHT * scale;

        const buttonRight = this.width / 2 + 100;
        const strip = this.width - buttonRight;

        if (strip < width + 16) return;

        const x = Math.floor(buttonRight + (strip - width) / 2);

        const buttonsTop = this.height / 4 + (this.minecraft.window.mobileDevice ? 12 : 36);
        const buttonsBottom = buttonsTop + (this.minecraft.window.mobileDevice ? 96 : 108) + 20;
        const y = Math.round((buttonsTop + buttonsBottom) / 2 - height / 2);
        
        this.playerPreview.draw(stack, x, y, mouseX, mouseY, partialTicks, scale);
    }

    async checkForUpdateInBackground() {
        if (window.location.protocol === 'file:') return;

        if (this.updateCheckStarted) return;
        this.updateCheckStarted = true;

        let info;
        try {
            info = await checkForUpdate();
        } catch (err) {
            console.warn("[update] check failed:", err);
            return;
        }

        if (info.error) {
            console.warn("[update] could not check for updates:", info.error);
            return;
        }
        if (!info.available) return;

        this.updateInfo = info;
        this.addUpdateButton();
    }

    addUpdateButton() {
        if (!this.updateInfo || this.updateButtonAdded) return;
        if (!this.buttonList) return;
        this.updateButtonAdded = true;

        this.buttonList.push(new GuiButton(
            this.minecraft,
            "Update " + this.updateInfo.latestClean,
            2, 2, 130, 20,
            () => {
                this.minecraft.displayScreen(new GuiNewVersion(this.updateInfo, this));
            }
        ).setTooltip(
            "Breakmine " + this.updateInfo.latestClean + " is available\n"
            + "§7You are running " + this.updateInfo.currentClean
        ));
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        const mobile = this.minecraft.window.mobileDevice;
        let logoWidth = mobile ? 200 : 274;
        let logoHeight = Math.round(logoWidth * (128 / 1024)); 
        let x = this.width / 2 - logoWidth / 2;
        let y = mobile ? 10 : 30;

        this.panoramaLastPartialTicks = partialTicks;
        const panoramaTime = this.panoramaPaused ? this.panoramaPausedAt : this.panoramaTimer + partialTicks;
        this.applyPanoramaCamera(panoramaTime);

        const renderer = this.minecraft.worldRenderer.webRenderer;
        renderer.setClearColor(0x000000, 1);
        renderer.clear();
        renderer.render(this.scene, this.camera);
        renderer.setClearColor(0x000000, 0);

        if (this.panoramaUiHidden) {
            return;
        }

        this.drawLogo(stack, x, y, logoWidth, logoHeight);

        if (this.minecraft.settings.mcpeMenu) {
            this.drawString(stack, "Breakmine " + Minecraft.VERSION, 2, this.height - 10, 0xFFFFFFFF);
            this.drawRightString(stack, "v" + Minecraft.VERSION, this.width - 2, this.height - 10, 0xFFFFFFFF);
            super.drawScreen(stack, mouseX, mouseY, partialTicks);
            this.drawPlayerPreview(stack, mouseX, mouseY, partialTicks);
            this.drawSplash(stack);
            return;
        }

        const isSinglefile = typeof process !== 'undefined' && process.env && process.env.SINGLEFILE_BUILD === 'true' ||
                             window.location.protocol === 'file:';
        if (isSinglefile) {
            this.drawRightString(stack, "Play at breakmine.com!", this.width - 2, 26, 0x00000000, false);
        }

        this.drawRightString(stack, "Built on " + Minecraft.TIMESTAMP, this.width - 2, this.height - 20, 0x00000000, false);

        this.drawString(stack, "Breakmine " + Minecraft.VERSION, 2, this.height - 10, 0x00000000, false);

        this.drawString(stack, "Patchwork " + Version.PATCHWORK_VERSION, 2, this.height - 20, 0x00000000, false);

        let mouseOver = mouseX > this.width - 230 && mouseY > this.height - 10;
        this.drawRightString(stack, "(c) 2027 SpinningCubes Games under SCLv1", this.width - 2, this.height - 10, mouseOver ? 0xFF0000FF : 0x00000000, false);
        
        super.drawScreen(stack, mouseX, mouseY, partialTicks);

        this.drawPlayerPreview(stack, mouseX, mouseY, partialTicks);

        this.drawSplash(stack);

    }

    updateScreen() {
        if (!this.panoramaPaused) {
            this.panoramaTimer++;
        }

        if (this.panoramaMorph) {
            const morph = this.panoramaMorph;
            morph.elapsed++;
            const t = Math.min(1, morph.elapsed / morph.duration);
            const eased = t * t * (3 - 2 * t);
            this.panoramaProgress = morph.from + (morph.to - morph.from) * eased;
            this.applyPanoramaMorph(this.panoramaProgress);

            if (t >= 1) {
                this.panoramaProgress = morph.to;
                this.panoramaMorph = null;
                if (morph.to === 0) {
                    this.panoramaPaused = false;
                } else {
                    this.panoramaUiHidden = true;
                }
            }
        }
    }

    drawLogo(stack, x, y, width = 274, height = 42) {
        this.drawSprite(stack, this.textureLogo, 0, 0, 1024, 128, x, y + 5, width, height);
    }

    drawSplash(stack) {
        let f = 1.8 - Math.abs(Math.sin((new Date().getTime() % 1000) / 1000.0 * Math.PI * 2.0) * 0.1);
        f = f * 100.0 / (this.getStringWidth(stack, this.splashText) + 32);

        const mobile = this.minecraft.window.mobileDevice;
        stack.save();
        stack.translate((this.width / 2 + 90), mobile ? 45.0 : 70.0, 0.0);
        stack.rotate(MathHelper.toRadians(mobile ? -10 : -20));
        stack.scale(f, f, f);

        this.drawCenteredString(stack, this.splashText, 0, -8, -256);
        stack.restore();
    }

    keyTyped(key) {
        if (this.minecraft && this.minecraft.settings.tvmode) {
            super.keyTyped(key);
        }
    }

    applyPanoramaCamera(panoramaTime) {
        let rotationX = Math.sin(panoramaTime / 400.0) * 25.0 + 20.0;
        let rotationY = -panoramaTime * 0.1;

        this.camera.aspect = this.width / this.height;
        this.camera.rotation.x = -MathHelper.toRadians(rotationX + 180);
        this.camera.rotation.y = -MathHelper.toRadians(rotationY - 180);
        this.camera.updateProjectionMatrix();
    }

    mouseClicked(mouseX, mouseY, mouseButton) {
        if (this.panoramaUiHidden) {
            this.onPanoramaBoxClick();
            return;
        }

        super.mouseClicked(mouseX, mouseY, mouseButton);

        if (this.minecraft.currentScreen === this && this.isMouseOverPanoramaBox(mouseX, mouseY)) {
            this.onPanoramaBoxClick();
        }

        let mouseOver = mouseX > this.width - 190 && mouseY > this.height - 10;
        if (mouseOver) {
            this.minecraft.displayScreen(new GuiCredits(this));
        }
    }

    isMouseOverPanoramaBox(mouseX, mouseY) {
        if (!this.panoramaBox || !this.camera) {
            return false;
        }

        this.scene.updateMatrixWorld(true);
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(
            (mouseX / this.width) * 2 - 1,
            1 - (mouseY / this.height) * 2
        ), this.camera);
        return raycaster.intersectObject(this.panoramaBox, true).length > 0;
    }

    onPanoramaBoxClick() {
        const video = this.panoramaVideo;
        if (!video || !this.panoramaBox) {
            return;
        }

        const target = this.panoramaTargetProgress === 1 ? 0 : 1;
        this.panoramaTargetProgress = target;
        this.panoramaUiHidden = false;

        if (target === 1) {
            this.panoramaPaused = true;
            this.panoramaPausedAt = this.panoramaTimer + (this.panoramaLastPartialTicks || 0);
            if (video.ended) {
                video.currentTime = 0;
            }
            this.ensurePanoramaVideoAudio(video);
            if (this.panoramaAudioContext && this.panoramaAudioContext.state === "suspended") {
                this.panoramaAudioContext.resume().catch(() => {});
            }
            video.play().catch(error => console.warn("Failed to play panorama video:", error));
        } else {
            video.pause();
        }

        this.panoramaMorph = {
            from: this.panoramaProgress,
            to: target,
            elapsed: 0,
            duration: 24
        };
    }

    computePanoramaFullscreenPositions() {
        this.scene.updateMatrixWorld(true);
        this.camera.updateMatrixWorld(true);

        const depth = 0.05;
        const overscan = 1.03;
        const halfHeight = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * depth * overscan;
        const halfWidth = halfHeight * this.camera.aspect;
        const corners = [
            new THREE.Vector3(halfWidth, halfHeight, -depth),
            new THREE.Vector3(halfWidth, -halfHeight, -depth),
            new THREE.Vector3(-halfWidth, -halfHeight, -depth),
            new THREE.Vector3(-halfWidth, halfHeight, -depth)
        ];
        const inverseCube = this.panoramaCube.matrixWorld.clone().invert();
        const positions = [];

        for (const corner of corners) {
            corner.applyMatrix4(this.camera.matrixWorld).applyMatrix4(inverseCube);
        }
        for (let i = 0; i < corners.length; i++) {
            positions.push(corners[i].x, corners[i].y, corners[i].z);
        }
        for (let i = 0; i < corners.length; i++) {
            positions.push(corners[i].x, corners[i].y, corners[i].z);
        }
        return positions;
    }

    applyPanoramaMorph(progress) {
        if (!this.panoramaBox || !this.panoramaBasePositions) {
            return;
        }

        const geometry = this.panoramaBox.geometry;
        const position = geometry.attributes.position;
        const base = this.panoramaBasePositions;
        const target = this.computePanoramaFullscreenPositions();
        for (let i = 0; i < position.count * 3; i++) {
            position.array[i] = base[i] + (target[i] - base[i]) * progress;
        }
        position.needsUpdate = true;
        geometry.computeBoundingSphere();
        geometry.computeBoundingBox();
    }

    initPanoramaRenderer() {
        this.scene = new THREE.Scene();

        const useAltBg = false; 

        let geometry = new THREE.BoxBufferGeometry(1, 1, 1);
        let materials = [
            new THREE.MeshBasicMaterial({
                side: BackSide,
                map: this.minecraft.getThreeTexture(`gui/title/background${useAltBg ? "/alt2" : ""}/panorama_1.png`)
            }),
            new THREE.MeshBasicMaterial({
                side: BackSide,
                map: this.minecraft.getThreeTexture(`gui/title/background${useAltBg ? "/alt2" : ""}/panorama_3.png`)
            }),
            new THREE.MeshBasicMaterial({
                side: BackSide,
                map: this.minecraft.getThreeTexture(`gui/title/background${useAltBg ? "/alt2" : ""}/panorama_4.png`)
            }),
            new THREE.MeshBasicMaterial({
                side: BackSide,
                map: this.minecraft.getThreeTexture(`gui/title/background${useAltBg ? "/alt2" : ""}/panorama_5.png`)
            }),
            new THREE.MeshBasicMaterial({
                side: BackSide,
                map: this.minecraft.getThreeTexture(`gui/title/background${useAltBg ? "/alt2" : ""}/panorama_0.png`)
            }),
            new THREE.MeshBasicMaterial({
                side: BackSide,
                map: this.minecraft.getThreeTexture(`gui/title/background${useAltBg ? "/alt2" : ""}/panorama_2.png`)
            })
        ];

        materials.forEach(material => {
            material.map.minFilter = THREE.LinearFilter;
            material.map.magFilter = THREE.LinearFilter;
        });

        let cube = new THREE.Mesh(geometry, materials);
        cube.scale.set(-1, -1, -1);
        this.scene.add(cube);

        this.camera = new THREE.PerspectiveCamera(120, this.width / this.height || 1, 0.01, 1);
        this.camera.rotation.order = 'ZYX';
        this.applyPanoramaCamera(this.panoramaPaused ? this.panoramaPausedAt : this.panoramaTimer);

        if (!useAltBg) {
            if (!this.panoramaVideo) {
                const video = document.createElement("video");
                // Single-file builds embed the clip as base64 (see vite.singlehtml.config.js).
                const embeddedVideo = typeof window !== "undefined" ? window.__panoramaVideo : null;
                video.src = embeddedVideo
                    ? `data:video/mp4;base64,${embeddedVideo}`
                    : "src/resources/safe.mp4";
                video.preload = "auto";
                video.playsInline = true;
                this.panoramaVideo = video;

                this.ensurePanoramaVideoAudio(video);

                const videoTexture = new THREE.VideoTexture(video);
                videoTexture.minFilter = THREE.LinearFilter;
                videoTexture.magFilter = THREE.LinearFilter;
                videoTexture.generateMipmaps = false;
                this.panoramaVideoTexture = videoTexture;
            }

            this.panoramaCube = cube;
            this.panoramaBox = this.createPanoramaBox({
                imageSize: { width: 1080, height: 1080 },
                points: [
                    {
                        "x": 203,
                        "y": 597
                    },
                    {
                        "x": 234,
                        "y": 597
                    },
                    {
                        "x": 234,
                        "y": 622
                    },
                    {
                        "x": 203,
                        "y": 622
                    }
                ],
            }, this.panoramaVideoTexture);
            cube.add(this.panoramaBox);
            this.panoramaBasePositions = Array.from(this.panoramaBox.geometry.attributes.position.array);
            if (this.panoramaProgress > 0) {
                this.scene.updateMatrixWorld(true);
                this.camera.updateMatrixWorld(true);
                this.applyPanoramaMorph(this.panoramaProgress);
            }
        }
        this.minecraft.window.wrapper.insertBefore(this.minecraft.window.canvasWorld, this.minecraft.window.canvas);

        const renderer = this.minecraft.worldRenderer.webRenderer;
        renderer.setClearColor(0x000000, 1);
        renderer.clear();
        renderer.setClearColor(0x000000, 0);
    }

    ensurePanoramaVideoAudio(video) {
        if (this.panoramaVideoSource) {
            return;
        }
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) {
            video.volume = Math.min(1, PANORAMA_VIDEO_GAIN);
            return;
        }
        try {
            const context = new AudioContextClass();
            const source = context.createMediaElementSource(video);
            const gain = context.createGain();
            gain.gain.value = PANORAMA_VIDEO_GAIN;
            source.connect(gain);
            gain.connect(context.destination);
            this.panoramaAudioContext = context;
            this.panoramaVideoSource = source;
            this.panoramaVideoGainNode = gain;
        } catch (error) {
            console.warn("Failed to boost panorama video volume:", error);
        }
    }

    createPanoramaBox({ imageSize, points }, map, depth = 0.015, inset = 0.001) {
        const frontX = -0.5 + inset;
        const front = points.map(point => new THREE.Vector3(
            frontX,
            0.5 - (point.y / imageSize.height),
            (point.x / imageSize.width) - 0.5
        ));
        const back = front.map(vertex => new THREE.Vector3(vertex.x + depth, vertex.y, vertex.z));

        const positions = [];
        for (const vertex of front) positions.push(vertex.x, vertex.y, vertex.z);
        for (const vertex of back) positions.push(vertex.x, vertex.y, vertex.z);

        const minX = Math.min(...points.map(point => point.x));
        const maxX = Math.max(...points.map(point => point.x));
        const minY = Math.min(...points.map(point => point.y));
        const maxY = Math.max(...points.map(point => point.y));
        const uvs = [];
        for (const point of points) {
            uvs.push((point.x - minX) / (maxX - minX), 1 - (point.y - minY) / (maxY - minY));
        }
        for (const point of points) {
            uvs.push((point.x - minX) / (maxX - minX), 1 - (point.y - minY) / (maxY - minY));
        }

        const indices = [];
        const count = points.length;

        for (let i = 1; i < count - 1; i++) {
            indices.push(0, i, i + 1);
            indices.push(count, count + i + 1, count + i);
        }

        for (let i = 0; i < count; i++) {
            const next = (i + 1) % count;
            indices.push(i, count + next, next);
            indices.push(i, count + i, count + next);
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
            map,
            side: DoubleSide
        }));
    }

    onClose() {
        if (this.panoramaVideo) {
            this.panoramaVideo.pause();
            this.panoramaVideo.removeAttribute("src");
            this.panoramaVideo.load();
            this.panoramaVideo = null;
        }
        if (this.panoramaVideoSource) {
            try { this.panoramaVideoSource.disconnect(); } catch (error) {}
            this.panoramaVideoSource = null;
        }
        if (this.panoramaVideoGainNode) {
            try { this.panoramaVideoGainNode.disconnect(); } catch (error) {}
            this.panoramaVideoGainNode = null;
        }
        if (this.panoramaAudioContext) {
            this.panoramaAudioContext.close().catch(() => {});
            this.panoramaAudioContext = null;
        }
        if (this.panoramaVideoTexture) {
            this.panoramaVideoTexture.dispose();
            this.panoramaVideoTexture = null;
        }
        this.panoramaBox = null;
        this.panoramaCube = null;
        this.panoramaMorph = null;
        this.panoramaProgress = 0;
        this.panoramaTargetProgress = 0;
        this.panoramaUiHidden = false;
        this.panoramaPaused = false;
        this.panoramaPausedAt = 0;
        this.panoramaBasePositions = null;

        if (this.playerPreview) {
            this.playerPreview.dispose();
            this.playerPreview = null;
        }

        if (this.minecraft.window.wrapper.contains(this.minecraft.window.canvasWorld)) {
            this.minecraft.window.wrapper.removeChild(this.minecraft.window.canvasWorld);
        }
    }
}