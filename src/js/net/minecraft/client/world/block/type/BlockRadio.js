import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiRadio from "../../../gui/screens/GuiRadio.js";
import ClientRadioStatePacket from "../../../network/packet/play/client/ClientRadioStatePacket.js";
import { RADIO_SOURCE_BLOCK } from "../../../../util/RadioConstants.js";

const BASE_URL = "https://livestreammusic.breakmine.com";
const DEFAULT_STATION = "main";

const SYNC_INTERVAL_MS = 10000;
const SYNC_RETRY_MS = 1000;
const DRIFT_TOLERANCE_SEC = 0.4;
const DRIFT_CHECK_MS = 1000;

const HEARING_RANGE = 24;

const PORTABLE_HEARING_RANGE = 3;
const PORTABLE_GAIN = 0.4;
const PORTABLE_KEY = "portable";
const REMOTE_PORTABLE_PREFIX = "remote:";

const VOLUME_UPDATE_MS = 200;

const streams = new Map();

const stationList = [{id: DEFAULT_STATION, name: "Main Station", tracks: 0}];
let stationsLoaded = false;
let stationsPromise = null;

let volumeTimer = null;
let gestureRetryBound = false;

function radioKey(x, y, z) {
    return `${x},${y},${z}`;
}

function radioDistance(player, radio) {
    if (radio.player) {
        const dx = player.x - radio.player.x;
        const dy = player.y - radio.player.y;
        const dz = player.z - radio.player.z;
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    const dx = player.x - (radio.x + 0.5);
    const dy = player.y - (radio.y + 0.5);
    const dz = player.z - (radio.z + 0.5);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function radioLoudness(player, radio) {
    const range = radio.range || HEARING_RANGE;
    const gain = radio.gain === undefined ? 1 : radio.gain;
    const distance = radioDistance(player, radio);
    const falloff = distance >= range ? 0 : 1 - distance / range;
    return falloff * falloff * gain;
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

function expectedPosition(stream) {
    return stream.basePosition + (nowMs() - stream.basePerf) / 1000;
}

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
        worldType: world.worldType,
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

    stopRadio(world, x, y, z);

    const stream = getStream(world, station);
    stream.radios.set(radioKey(x, y, z), {x, y, z});

    syncStream(stream, true);
}

function stopSource(world, key) {
    const byStation = streams.get(world);
    if (!byStation) {
        return;
    }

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

function stopRadio(world, x, y, z) {
    stopSource(world, radioKey(x, y, z));
}

function startPortableRadio(world, player, station) {
    if (!world || !player || !hasAudio()) {
        return;
    }

    station = station || DEFAULT_STATION;

    stopPortableRadio(world);

    const stream = getStream(world, station);
    stream.radios.set(PORTABLE_KEY, {
        player,
        local: true,
        range: PORTABLE_HEARING_RANGE,
        gain: PORTABLE_GAIN
    });

    syncStream(stream, true);
}

function stopPortableRadio(world) {
    stopSource(world, PORTABLE_KEY);
}

function portableStation(world) {
    const byStation = streams.get(world);
    if (!byStation) {
        return null;
    }

    for (const [station, stream] of byStation) {
        if (stream.radios.has(PORTABLE_KEY)) {
            return station;
        }
    }

    return null;
}

function setRemotePortableRadio(world, player, station) {
    if (!world || !player || player.id === undefined) {
        return;
    }

    const key = `${REMOTE_PORTABLE_PREFIX}${player.id}`;
    const current = streams.get(world);
    const existing = station ? current?.get(station) : null;
    if (existing && existing.radios.has(key)) {
        existing.radios.get(key).player = player;
        return;
    }

    stopSource(world, key);

    if (!station || !hasAudio()) {
        return;
    }

    const stream = getStream(world, station);
    stream.radios.set(key, {
        player,
        range: PORTABLE_HEARING_RANGE,
        gain: PORTABLE_GAIN
    });

    syncStream(stream, true);
}

function setBlockRadioSource(world, x, y, z, station) {
    if (!world) {
        return;
    }

    const key = radioKey(x, y, z);

    if (!station) {
        stopSource(world, key);
        refreshBlock(world, x, y, z);
        return;
    }

    const current = streams.get(world)?.get(station);
    if (current && current.radios.has(key)) {
        return;
    }

    stopSource(world, key);

    if (hasAudio()) {
        const stream = getStream(world, station);
        stream.radios.set(key, { x, y, z });
        syncStream(stream, true);
    }

    refreshBlock(world, x, y, z);
}

function sendBlockRadioState(world, x, y, z, station) {
    const networkHandler = world?.minecraft?.playerController?.getNetworkHandler?.();
    if (!networkHandler || typeof networkHandler.sendPacket !== "function") {
        return;
    }

    networkHandler.sendPacket(new ClientRadioStatePacket(
        RADIO_SOURCE_BLOCK,
        station || "",
        { x, y, z }
    ));
}

function updateStreams() {
    for (const [world, byStation] of Array.from(streams)) {
        const minecraft = world ? world.minecraft : null;
        const player = minecraft ? minecraft.player : null;

        if (!minecraft || minecraft.world !== world || !player) {
            for (const stream of byStation.values()) {
                closeStream(stream);
            }
            streams.delete(world);
            continue;
        }

        for (const [station, stream] of Array.from(byStation)) {
            for (const [key, radio] of Array.from(stream.radios)) {
                if (!radio.player) continue;

                if (radio.local) {
                    if (radio.player !== player || radio.player.world !== world) {
                        stream.radios.delete(key);
                    }
                    continue;
                }

                if (radio.player.world !== world
                    || typeof world.getEntityById !== "function"
                    || world.getEntityById(radio.player.id) !== radio.player) {
                    stream.radios.delete(key);
                }
            }

            if (stream.radios.size === 0) {
                closeStream(stream);
                byStation.delete(station);
                continue;
            }

            if (stream.worldType !== world.worldType) {
                closeStream(stream);
                byStation.delete(station);
                continue;
            }

            if (!stream.track || nowMs() - stream.lastSync > SYNC_INTERVAL_MS) {
                syncStream(stream);
            } else {
                correctDrift(stream);
            }

            let loudest = 0;
            for (const radio of stream.radios.values()) {
                loudest = Math.max(loudest, radioLoudness(player, radio));
            }

            const soundManager = minecraft.soundManager;
            const masterVolume = soundManager && typeof soundManager.getVolume === "function"
                ? soundManager.getVolume("block.radio")
                : 1;

            stream.audio.volume = clamp01(loudest * masterVolume);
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
    static TEXTURE_TOP_ON = 'radio_top_anim';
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
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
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

        const tuned = station || DEFAULT_STATION;
        startRadio(world, x, y, z, tuned);
        refreshBlock(world, x, y, z);
        sendBlockRadioState(world, x, y, z, tuned);
    }

    static turnOff(world, x, y, z) {
        if (!world) {
            return;
        }
        stopRadio(world, x, y, z);
        refreshBlock(world, x, y, z);
        sendBlockRadioState(world, x, y, z, "");
    }

    static startPortable(world, player, station) {
        startPortableRadio(world, player, station);
    }

    static stopPortable(world) {
        stopPortableRadio(world);
    }

    static getPortableStation(world) {
        return portableStation(world);
    }

    static isPortableTunedIn(world) {
        return portableStation(world) !== null;
    }

    static setRemotePortable(world, player, station) {
        setRemotePortableRadio(world, player, station);
    }

    static setRemoteBlock(world, x, y, z, station) {
        setBlockRadioSource(world, x, y, z, station);
    }

    static blockSourceInvalidated(world, x, y, z, typeId) {
        const byStation = streams.get(world);
        if (!byStation) {
            return;
        }

        const key = radioKey(x, y, z);
        let tuned = false;
        for (const stream of byStation.values()) {
            if (stream.radios.has(key)) {
                tuned = true;
                break;
            }
        }
        if (!tuned) {
            return;
        }

        const block = Block.getById(typeId);
        if (block && block.name === "radio") {
            return;
        }

        stopSource(world, key);
        refreshBlock(world, x, y, z);
    }

    static facingFromData(data) {
        const facing = typeof data === 'number' ? (data & 7) : 2;
        return facing >= 2 && facing <= 5 ? facing : 2;
    }

    getTextureForFace(face, data, x, y, z, world) {
        if (face === EnumBlockFace.TOP) {
            return BlockRadio.isTunedIn(world, x, y, z)
                ? BlockRadio.TEXTURE_TOP_ON
                : BlockRadio.TEXTURE_TOP;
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
