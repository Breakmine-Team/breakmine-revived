import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import { BlockRegistry } from "../../world/block/BlockRegistry.js";
import CctvManager from "../../CctvManager.js";

const PAGE_SIZE = 5;

export default class GuiCctvViewer extends GuiScreen {

    constructor(minecraft) {
        super();
        this.minecraft = minecraft;
        this.page = 0;
        this.message = "";
    }

    getCctv() {
        return this.minecraft?.cctvManager || null;
    }

    getCameras() {
        const cctv = this.getCctv();
        return cctv ? cctv.getCameras() : [];
    }

    init() {
        super.init();
        this.rebuild();
    }

    rebuild() {
        this.buttonList = [];

        if (!this.minecraft) return;

        const cctv = this.getCctv();
        if (!cctv) return;

        const centerX = this.width / 2;
        const centerY = this.height / 2;
        const cameras = this.getCameras();

        const pageCount = Math.max(1, Math.ceil(cameras.length / PAGE_SIZE));
        if (this.page >= pageCount) this.page = pageCount - 1;
        if (this.page < 0) this.page = 0;

        const start = this.page * PAGE_SIZE;
        const visible = cameras.slice(start, start + PAGE_SIZE);
        const viewing = cctv.isViewing() ? cctv.getCamera() : null;

        let rowY = centerY - 64;

        for (let i = 0; i < visible.length; i++) {
            const camera = visible[i];
            const index = start + i;
            const isActive = !!viewing
                && viewing.x === camera.x && viewing.y === camera.y && viewing.z === camera.z;
            const marker = isActive ? "\u00a7a" : "";
            const label = `${marker}Camera ${index + 1}  (${camera.x}, ${camera.y}, ${camera.z})`;

            this.buttonList.push(new GuiButton(
                this.minecraft,
                label,
                centerX - 110,
                rowY,
                160,
                20,
                () => {
                    if (isActive) {
                        cctv.stopViewing();
                    } else if (!cctv.viewCamera(index)) {
                        this.message = "That camera is no longer there.";
                    }
                    this.rebuild();
                }
            ));

            this.buttonList.push(new GuiButton(
                this.minecraft,
                "Unpair",
                centerX + 56,
                rowY,
                56,
                20,
                () => {
                    cctv.removeCamera(index);
                    this.rebuild();
                }
            ));

            rowY += 22;
        }

        if (cameras.length === 0) {
            this.message = this.message || "No paired cameras. Right-click a camera to pair it.";
        }

        if (pageCount > 1) {
            const pageY = centerY + 50;

            const previous = new GuiButton(this.minecraft, "<", centerX - 110, pageY, 32, 20, () => {
                this.page = (this.page + pageCount - 1) % pageCount;
                this.rebuild();
            });
            previous.enabled = this.page > 0;
            this.buttonList.push(previous);

            this.buttonList.push(new GuiButton(
                this.minecraft,
                `${this.page + 1} / ${pageCount}`,
                centerX - 40,
                pageY,
                80,
                20,
                () => {
                    this.page = (this.page + 1) % pageCount;
                    this.rebuild();
                }
            ));

            const next = new GuiButton(this.minecraft, ">", centerX + 78, pageY, 32, 20, () => {
                this.page = (this.page + 1) % pageCount;
                this.rebuild();
            });
            next.enabled = this.page < pageCount - 1;
            this.buttonList.push(next);
        }

        this.buttonList.push(new GuiButton(
            this.minecraft,
            "Pair targeted camera",
            centerX - 110,
            centerY + 74,
            220,
            20,
            () => {
                this.pairTargeted();
            }
        ));

        const stop = new GuiButton(
            this.minecraft,
            "Stop viewing",
            centerX - 110,
            centerY + 98,
            108,
            20,
            () => {
                cctv.stopViewing();
                this.rebuild();
            }
        );
        stop.enabled = cctv.isViewing();
        this.buttonList.push(stop);

        this.buttonList.push(new GuiButton(
            this.minecraft,
            "Done",
            centerX + 2,
            centerY + 98,
            108,
            20,
            () => {
                this.minecraft.displayScreen(null);
            }
        ));

        this.selectFirstEnabledButton();
    }

    pairTargeted() {
        const cctv = this.getCctv();
        const player = this.minecraft?.player;
        if (!cctv || !player) return;

        const partialTicks = this.minecraft.timer?.partialTicks ?? 1;
        const hit = typeof player.rayTrace === "function" ? player.rayTrace(5, partialTicks) : null;
        if (!hit) {
            this.message = "Look at a CCTV camera to pair it.";
            this.rebuild();
            return;
        }

        const blockId = this.minecraft.world?.getBlockAt(hit.x, hit.y, hit.z);
        if (blockId !== BlockRegistry.CCTV_CAMERA?.id) {
            this.message = "Look at a CCTV camera to pair it.";
            this.rebuild();
            return;
        }

        const result = cctv.addCamera({ x: hit.x, y: hit.y, z: hit.z });
        this.message = cctv.describePairResult(result);
        this.rebuild();
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        const centerX = this.width / 2;
        const centerY = this.height / 2;

        this.drawCenteredString(stack, "CCTV Viewer", centerX, centerY - 104);

        const cctv = this.getCctv();
        const cameras = this.getCameras();
        let status = `${cameras.length} / ${CctvManager.MAX_CAMERAS} cameras paired`;
        if (cctv && cctv.isViewing()) {
            const camera = cctv.getCamera();
            status = `Viewing ${camera.x}, ${camera.y}, ${camera.z}`;
        }
        this.drawCenteredString(stack, status, centerX, centerY - 90);

        if (this.message) {
            this.drawCenteredString(stack, this.message, centerX, centerY - 78);
        }

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }
}
