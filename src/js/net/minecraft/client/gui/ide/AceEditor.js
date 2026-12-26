
import ace from "./AceCore.js";
import "ace-builds/src-min-noconflict/mode-javascript.js";
import "ace-builds/src-min-noconflict/theme-monokai.js";

if (ace.config && typeof ace.config.set === "function") {
    try {
        ace.config.set("loadWorkerFromBlob", false);
    } catch (err) {
        console.warn("[IDE] Could not disable Ace worker loading:", err.message);
    }
}

export default ace;
