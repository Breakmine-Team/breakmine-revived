import GuiScreen from "../GuiScreen.js";
import { readBlockState, saveBlockState } from "../../world/SignalNetwork.js";

const OVERLAY_ID = "js-computer-editor-overlay";
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const DEFAULT_CODE = `// This code runs on the data wire bus.
// send(to, type, data) sends a message to a device ID. Use "*" to broadcast.
// onSignal(fn) receives messages: { from, to, type, data }.
// onTick(fn) runs about every 50 ms with dt in milliseconds.

onTick((dt) => {
    // Draw one red pixel on the TV that has ID "tv1".
    // send("tv1", "tv:pixel", { x: 32, y: 32, color: "#ff0000" });
    // Clear the screen to black.
    // send("tv1", "tv:clear");
    // Send a full 64 x 64 pixel array fast (colors are 0xRRGGBB).
    // const pixels = new Array(64 * 64).fill(0x000000);
    // send("tv1", "tv:buffer", { pixels, width: 64, height: 64 });
    // Draw a 3D scene on the TV (WebGL).
    // const tv = tv3d("tv1");
    // tv.begin({ camera: [0, 2, 5], target: [0, 0, 0], clear: 0x101018 });
    // tv.box({ x: 0, y: 0.5, z: 0, w: 1, h: 1, d: 1, color: 0xff0000 });
    // tv.end();
});
`;

const HELP_TEXT = [
    "API: send(to, type, data) | onSignal(fn) | onTick(fn) | log(...args) | tv3d(target)",
    "TV messages (grid 64 x 64): tv:clear {color}/tv:fill {color} | tv:pixel {x,y,color,size} | tv:rect {x,y,w,h,color} | tv:text {text,x,y,color,size} | tv:buffer {pixels,width,height,x,y} | tv:video",
    "TV 3D (WebGL): tv:gl:begin {camera,target,fov,clear,ambient,light} | tv:gl:box {x,y,z,w,h,d,color,rx,ry,rz} | tv:gl:mesh {vertices,indices,color,position,rotation,scale} | tv:gl:end | tv:off",
    "Keyboard + Mouse Peripheral: send(\"input1\", \"input:capture\") takes control. Send \"input:release\" to stop. Events arrive in onSignal: input:keydown, input:keyup, input:mousedown, input:mouseup, input:mousemove, input:wheel.",
    "Converter message: power {power: 0..15} (send it to the converter ID, or a number 0..15)",
    "Loopback: if onSignal sends data, keep it simple. Use to \"*\" to broadcast."
].join("\n");

function make(tag, css, text) {
    const element = document.createElement(tag);
    if (css) element.style.cssText = css;
    if (text !== undefined) element.textContent = text;
    return element;
}

function button(label, css, onClick) {
    const element = make("button", "cursor:pointer;border:1px solid #5f5f60;background:#3b3b3e;color:#eee;padding:6px 14px;border-radius:3px;font:14px " + MONO + ";" + (css || ""), label);
    element.type = "button";
    element.addEventListener("click", (event) => {
        event.preventDefault();
        onClick();
    });
    return element;
}

function input(placeholder, css, value = "") {
    const element = make("input", "border:1px solid #5f5f60;background:#1b1b1d;color:#eee;padding:6px 8px;border-radius:3px;font:14px " + MONO + ";" + (css || ""));
    element.type = "text";
    element.placeholder = placeholder;
    element.value = value;
    return element;
}

export default class GuiJavascriptComputer extends GuiScreen {

    constructor(player, blockPosition) {
        super();
        this.player = player;
        this.blockPosition = blockPosition;

        this.overlay = null;
        this.editorHost = null;
        this.status = null;
        this.idInput = null;
        this.aceEditor = null;
        this.acePromise = null;
        this.editor = null;
        this.onResize = null;
        this.savedCode = "";
        this.savedId = "";
    }

    init() {
        super.init();
        this.pauseGame = false;

        const world = this.player ? this.player.world : null;
        const state = readBlockState(world, this.blockPosition.x, this.blockPosition.y, this.blockPosition.z);
        this.savedCode = state.code;
        this.savedId = state.id;
        this.initialCode = state.code || DEFAULT_CODE;

        if (this.overlay) {
            this.positionOverlay();
            return;
        }
        this.mount();
    }

    onClose() {
        this.unmount();
        super.onClose();
    }

    keyTyped() {
        return true;
    }

    drawScreen(stack) {
        this.drawDefaultBackground(stack);
    }

    unmount() {
        if (this.onResize) {
            window.removeEventListener("resize", this.onResize);
            this.onResize = null;
        }
        if (this.aceEditor && typeof this.aceEditor.destroy === "function") {
            try { this.aceEditor.destroy(); } catch (err) {
                console.warn("[JS Computer] Could not destroy editor:", err);
            }
        }
        this.aceEditor = null;
        this.editor = null;
        if (this.overlay) {
            this.overlay.remove();
            this.overlay = null;
        }
    }

    mount() {
        this.unmount();

        const previous = document.getElementById(OVERLAY_ID);
        if (previous) previous.remove();

        const overlay = make("div", "position:fixed;z-index:2147483000;display:flex;flex-direction:column;background:#26262a;color:#eee;font:14px " + MONO + ";border:1px solid #5f5f60;box-shadow:0 10px 40px rgba(0,0,0,0.6);");
        overlay.id = OVERLAY_ID;
        this.overlay = overlay;

        const header = make("div", "display:flex;align-items:center;gap:8px;padding:8px 10px;background:#333338;border-bottom:1px solid #5f5f60;");
        header.appendChild(make("div", "font-weight:bold;font-size:16px;", "JavaScript Computer"));
        this.status = make("div", "flex:1;color:#9fd8a0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;", "");
        header.appendChild(this.status);
        header.appendChild(button("Run", "", () => this.saveAndRun()));
        header.appendChild(button("Save", "background:#2f6f3f;", () => this.saveAndClose()));
        header.appendChild(button("Done", "", () => this.minecraft.displayScreen(null)));
        overlay.appendChild(header);

        const toolbar = make("div", "display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid #5f5f60;background:#2d2d31;");
        toolbar.appendChild(make("span", "color:#9a9a9a;", "Device ID"));
        this.idInput = input("computer id (used as sender address)", "width:320px;", this.savedId || "");
        toolbar.appendChild(this.idInput);
        toolbar.appendChild(make("span", "color:#9a9a9a;", "Right-click again after saving to reload the code."));
        overlay.appendChild(toolbar);

        this.editorHost = make("div", "position:relative;flex:1;min-height:0;background:#1b1b1d;");
        overlay.appendChild(this.editorHost);

        const help = make("pre", "margin:0;padding:6px 10px;border-top:1px solid #5f5f60;background:#2d2d31;color:#b9c7b9;white-space:pre-wrap;font:12px " + MONO + ";", HELP_TEXT);
        overlay.appendChild(help);

        document.body.appendChild(overlay);

        this.positionOverlay();
        this.onResize = () => {
            this.positionOverlay();
            if (this.aceEditor) {
                try { this.aceEditor.resize(); } catch (err) {
                }
            }
        };
        window.addEventListener("resize", this.onResize);

        overlay.addEventListener("keydown", (event) => {
            if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === "s") {
                event.preventDefault();
                this.saveAndRun();
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                this.minecraft.displayScreen(null);
            }
        }, true);

        this.createEditor();
    }

    positionOverlay() {
        if (!this.overlay) return;
        const wrapper = this.minecraft?.window?.wrapper;
        const rect = wrapper && typeof wrapper.getBoundingClientRect === "function"
            ? wrapper.getBoundingClientRect()
            : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

        // Use the whole viewport so the editor is as large as possible.
        const left = Math.min(0, Math.floor(rect.left));
        const top = Math.min(0, Math.floor(rect.top));
        const width = Math.max(640, Math.floor(rect.width), window.innerWidth);
        const height = Math.max(480, Math.floor(rect.height), window.innerHeight);
        this.overlay.style.left = `${left}px`;
        this.overlay.style.top = `${top}px`;
        this.overlay.style.width = `${width}px`;
        this.overlay.style.height = `${height}px`;
    }

    setStatus(message, isError = false) {
        if (!this.status) return;
        this.status.textContent = message;
        this.status.style.color = isError ? "#ff8f8f" : "#9fd8a0";
    }

    async createEditor() {
        const text = this.initialCode;
        try {
            const ace = await this.loadAce();
            const editor = ace.edit(this.editorHost);
            editor.setTheme("ace/theme/monokai");
            editor.session.setMode("ace/mode/javascript");
            editor.session.setUseWorker(false);
            editor.session.setTabSize(4);
            editor.session.setUseSoftTabs(true);
            editor.setOptions({
                fontSize: "16px",
                showPrintMargin: false
            });
            editor.setValue(text, -1);
            this.aceEditor = editor;

            requestAnimationFrame(() => {
                try { editor.resize(); } catch (err) {
                }
            });

            this.editor = {
                getText: () => editor.getValue(),
                focus: () => editor.focus(),
                destroy: () => editor.destroy()
            };
            editor.focus();
        } catch (err) {
            console.warn("[JS Computer] Ace editor unavailable, falling back to a plain textarea:", err);
            this.aceEditor = null;
            const area = make("textarea", "position:absolute;inset:0;width:100%;height:100%;resize:none;border:0;outline:none;background:#1b1b1d;color:#eee;font:16px " + MONO + ";padding:10px;");
            area.spellcheck = false;
            area.value = text;
            this.editorHost.appendChild(area);
            this.editor = {
                getText: () => area.value,
                focus: () => area.focus(),
                destroy: () => area.remove()
            };
            area.focus();
        }
    }

    async loadAce() {
        if (!this.acePromise) {
            this.acePromise = import("../ide/AceEditor.js").then((module) => {
                const ace = module.default;
                if (!ace || typeof ace.edit !== "function") {
                    throw new Error("Ace did not expose edit()");
                }
                return ace;
            });
        }
        return this.acePromise;
    }

    saveState() {
        const world = this.player ? this.player.world : null;
        if (!world) {
            this.setStatus("World is not ready", true);
            return false;
        }
        const code = this.editor ? this.editor.getText() : this.savedCode;
        const id = this.idInput ? this.idInput.value.trim().slice(0, 64) : this.savedId;
        saveBlockState(
            world,
            this.blockPosition.x,
            this.blockPosition.y,
            this.blockPosition.z,
            { code, id }
        );
        this.savedCode = code;
        this.savedId = id;
        return true;
    }

    saveAndRun() {
        if (!this.saveState()) return;
        this.setStatus("Saved and running");
    }

    saveAndClose() {
        if (!this.saveState()) return;
        this.minecraft.displayScreen(null);
    }
}
