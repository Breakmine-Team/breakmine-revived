import { getPlayers } from './players.js';
import { createRadioStatePacket } from './packets.js';
import {
    RADIO_MAX_STATION_LENGTH,
    RADIO_SOURCE_BLOCK,
    RADIO_SOURCE_PORTABLE
} from '../util/RadioConstants.js';

const portableRadios = new Map();

const blockRadios = new Map();

const BLOCK_RADIO_REACH = 8;

function normalizeStation(station) {
    if (typeof station !== 'string') {
        return '';
    }

    return station.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, RADIO_MAX_STATION_LENGTH);
}

function blockKey(dimension, x, y, z) {
    return `${dimension}:${x},${y},${z}`;
}

function sendRadioState(player, source) {
    if (!player?.ws || player.ws.readyState !== 1) {
        return;
    }
    player.ws.send(createRadioStatePacket(source));
}

function broadcast(dimension, makeSource, except = null) {
    for (const other of getPlayers().values()) {
        if (other === except) continue;
        if ((other.dimension ?? 0) !== dimension) continue;
        sendRadioState(other, makeSource());
    }
}

function portableSource(eid, station) {
    return { kind: RADIO_SOURCE_PORTABLE, eid, station };
}

function blockSource(x, y, z, station) {
    return { kind: RADIO_SOURCE_BLOCK, x, y, z, station };
}

function setRadio(player, station) {
    if (!player || player.eid === null || player.eid === undefined) {
        return;
    }

    const value = normalizeStation(station);
    if (!value) {
        clearRadio(player);
        return;
    }

    const dimension = player.dimension ?? 0;
    const previous = portableRadios.get(player.eid) || null;

    portableRadios.set(player.eid, { station: value, dimension });

    if (previous && previous.dimension !== dimension) {
        broadcast(previous.dimension, () => portableSource(player.eid, ''), player);
    }

    broadcast(dimension, () => portableSource(player.eid, value), player);
}

function clearRadio(player) {
    if (!player || player.eid === null || player.eid === undefined) {
        return;
    }

    const previous = portableRadios.get(player.eid);
    if (!previous) {
        return;
    }

    portableRadios.delete(player.eid);
    broadcast(previous.dimension, () => portableSource(player.eid, ''), player);
}

function setBlockRadio(player, x, y, z, station) {
    if (!player) {
        return;
    }

    x = Math.floor(Number(x));
    y = Math.floor(Number(y));
    z = Math.floor(Number(z));
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        return;
    }
    if (y < 0 || y > 255) {
        return;
    }

    if (Math.abs(player.x - (x + 0.5)) > BLOCK_RADIO_REACH
        || Math.abs(player.y - y) > BLOCK_RADIO_REACH
        || Math.abs(player.z - (z + 0.5)) > BLOCK_RADIO_REACH) {
        return;
    }

    const dimension = player.dimension ?? 0;
    const value = normalizeStation(station);

    if (!value) {
        clearBlockRadio(dimension, x, y, z);
        return;
    }

    blockRadios.set(blockKey(dimension, x, y, z), { station: value, dimension, x, y, z });

    broadcast(dimension, () => blockSource(x, y, z, value));
}

function clearBlockRadio(dimension, x, y, z) {
    const key = blockKey(dimension, x, y, z);
    const previous = blockRadios.get(key);
    if (!previous) {
        return;
    }

    blockRadios.delete(key);
    broadcast(dimension, () => blockSource(x, y, z, ''));
}

function sendRadioStates(player) {
    if (!player?.ws || player.ws.readyState !== 1) {
        return;
    }

    const dimension = player.dimension ?? 0;

    for (const [eid, radio] of portableRadios) {
        if (eid === player.eid || radio.dimension !== dimension) {
            continue;
        }
        sendRadioState(player, portableSource(eid, radio.station));
    }

    for (const radio of blockRadios.values()) {
        if (radio.dimension !== dimension) {
            continue;
        }
        sendRadioState(player, blockSource(radio.x, radio.y, radio.z, radio.station));
    }
}

export {
    setRadio,
    clearRadio,
    setBlockRadio,
    clearBlockRadio,
    sendRadioStates
};
