import { sendSignal } from "./SignalNetwork.js";

// One keyboard + mouse peripheral can capture input at a time. While captured,
// key and mouse events go to the program's computer instead of the game.

const MOVE_INTERVAL_MS = 30;

let active = null;
let lastMoveSent = 0;
let pendingMove = null;
let moveTimer = null;

function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
    }
    return Date.now();
}

function clamp01(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
}

function minecraftOf() {
    return active && active.world ? active.world.minecraft : null;
}

function shouldRelease() {
    if (!active) return true;
    const minecraft = minecraftOf();
    if (minecraft && minecraft.currentScreen) return true;
    if (minecraft && minecraft.world && minecraft.world !== active.world) return true;
    return false;
}

function emit(type, data) {
    if (!active) return;
    sendSignal(active.world, { x: active.x, y: active.y, z: active.z }, {
        from: active.id,
        to: active.target,
        type,
        data
    });
}

function modifierData(event) {
    return {
        shift: !!event.shiftKey,
        ctrl: !!event.ctrlKey,
        alt: !!event.altKey,
        meta: !!event.metaKey
    };
}

function mouseData(event) {
    const minecraft = minecraftOf();
    const canvas = minecraft && minecraft.window ? minecraft.window.canvas : null;
    const rect = canvas && typeof canvas.getBoundingClientRect === "function"
        ? canvas.getBoundingClientRect()
        : null;
    const x = Number.isFinite(event.clientX) ? event.clientX : 0;
    const y = Number.isFinite(event.clientY) ? event.clientY : 0;
    let nx = 0;
    let ny = 0;
    if (rect && rect.width > 0 && rect.height > 0) {
        nx = clamp01((x - rect.left) / rect.width);
        ny = clamp01((y - rect.top) / rect.height);
    }
    return Object.assign({
        x,
        y,
        nx,
        ny,
        button: event.button,
        buttons: event.buttons || 0,
        movementX: event.movementX || 0,
        movementY: event.movementY || 0
    }, modifierData(event));
}

function requestPointerLock() {
    if (!active || !active.pointerLock) return;
    const minecraft = minecraftOf();
    const canvas = minecraft && minecraft.window ? minecraft.window.canvas : null;
    if (!canvas || typeof canvas.requestPointerLock !== "function") return;
    if (document.pointerLockElement === canvas) return;
    try {
        const result = canvas.requestPointerLock();
        if (result && typeof result.catch === "function") {
            result.catch(() => {
            });
        }
    } catch (err) {
    }
}

function flushMove() {
    if (moveTimer !== null) {
        clearTimeout(moveTimer);
        moveTimer = null;
    }
    if (!active || !pendingMove) {
        pendingMove = null;
        return;
    }
    lastMoveSent = nowMs();
    const data = pendingMove;
    pendingMove = null;
    emit("input:mousemove", data);
}

function onKeyDown(event) {
    if (shouldRelease()) {
        releaseInputCapture();
        return;
    }
    if (active && active.manual && event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        releaseInputCapture();
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    emit("input:keydown", Object.assign({
        key: event.key,
        code: event.code,
        keyCode: event.keyCode,
        repeat: !!event.repeat
    }, modifierData(event)));
}

function onKeyUp(event) {
    if (shouldRelease()) {
        releaseInputCapture();
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    emit("input:keyup", Object.assign({
        key: event.key,
        code: event.code,
        keyCode: event.keyCode
    }, modifierData(event)));
}

function onMouseDown(event) {
    if (shouldRelease()) {
        releaseInputCapture();
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    requestPointerLock();
    emit("input:mousedown", mouseData(event));
}

function onMouseUp(event) {
    if (shouldRelease()) {
        releaseInputCapture();
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    emit("input:mouseup", mouseData(event));
}

function onMouseMove(event) {
    if (shouldRelease()) {
        releaseInputCapture();
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const data = mouseData(event);
    if (!pendingMove) {
        pendingMove = data;
    } else {
        pendingMove.x = data.x;
        pendingMove.y = data.y;
        pendingMove.nx = data.nx;
        pendingMove.ny = data.ny;
        pendingMove.button = data.button;
        pendingMove.buttons = data.buttons;
        pendingMove.shift = data.shift;
        pendingMove.ctrl = data.ctrl;
        pendingMove.alt = data.alt;
        pendingMove.meta = data.meta;
        pendingMove.movementX += data.movementX;
        pendingMove.movementY += data.movementY;
    }
    const now = nowMs();
    if (now - lastMoveSent >= MOVE_INTERVAL_MS) {
        flushMove();
    } else if (moveTimer === null) {
        moveTimer = setTimeout(flushMove, MOVE_INTERVAL_MS);
    }
}

function onWheel(event) {
    if (shouldRelease()) {
        releaseInputCapture();
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    emit("input:wheel", Object.assign({
        deltaX: event.deltaX || 0,
        deltaY: event.deltaY || 0,
        x: event.clientX || 0,
        y: event.clientY || 0
    }, modifierData(event)));
}

function onContextMenu(event) {
    if (shouldRelease()) {
        releaseInputCapture();
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
}

const LISTENERS = [
    ["keydown", onKeyDown, true],
    ["keyup", onKeyUp, true],
    ["mousedown", onMouseDown, true],
    ["mouseup", onMouseUp, true],
    ["mousemove", onMouseMove, true],
    ["wheel", onWheel, { capture: true, passive: false }],
    ["contextmenu", onContextMenu, true]
];

export function isInputCaptured() {
    return active !== null;
}

export function captureInput({ world, x, y, z, id, target, pointerLock = true, manual = false }) {
    if (!world || typeof window === "undefined") return false;
    const minecraft = world.minecraft;
    if (minecraft && minecraft.currentScreen) return false;

    releaseInputCapture();
    active = {
        world,
        x,
        y,
        z,
        id: id || `input@${x},${y},${z}`,
        target: target || "*",
        pointerLock: pointerLock !== false,
        manual: manual === true
    };
    pendingMove = null;
    lastMoveSent = 0;
    for (const [type, handler, options] of LISTENERS) {
        window.addEventListener(type, handler, options);
    }
    if (active.pointerLock) {
        requestPointerLock();
    }
    return true;
}

export function releaseInputCapture(filter = null) {
    if (!active) return false;
    if (filter && (filter.x !== active.x || filter.y !== active.y || filter.z !== active.z)) {
        return false;
    }
    if (moveTimer !== null) {
        clearTimeout(moveTimer);
        moveTimer = null;
    }
    pendingMove = null;
    for (const [type, handler, options] of LISTENERS) {
        window.removeEventListener(type, handler, options);
    }
    active = null;
    if (typeof document !== "undefined" && document.pointerLockElement && typeof document.exitPointerLock === "function") {
        try {
            document.exitPointerLock();
        } catch (err) {
        }
    }
    return true;
}
