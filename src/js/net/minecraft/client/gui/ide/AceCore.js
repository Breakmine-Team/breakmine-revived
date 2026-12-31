
import ace from "ace-builds/src-min-noconflict/ace.js";

const globalAce = globalThis.ace && typeof globalThis.ace.edit === "function"
    ? globalThis.ace
    : ace;

if (!globalAce || typeof globalAce.edit !== "function") {
    throw new Error("Ace did not load");
}

globalThis.ace = globalAce;

export default globalAce;
