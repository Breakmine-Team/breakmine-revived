import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

// The station is a continuous MP3 stream, so a plain audio element can play
// it directly. Nothing is buffered or decoded by the game.
const STREAM_URL = "https://livestreammusic.breakmine.com/radio";

// The radio fades out completely at this many blocks from the player.
const HEARING_RANGE = 24;

// How often the volume is recalculated against the player's position.
const VOLUME_UPDATE_MS = 200;

// One shared stream per world: several radios close together must not open
// several connections to the station. The nearest one sets the volume.
const streams = new Map();

let volumeTimer = null;
let gestureRetryBound = false;

function radioKey(x, y, z) {
    return `${x},${y},${z}`;
}

function clamp01(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
        return 0;
    }
    return Math.max(0, Math.min(1, number));
}

function hasAudio() {
    return typeof Audio !== "undefined";
}

// Browsers may refuse to start audio without a user gesture. The first click
// that turned a radio on usually is one, but if the play() promise rejects
// the next click or key press anywhere retries the stream.
function bindGestureRetry() {
    if (gestureRetryBound || typeof document === "undefined") {
        return;
    }
    gestureRetryBound = true;

    const retry = () => {
        for (const stream of streams.values()) {
            if (stream.blocked) {
                startPlayback(stream);
            }
        }
    };

    document.addEventListener("pointerdown", retry, true);
    document.addEventListener("keydown", retry, true);
}

function startPlayback(stream) {
    stream.blocked = false;

    let result = null;
    try {
        result = stream.audio.play();
    } catch (e) {
        stream.blocked = true;
        return;
    }

    if (result && typeof result.catch === "function") {
        result.catch(() => {
            stream.blocked = true;
        });
    }
}

function closeStream(stream) {
    try {
        stream.audio.pause();
        stream.audio.removeAttribute("src");
        stream.audio.load();
    } catch (e) {
    }
}

function closeTimer() {
    if (volumeTimer !== null && streams.size === 0) {
        clearInterval(volumeTimer);
        volumeTimer = null;
    }
}

function getStream(world) {
    let stream = streams.get(world);
    if (stream) {
        return stream;
    }

    const audio = new Audio();
    audio.src = STREAM_URL;
    audio.preload = "none";
    audio.loop = false;
    audio.volume = 0;

    stream = {audio, radios: new Map(), blocked: false};
    streams.set(world, stream);

    bindGestureRetry();

    if (volumeTimer === null) {
        volumeTimer = setInterval(updateStreams, VOLUME_UPDATE_MS);
    }

    return stream;
}

function startRadio(world, x, y, z) {
    if (!world || !hasAudio()) {
        return;
    }

    const stream = getStream(world);
    stream.radios.set(radioKey(x, y, z), {x, y, z});

    if (stream.audio.paused) {
        startPlayback(stream);
    }
}

function stopRadio(world, x, y, z) {
    const stream = streams.get(world);
    if (!stream) {
        return;
    }

    stream.radios.delete(radioKey(x, y, z));

    if (stream.radios.size === 0) {
        closeStream(stream);
        streams.delete(world);
        closeTimer();
    }
}

function updateStreams() {
    for (const [world, stream] of Array.from(streams)) {
        const minecraft = world ? world.minecraft : null;
        const player = minecraft ? minecraft.player : null;

        // Leaving the world or losing the radio block ends the stream.
        if (!minecraft || minecraft.world !== world || !player || stream.radios.size === 0) {
            closeStream(stream);
            streams.delete(world);
            continue;
        }

        let nearest = Infinity;
        for (const radio of stream.radios.values()) {
            const dx = player.x - (radio.x + 0.5);
            const dy = player.y - (radio.y + 0.5);
            const dz = player.z - (radio.z + 0.5);
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (distance < nearest) {
                nearest = distance;
            }
        }

        const falloff = nearest >= HEARING_RANGE ? 0 : 1 - nearest / HEARING_RANGE;
        const soundManager = minecraft.soundManager;
        const masterVolume = soundManager && typeof soundManager.getVolume === "function"
            ? soundManager.getVolume("block.radio")
            : 1;

        stream.audio.volume = clamp01(falloff * falloff * masterVolume);
    }

    closeTimer();
}

export default class BlockRadio extends Block {

    static TEXTURE_TOP = 'radio_top';
    static TEXTURE_SIDE_ON = 'radio_side_on';
    static TEXTURE_SIDE_OFF = 'radio_side_off';
    static TEXTURE_BOTTOM = 'radio_bottom';

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Radio";
        this.shiftDescription = "Right-click to tune in";
        this.hardness = 0.8;
        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
    }

    // The station a client is tuned into is local to that client, so the
    // on/off state lives here rather than in block data.
    static isTunedIn(world, x, y, z) {
        if (!world || typeof x !== "number") {
            return false;
        }

        const stream = streams.get(world);
        return !!stream && stream.radios.has(radioKey(x, y, z));
    }

    getTextureForFace(face, data, x, y, z, world) {
        if (face === EnumBlockFace.TOP) {
            return BlockRadio.TEXTURE_TOP;
        }
        if (face === EnumBlockFace.BOTTOM) {
            return BlockRadio.TEXTURE_BOTTOM;
        }

        return BlockRadio.isTunedIn(world, x, y, z)
            ? BlockRadio.TEXTURE_SIDE_ON
            : BlockRadio.TEXTURE_SIDE_OFF;
    }

    onMouseButton(world, x, y, z, button) {
        if (button !== 2) {
            return false;
        }

        if (BlockRadio.isTunedIn(world, x, y, z)) {
            stopRadio(world, x, y, z);
        } else {
            startRadio(world, x, y, z);
        }

        if (world && typeof world.onBlockChanged === "function") {
            world.onBlockChanged(x, y, z);
        }
        world?.minecraft?.player?.swingArm?.();

        return true;
    }

    onBlockRemoved(world, x, y, z) {
        stopRadio(world, x, y, z);
    }
}
