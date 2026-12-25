import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";

export default class GuiShaderPacks extends GuiScreen {

    constructor(previousScreen) {
        super();

        this.pauseGame = true;
        this.previousScreen = previousScreen;

        this.packs = [];
        this.selected = 0;
        this.amountScrolled = 0;
        this.rowHeight = 32;
        this.rowGap = 2;
        this.status = '';
        this.busy = false;

        this.isDragging = false;
        this.dragOffsetY = 0;
        this.scrollBarWidth = 6;
        this.scrollBarMinThumb = 12;
        this.scrollStep = 34;
    }

    get manager() {
        return this.minecraft?.worldRenderer?.shaderPackManager || null;
    }

    init() {
        super.init();

        this.top = 40;
        this.footerY = this.height - 28;
        // Leave room under the list for the status line and the Delete row.
        this.bottom = this.footerY - 72;
        if (this.bottom < this.top + this.rowHeight) {
            this.bottom = Math.min(this.height - 20, this.top + this.rowHeight);
        }

        this.listWidth = Math.min(300, this.width - 20);
        this.listX = Math.floor((this.width - this.listWidth) / 2);

        const buttonWidth = Math.min(150, Math.floor((this.width - 10) / 2));
        const leftX = Math.floor(this.width / 2 - buttonWidth - 2);
        const rightX = Math.floor(this.width / 2 + 2);

        this.buttonSelect = new GuiButton(this.minecraft, "Select Pack", leftX, this.footerY, buttonWidth, 20, () => {
            this.applySelected();
        });

        this.buttonUpload = new GuiButton(this.minecraft, "Upload .zip", leftX, this.footerY - 24, buttonWidth, 20, () => {
            this.uploadZip();
        });

        this.buttonFolder = new GuiButton(this.minecraft, "Import Folder", rightX, this.footerY - 24, buttonWidth, 20, () => {
            this.importFolder();
        });

        this.buttonDelete = new GuiButton(this.minecraft, "Delete", rightX, this.footerY - 48, buttonWidth, 20, () => {
            this.deleteSelected();
        });

        this.buttonBack = new GuiButton(this.minecraft, "Back", rightX, this.footerY, buttonWidth, 20, () => {
            this.minecraft.displayScreen(this.previousScreen);
        });

        this.buttonList.push(this.buttonSelect, this.buttonUpload, this.buttonFolder, this.buttonDelete, this.buttonBack);

        this.updateButtons();
        this.reload();
    }

    async reload() {
        const manager = this.manager;
        this.packs = manager ? await manager.listPacks() : [];

        const activeId = manager ? manager.getActiveId() : null;
        const index = this.packs.findIndex(pack => pack.id === activeId);
        this.selected = index >= 0 ? index + 1 : 0;

        this.clampScroll();
        this.updateButtons();
    }

    updateButtons() {
        if (!this.buttonSelect) {
            return;
        }

        const entry = this.selected > 0 ? this.packs[this.selected - 1] : null;
        this.buttonSelect.enabled = !this.busy;
        this.buttonDelete.enabled = !this.busy && entry !== null;
        this.buttonUpload.enabled = !this.busy;
        this.buttonFolder.enabled = !this.busy;
    }

    async applySelected() {
        const manager = this.manager;
        if (!manager || this.busy) {
            return;
        }

        const entry = this.selected > 0 ? this.packs[this.selected - 1] : null;

        this.busy = true;
        this.updateButtons();
        this.status = entry ? `Loading ${entry.name}...` : 'Turning shaders off...';

        const ok = await manager.activate(entry ? entry.id : null);
        this.status = manager.getStatus() || (ok ? 'Shaders off' : 'Could not load the pack');

        this.busy = false;
        this.updateButtons();
    }

    uploadZip() {
        if (this.busy) {
            return;
        }

        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.zip';
        input.onchange = async (event) => {
            const file = event.target.files?.[0];
            if (!file) {
                return;
            }
            await this.install(() => this.manager.installFromZip(file));
        };
        input.click();
    }

    importFolder() {
        if (this.busy) {
            return;
        }

        const input = document.createElement('input');
        input.type = 'file';
        input.webkitdirectory = true;
        input.multiple = true;
        input.onchange = async (event) => {
            const files = Array.from(event.target.files || []);
            if (files.length === 0) {
                return;
            }

            const firstPath = files[0].webkitRelativePath || '';
            const name = firstPath.split('/')[0] || 'Shaderpack';
            await this.install(() => this.manager.installFromFolder(files, name));
        };
        input.click();
    }

    async install(installer) {
        if (this.busy) {
            return;
        }

        this.busy = true;
        this.updateButtons();
        this.status = 'Installing...';

        try {
            const id = await installer();
            await this.reload();

            const index = this.packs.findIndex(pack => pack.id === id);
            if (index >= 0) {
                this.selected = index + 1;
            }

            this.busy = false;
            await this.applySelected();
        } catch (error) {
            console.error('[ShaderPacks] Install failed:', error);
            this.status = `Install failed: ${error.message || error}`;
            this.busy = false;
            this.updateButtons();
        }
    }

    async deleteSelected() {
        const manager = this.manager;
        const entry = this.selected > 0 ? this.packs[this.selected - 1] : null;
        if (!manager || !entry || this.busy) {
            return;
        }

        this.busy = true;
        this.updateButtons();

        try {
            await manager.deletePack(entry.id);
            await this.reload();
            this.status = `Deleted ${entry.name}`;
        } catch (error) {
            this.status = `Delete failed: ${error.message || error}`;
        }

        this.busy = false;
        this.updateButtons();
    }

    getRowCount() {
        return this.packs.length + 1;
    }

    getContentHeight() {
        return this.getRowCount() * (this.rowHeight + this.rowGap) + 8;
    }

    getMaxScroll() {
        return Math.max(0, this.getContentHeight() - (this.bottom - this.top));
    }

    clampScroll() {
        const max = this.getMaxScroll();
        if (this.amountScrolled < 0) this.amountScrolled = 0;
        if (this.amountScrolled > max) this.amountScrolled = max;
    }

    rowY(index) {
        return Math.floor(this.top + 4 + index * (this.rowHeight + this.rowGap) - this.amountScrolled);
    }

    getScrollBarBounds() {
        const trackTop = this.top;
        const trackBottom = this.bottom;
        const trackHeight = trackBottom - trackTop;
        const contentHeight = this.getContentHeight();
        const max = this.getMaxScroll();

        let thumbHeight;
        if (contentHeight <= trackHeight || trackHeight <= 0) {
            thumbHeight = trackHeight;
        } else {
            thumbHeight = Math.max(this.scrollBarMinThumb, Math.floor(trackHeight * trackHeight / contentHeight));
            if (thumbHeight > trackHeight) thumbHeight = trackHeight;
        }

        let thumbY;
        if (max <= 0) {
            thumbY = trackTop;
        } else {
            const usable = trackHeight - thumbHeight;
            thumbY = trackTop + Math.floor((this.amountScrolled / max) * usable);
        }

        return {
            x: this.width - this.scrollBarWidth - 2,
            y: thumbY,
            width: this.scrollBarWidth,
            height: thumbHeight,
            trackTop,
            trackBottom,
            trackHeight,
            visible: max > 0
        };
    }

    setScrollFromThumbY(thumbY, sb) {
        const usable = sb.trackHeight - sb.height;
        if (usable <= 0) {
            this.amountScrolled = 0;
            return;
        }
        const ratio = Math.max(0, Math.min(1, (thumbY - sb.trackTop) / usable));
        this.amountScrolled = ratio * this.getMaxScroll();
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);
        this.clampScroll();

        this.drawCenteredString(stack, "Shader Packs", this.width / 2, 16);
        this.drawCenteredString(stack, "Iris / OptiFine format", this.width / 2, 28);

        stack.save();
        stack.beginPath();
        stack.rect(0, this.top, this.width, this.bottom - this.top);
        stack.clip();

        this.drawRect(stack, 0, this.top, this.width, this.bottom, "#000000", 0.45);

        const activeId = this.manager ? this.manager.getActiveId() : null;

        for (let index = 0; index < this.getRowCount(); index++) {
            const y = this.rowY(index);
            if (y + this.rowHeight < this.top || y > this.bottom) {
                continue;
            }

            const entry = index === 0 ? null : this.packs[index - 1];
            const isSelected = index === this.selected;
            const isActive = entry ? entry.id === activeId : activeId === null;

            if (isSelected) {
                this.drawRect(stack, this.listX - 1, y - 1, this.listX + this.listWidth + 1, y + this.rowHeight + 1, "rgb(153, 153, 153)");
                this.drawRect(stack, this.listX, y, this.listX + this.listWidth, y + this.rowHeight, "rgba(0, 0, 0, 0.9)");
            } else {
                this.drawRect(stack, this.listX, y, this.listX + this.listWidth, y + this.rowHeight, "rgba(0, 0, 0, 0.4)");
            }

            const name = entry ? entry.name : "Off";
            const suffix = isActive ? " §a(active)" : "";
            this.drawString(stack, name + suffix, this.listX + 4, y + 5, 0xFFFFFF);

            const details = entry
                ? [entry.author, entry.description].filter(Boolean).join(" - ") || "Shaderpack"
                : "Use the game's normal rendering";
            this.drawString(stack, details, this.listX + 4, y + 18, 0x808080);
        }

        stack.restore();

        this.drawEdgeFades(stack, 0, this.width, this.top, this.bottom);

        if (this.status) {
            this.drawCenteredString(stack, this.status, this.width / 2, this.footerY - 62);
        }

        for (const button of this.buttonList) {
            if (!button.minecraft) {
                button.minecraft = this.minecraft;
            }
            button.render(stack, mouseX, mouseY, partialTicks);
        }

        this.drawScrollBar(stack, mouseX, mouseY);
    }

    drawScrollBar(stack, mouseX, mouseY) {
        const sb = this.getScrollBarBounds();
        if (!sb.visible) {
            return;
        }

        this.drawRect(stack, sb.x, sb.trackTop, sb.x + sb.width, sb.trackBottom, "rgba(0, 0, 0, 0.4)");

        const isHover =
            mouseX >= sb.x && mouseX <= sb.x + sb.width &&
            mouseY >= sb.y && mouseY <= sb.y + sb.height;
        const thumbColor = (isHover || this.isDragging) ? "rgb(210, 210, 210)" : "rgb(150, 150, 150)";
        this.drawRect(stack, sb.x, sb.y, sb.x + sb.width, sb.y + sb.height, thumbColor);
    }

    mouseClicked(mouseX, mouseY, mouseButton) {
        if (this.handleScrollBarClick(mouseX, mouseY)) {
            return;
        }

        if (mouseY >= this.top && mouseY <= this.bottom &&
            mouseX >= this.listX && mouseX <= this.listX + this.listWidth) {
            for (let index = 0; index < this.getRowCount(); index++) {
                const y = this.rowY(index);
                if (mouseY >= y && mouseY <= y + this.rowHeight) {
                    this.selected = index;
                    this.updateButtons();
                    return;
                }
            }
        }

        super.mouseClicked(mouseX, mouseY, mouseButton);
    }

    handleScrollBarClick(mouseX, mouseY) {
        const sb = this.getScrollBarBounds();
        if (!sb.visible) {
            return false;
        }
        if (mouseX < sb.x || mouseX > sb.x + sb.width) {
            return false;
        }
        if (mouseY < sb.trackTop || mouseY > sb.trackBottom) {
            return false;
        }

        if (mouseY < sb.y || mouseY > sb.y + sb.height) {
            this.setScrollFromThumbY(mouseY - sb.height / 2, sb);
            this.dragOffsetY = mouseY - this.getScrollBarBounds().y;
        } else {
            this.dragOffsetY = mouseY - sb.y;
        }

        this.isDragging = true;
        return true;
    }

    mouseDragged(mouseX, mouseY, mouseButton) {
        if (this.isDragging) {
            this.setScrollFromThumbY(mouseY - this.dragOffsetY, this.getScrollBarBounds());
            return;
        }

        super.mouseDragged(mouseX, mouseY, mouseButton);
    }

    mouseReleased(mouseX, mouseY, mouseButton) {
        this.isDragging = false;
        this.dragOffsetY = 0;
        super.mouseReleased(mouseX, mouseY, mouseButton);
    }

    mouseScrolled(mouseX, mouseY, amount) {
        if (amount === 0 || mouseY < this.top || mouseY > this.bottom) {
            return;
        }

        const delta = Math.max(Math.min(amount, 1), -1);
        this.amountScrolled += delta * this.scrollStep;
        this.clampScroll();
    }

    onScroll(mouseX, mouseY, amount) {
        this.mouseScrolled(mouseX, mouseY, amount);
    }

    onClose() {
        this.minecraft.settings.save();
    }
}
