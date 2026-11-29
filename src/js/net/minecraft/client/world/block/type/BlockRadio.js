import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiRadio from "../../../gui/screens/GuiRadio.js";

const BASE_URL = "https://livestreammusic.breakmine.com";
const DEFAULT_STATION = "main";

// A station is not played as a live stream. The streamer publishes a
// wall-clock schedule for each playlist (which track, how far into it), and
// every client plays that track seeked to that position. That is what keeps
// the radio in sync between players and browser listeners, and why turning it
// off and on again rejoins the broadcasting point instead of a random part of
// the mp3.
const SYNC_INTERVAL_MS = 10000;
const SYNC_RETRY_MS = 1000;
const DRIFT_TOLERANCE_SEC = 0.4;
const DRIFT_CHECK_MS = 1000;

// The radio fades out completely at this many blocks from the player.
const HEARING_RANGE = 24;

// How often the volume and the playback position are recalculated.
const VOLUME_UPDATE_MS = 200;

// One shared stream per world and station: several radios close together must
// not play the same station several times. The nearest radio on that station
// sets the volume.
const streams = new Map();

// Station list is shared by every radio; it comes from the streamer's API.
const stationList = [{id: DEFAULT_STATION, name: "Main Station", tracks: 0}];
let stationsLoaded = false;
let stationsPromise = null;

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

function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
    }
    return Date.now();
}

function stationName(station) {
    const found = stationList.find((entry) => entry.id === station);
    return found ? found.name : station;
}

function scheduleUrl(station) {
    return `${BASE_URL}/api/stations/${encodeURIComponent(station)}/now?t=${Date.now()}`;
}

function trackUrl(path) {
    return path.startsWith("http") ? path : `${BASE_URL}${path}`;
}

// Where the station is in its current track right now, according to the
// schedule we last fetched. Every client computes the same value from the same
// server position, which is what keeps them in sync.
function expectedPosition(stream) {
    return stream.basePosition + (nowMs() - stream.basePerf) / 1000;
}

// The position in a /now response is true for the moment the server built it.
// Resource timing gives us that moment in our own clock, so a long frame (a
// track load can stall the main thread) cannot shift the sync by that delay.
function scheduleAnchor(url, data, receipt) {
    const position = Number(data.position) || 0;

    if (typeof performance === "undefined" || typeof performance.getEntriesByName !== "function") {
        return {position, perf: receipt};
    }

    const entries = performance.getEntriesByName(url, "resource");
    const entry = entries[entries.length - 1];
    if (!entry || !(entry.responseEnd > 0) || !(entry.startTime > 0)) {
        return {position, perf: receipt};
    }

    const halfRoundTrip = Math.max(0, entry.responseEnd - entry.startTime) / 2;
    return {
        position: position + halfRoundTrip / 1000,
        perf: entry.responseEnd
    };
}

// Browsers may refuse to start audio without a user gesture. Tuning in from
// the radio screen usually is one, but if the play() promise rejects the next
// click or key press anywhere resyncs and retries the stream.
function bindGestureRetry() {
    if (gestureRetryBound || typeof document === "undefined") {
        return;
    }
    gestureRetryBound = true;

    const retry = () => {
        for (const byStation of streams.values()) {
            for (const stream of byStation.values()) {
                if (stream.blocked) {
                    syncStream(stream, true);
                }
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
    stream.track = null;
    stream.loading = false;
    stream.pendingSeek = null;

    try {
        stream.audio.pause();
        stream.audio.removeAttribute("src");
        stream.audio.load();
    } catch (e) {
    }
}

function streamCount() {
    let count = 0;
    for (const byStation of streams.values()) {
        count += byStation.size;
    }
    return count;
}

function closeTimer() {
    if (volumeTimer !== null && streamCount() === 0) {
        clearInterval(volumeTimer);
        volumeTimer = null;
    }
}

// Moves the audio to the same point everyone else is hearing. The position is
// recomputed from the schedule rather than taken from the moment the schedule
// was fetched, because loading the track already took a moment.
function seekToSchedule(stream) {
    const audio = stream.audio;
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;

    let target = expectedPosition(stream);
    if (duration > 0) {
        target = Math.min(target, Math.max(0, duration - 0.25));
    }
    stream.pendingSeek = null;
    stream.lastCorrect = nowMs();

    try {
        audio.currentTime = Math.max(0, target);
    } catch (e) {
    }

    startPlayback(stream);
}

function attachAudio(stream) {
    const audio = stream.audio;

    audio.addEventListener("loadedmetadata", () => {
        stream.loading = false;
        seekToSchedule(stream);
    });

    // The playlist moved on; the next sync picks up the new track.
    audio.addEventListener("ended", () => {
        stream.track = null;
        stream.lastSync = 0;
    });

    audio.addEventListener("error", () => {
        stream.track = null;
        stream.loading = false;
        stream.lastSync = 0;
    });
}

function correctDrift(stream) {
    const audio = stream.audio;

    if (!stream.track || stream.loading) {
        return;
    }

    if (audio.paused) {
        if (!stream.blocked) {
            startPlayback(stream);
        }
        return;
    }

    if (!stream.duration || audio.seeking || audio.readyState < 1) {
        return;
    }

    const expected = expectedPosition(stream);
    if (expected >= stream.duration) {
        // The schedule has already rolled over to the next track.
        stream.track = null;
        stream.lastSync = 0;
        return;
    }

    const perf = nowMs();
    if (perf - stream.lastCorrect < DRIFT_CHECK_MS) {
        return;
    }

    if (Math.abs(audio.currentTime - expected) > DRIFT_TOLERANCE_SEC) {
        stream.lastCorrect = perf;
        try {
            audio.currentTime = expected;
        } catch (e) {
        }
    }
}

function applySchedule(stream, data, url) {
    const perf = nowMs();
    stream.lastSync = perf;

    if (!data || !data.track || !data.url) {
        // Nothing queued on the station.
        stream.track = null;
        stream.duration = 0;
        try {
            stream.audio.pause();
        } catch (e) {
        }
        return;
    }

    const anchor = scheduleAnchor(url, data, perf);
    stream.basePosition = anchor.position;
    stream.basePerf = anchor.perf;
    stream.duration = Number(data.duration) || 0;

    if (stream.track !== data.track) {
        stream.track = data.track;
        stream.loading = true;
        stream.pendingSeek = stream.basePosition;
        stream.audio.src = trackUrl(data.url);
        return;
    }

    correctDrift(stream);
}

function syncStream(stream, force) {
    if (typeof fetch !== "function" || stream.syncing) {
        return;
    }

    const perf = nowMs();
    if (!force && stream.lastSync && perf - stream.lastSync < SYNC_RETRY_MS) {
        return;
    }

    const url = scheduleUrl(stream.station);

    stream.syncing = true;
    fetch(url, {cache: "no-store"})
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => applySchedule(stream, data, url))
        .catch(() => {
            stream.lastSync = 0;
        })
        .finally(() => {
            stream.syncing = false;
        });
}

function getStream(world, station) {
    let byStation = streams.get(world);
    if (!byStation) {
        byStation = new Map();
        streams.set(world, byStation);
    }

    let stream = byStation.get(station);
    if (stream) {
        return stream;
    }

    const audio = new Audio();
    audio.preload = "auto";
    audio.loop = false;
    audio.volume = 0;

    stream = {
        station,
        audio,
        radios: new Map(),
        blocked: false,
        track: null,
        duration: 0,
        basePosition: 0,
        basePerf: nowMs(),
        pendingSeek: 0,
        loading: false,
        lastSync: 0,
        lastCorrect: 0,
        syncing: false
    };

    attachAudio(stream);
    byStation.set(station, stream);

    bindGestureRetry();

    if (volumeTimer === null) {
        volumeTimer = setInterval(updateStreams, VOLUME_UPDATE_MS);
    }

    return stream;
}

function startRadio(world, x, y, z, station) {
    if (!world || !hasAudio()) {
        return;
    }

    station = station || DEFAULT_STATION;

    // Retuning moves the radio to the other station.
    stopRadio(world, x, y, z);

    const stream = getStream(world, station);
    stream.radios.set(radioKey(x, y, z), {x, y, z});

    syncStream(stream, true);
}

function stopRadio(world, x, y, z) {
    const byStation = streams.get(world);
    if (!byStation) {
        return;
    }

    const key = radioKey(x, y, z);
    for (const [station, stream] of Array.from(byStation)) {
        if (!stream.radios.delete(key)) {
            continue;
        }
        if (stream.radios.size === 0) {
            closeStream(stream);
            byStation.delete(station);
        }
    }

    if (byStation.size === 0) {
        streams.delete(world);
    }

    closeTimer();
}

function updateStreams() {
    for (const [world, byStation] of Array.from(streams)) {
        const minecraft = world ? world.minecraft : null;
        const player = minecraft ? minecraft.player : null;

        // Leaving the world ends every stream for it.
        if (!minecraft || minecraft.world !== world || !player) {
            for (const stream of byStation.values()) {
                closeStream(stream);
            }
            streams.delete(world);
            continue;
        }

        for (const [station, stream] of Array.from(byStation)) {
            // Losing the last radio on a station stops that station's audio.
            if (stream.radios.size === 0) {
                closeStream(stream);
                byStation.delete(station);
                continue;
            }

            // Re-read the schedule after a track ends, when nothing is loaded
            // yet, and periodically to follow playlist changes. In between,
            // only nudge the audio back onto the schedule.
            if (!stream.track || nowMs() - stream.lastSync > SYNC_INTERVAL_MS) {
                syncStream(stream);
            } else {
                correctDrift(stream);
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

        if (byStation.size === 0) {
            streams.delete(world);
        }
    }

    closeTimer();
}

function refreshBlock(world, x, y, z) {
    if (world && typeof world.onBlockChanged === "function") {
        world.onBlockChanged(x, y, z);
    }
    world?.minecraft?.worldRenderer?.signTextRenderer?.updateBlockLabel(world, x, y, z);
}

// Loads the station list from the streamer once; later calls reuse the result
// until the screen is opened again (which retries after a failure).
function loadStations() {
    if (stationsPromise) {
        return stationsPromise;
    }
    if (typeof fetch !== "function") {
        return Promise.resolve(stationList);
    }

    stationsPromise = fetch(`${BASE_URL}/api/stations`, {cache: "no-store"})
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
            const list = data && Array.isArray(data.stations) ? data.stations : null;
            if (list && list.length > 0) {
                stationList.length = 0;
                for (const entry of list) {
                    if (entry && entry.id) {
                        stationList.push({
                            id: String(entry.id),
                            name: String(entry.name || entry.id),
                            tracks: Number(entry.tracks) || 0
                        });
                    }
                }
                stationsLoaded = true;
            }
            return stationList;
        })
        .catch(() => stationList)
        .finally(() => {
            stationsPromise = null;
        });

    return stationsPromise;
}

export default class BlockRadio extends Block {

    static TEXTURE_TOP = 'radio_top';
    static TEXTURE_SIDE_ON = 'radio_side_on';
    static TEXTURE_SIDE_OFF = 'radio_side_off';
    static TEXTURE_BOTTOM = 'radio_bottom';
    static TEXTURE_FRONT = 'radio_front';

    static LABEL_TEXT = 'Radio on';
    static LABEL_COLOR = 0xffffff;

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Radio";
        this.shiftDescription = "Right-click to pick a station";
        this.hardness = 0.8;
        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
        this.rotationType = Block.ROTATION_HORIZONTAL;
        this.hasBlockLabel = true;
    }

    static DEFAULT_STATION = DEFAULT_STATION;

    static getStations() {
        return stationList;
    }

    static areStationsLoaded() {
        return stationsLoaded;
    }

    static loadStations() {
        return loadStations();
    }

    static stationName(station) {
        return stationName(station);
    }

    // The station a client is tuned into is local to that client, so it lives
    // here rather than in block data.
    static getStation(world, x, y, z) {
        if (!world || typeof x !== "number") {
            return null;
        }

        const byStation = streams.get(world);
        if (!byStation) {
            return null;
        }

        const key = radioKey(x, y, z);
        for (const [station, stream] of byStation) {
            if (stream.radios.has(key)) {
                return station;
            }
        }
        return null;
    }

    static isTunedIn(world, x, y, z) {
        return BlockRadio.getStation(world, x, y, z) !== null;
    }

    static setStation(world, x, y, z, station) {
        if (!world) {
            return;
        }
        startRadio(world, x, y, z, station || DEFAULT_STATION);
        refreshBlock(world, x, y, z);
    }

    static turnOff(world, x, y, z) {
        if (!world) {
            return;
        }
        stopRadio(world, x, y, z);
        refreshBlock(world, x, y, z);
    }

    static facingFromData(data) {
        const facing = typeof data === 'number' ? (data & 7) : 2;
        return facing >= 2 && facing <= 5 ? facing : 2;
    }

    getTextureForFace(face, data, x, y, z, world) {
        if (face === EnumBlockFace.TOP) {
            return BlockRadio.TEXTURE_TOP;
        }
        if (face === EnumBlockFace.BOTTOM) {
            return BlockRadio.TEXTURE_BOTTOM;
        }

        const facing = BlockRadio.facingFromData(data);
        if ((face === EnumBlockFace.NORTH && facing === 2)
            || (face === EnumBlockFace.SOUTH && facing === 3)
            || (face === EnumBlockFace.WEST && facing === 4)
            || (face === EnumBlockFace.EAST && facing === 5)) {
            return BlockRadio.TEXTURE_FRONT;
        }

        return BlockRadio.isTunedIn(world, x, y, z)
            ? BlockRadio.TEXTURE_SIDE_ON
            : BlockRadio.TEXTURE_SIDE_OFF;
    }

    // The dial readout is drawn by the sign text renderer on the front face.
    getBlockLabel(world, x, y, z) {
        const station = BlockRadio.getStation(world, x, y, z);
        if (station === null) {
            return null;
        }

        let name = stationName(station);
        if (name.length > 14) {
            name = name.slice(0, 14);
        }

        return {
            text: `${BlockRadio.LABEL_TEXT}\n${name}`,
            color: BlockRadio.LABEL_COLOR
        };
    }

    onMouseButton(world, x, y, z, button) {
        if (button !== 2) {
            return false;
        }

        const minecraft = world ? world.minecraft : null;
        if (minecraft && minecraft.player && typeof minecraft.displayScreen === "function") {
            minecraft.displayScreen(new GuiRadio(minecraft.player, {x, y, z}));
            return true;
        }

        // Server / headless fallback: no screen to open, so just toggle.
        if (BlockRadio.isTunedIn(world, x, y, z)) {
            BlockRadio.turnOff(world, x, y, z);
        } else {
            BlockRadio.setStation(world, x, y, z, BlockRadio.getStation(world, x, y, z) || DEFAULT_STATION);
        }

        world?.minecraft?.player?.swingArm?.();

        return true;
    }

    onBlockRemoved(world, x, y, z) {
        stopRadio(world, x, y, z);
        world?.minecraft?.worldRenderer?.signTextRenderer?.removeBlockLabel(`${x},${y},${z}`);
    }
}
