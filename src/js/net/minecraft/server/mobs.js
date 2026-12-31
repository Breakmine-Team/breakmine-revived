import { BlockRegistry } from '../client/world/block/BlockRegistry.js';
import { getPlayers } from './players.js';
import { getBlockAt, getWorldTime } from './world.js';
import { getGeneratedColumn, getWorldType } from './WorldGen.js';
import config from './config.js';

const SPAWN_INTERVAL_TICKS = 300;
const HOSTILE_SPAWN_INTERVAL_TICKS = 200;
const MAX_HOSTILES = 8;
const HOSTILE_MIN_DISTANCE = 12;
const HOSTILE_MAX_DISTANCE = 36;
const HOSTILE_LIFETIME_TICKS = 12000;
const NIGHT_START = 13000;
const NIGHT_END = 23000;

const MIN_DISTANCE = 16;
const MAX_DISTANCE = 48;

const POPULATION_RADIUS = 64;
const MAX_ANIMALS = 12;
const MOB_LIFETIME_TICKS = 24000;

const SPAWN_ATTEMPTS = 12;

const BROADCAST_RANGE = 80;

const NON_SURFACE_IDS = new Set([17, 18]);

const spawnedAnimals = [];
const spawnedHostiles = [];
let ticks = 0;

function pruneAnimals() {
    for (let i = spawnedAnimals.length - 1; i >= 0; i--) {
        if (ticks - spawnedAnimals[i].tick > MOB_LIFETIME_TICKS) {
            spawnedAnimals.splice(i, 1);
        }
    }
}

function pruneHostiles() {
    for (let i = spawnedHostiles.length - 1; i >= 0; i--) {
        if (ticks - spawnedHostiles[i].tick > HOSTILE_LIFETIME_TICKS) {
            spawnedHostiles.splice(i, 1);
        }
    }
}

function countHostilesNear(player) {
    let count = 0;
    for (const hostile of spawnedHostiles) {
        const dx = hostile.x - player.x;
        const dz = hostile.z - player.z;
        if (dx * dx + dz * dz <= POPULATION_RADIUS * POPULATION_RADIUS) {
            count++;
        }
    }
    return count;
}

function findHostileSpawnSpot(player, worldType) {
    const angle = Math.random() * Math.PI * 2;
    const distance = HOSTILE_MIN_DISTANCE + Math.random() * (HOSTILE_MAX_DISTANCE - HOSTILE_MIN_DISTANCE);

    const x = Math.floor(player.x + Math.cos(angle) * distance);
    const z = Math.floor(player.z + Math.sin(angle) * distance);

    const blocks = getGeneratedColumn(x >> 4, z >> 4, worldType);
    if (!blocks) {
        return null;
    }

    const lx = x & 15;
    const lz = z & 15;
    let top = -1;
    for (let y = 255; y >= 0; y--) {
        const id = blocks[(y << 8) | (lz << 4) | lx];
        if (id !== 0 && !NON_SURFACE_IDS.has(id)) {
            top = y;
            break;
        }
    }

    if (top <= 1 || top + 2 >= 256) {
        return null;
    }

    const groundId = getBlockAt(x, top, z);
    if (groundId === 0 || groundId === -1) {
        return null;
    }

    if (getBlockAt(x, top + 1, z) !== 0 || getBlockAt(x, top + 2, z) !== 0) {
        return null;
    }

    return {x: x + 0.5, y: top + 1, z: z + 0.5};
}

function countNear(player) {
    let count = 0;
    for (const animal of spawnedAnimals) {
        const dx = animal.x - player.x;
        const dz = animal.z - player.z;
        if (dx * dx + dz * dz <= POPULATION_RADIUS * POPULATION_RADIUS) {
            count++;
        }
    }
    return count;
}

function findSpawnSpot(player, worldType) {
    const angle = Math.random() * Math.PI * 2;
    const distance = MIN_DISTANCE + Math.random() * (MAX_DISTANCE - MIN_DISTANCE);

    const x = Math.floor(player.x + Math.cos(angle) * distance);
    const z = Math.floor(player.z + Math.sin(angle) * distance);

    const blocks = getGeneratedColumn(x >> 4, z >> 4, worldType);
    if (!blocks) {
        return null;
    }

    const lx = x & 15;
    const lz = z & 15;
    let top = -1;
    for (let y = 255; y >= 0; y--) {
        const id = blocks[(y << 8) | (lz << 4) | lx];
        if (id !== 0 && !NON_SURFACE_IDS.has(id)) {
            top = y;
            break;
        }
    }

    if (top <= 1 || top + 2 >= 256) {
        return null;
    }

    if (getBlockAt(x, top, z) !== BlockRegistry.GRASS.id) {
        return null;
    }

    if (getBlockAt(x, top + 1, z) !== 0 || getBlockAt(x, top + 2, z) !== 0) {
        return null;
    }

    return {x: x + 0.5, y: top + 1, z: z + 0.5};
}

function broadcastAnimalSpawn(type, x, y, z, yaw) {
    const message = JSON.stringify({
        type: 'spawnEntity',
        entityType: type,
        x,
        y,
        z,
        yaw,
        pitch: 0,
        natural: true
    });

    for (const player of getPlayers().values()) {
        if (player.eid == null || !player.ws || player.ws.readyState !== 1) continue;
        if ((player.dimension ?? 0) !== 0) continue;

        const dx = player.x - x;
        const dz = player.z - z;
        if (dx * dx + dz * dz > BROADCAST_RANGE * BROADCAST_RANGE) continue;

        player.ws.send(message);
    }
}

export function tickMobSpawning() {
    ticks++;

    if (ticks % SPAWN_INTERVAL_TICKS === 0) {
        tickAnimalSpawning();
    }

    if (ticks % HOSTILE_SPAWN_INTERVAL_TICKS === 0) {
        tickHostileSpawning();
    }
}

function tickHostileSpawning() {
    pruneHostiles();

    const worldType = getWorldType();
    if (worldType === 'hellish' || config.forcePlains) {
        return;
    }

    const time = getWorldTime(0);
    if (time < NIGHT_START || time >= NIGHT_END) {
        return;
    }

    for (const player of getPlayers().values()) {
        if (player.eid == null || !player.ws || player.ws.readyState !== 1) continue;
        if ((player.dimension ?? 0) !== 0) continue;
        if (!Number.isFinite(player.x) || !Number.isFinite(player.z)) continue;

        if (countHostilesNear(player) >= MAX_HOSTILES) {
            continue;
        }

        for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt++) {
            const spot = findHostileSpawnSpot(player, worldType);
            if (spot === null) continue;

            const type = Math.random() < 0.5 ? 'Zombie' : 'Skeleton';
            spawnedHostiles.push({x: spot.x, z: spot.z, tick: ticks});
            broadcastAnimalSpawn(type, spot.x, spot.y, spot.z, Math.random() * 360);
            break;
        }
    }
}

function tickAnimalSpawning() {
    pruneAnimals();

    const worldType = getWorldType();
    if (worldType === 'hellish' || config.forcePlains) {
        return;
    }

    for (const player of getPlayers().values()) {
        if (player.eid == null || !player.ws || player.ws.readyState !== 1) continue;
        if ((player.dimension ?? 0) !== 0) continue;
        if (!Number.isFinite(player.x) || !Number.isFinite(player.z)) continue;

        if (countNear(player) >= MAX_ANIMALS) {
            continue;
        }

        for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt++) {
            const spot = findSpawnSpot(player, worldType);
            if (spot === null) continue;

            const roll = Math.random();
            const type = roll < 0.34 ? 'Chicken' : roll < 0.67 ? 'Cow' : 'Pig';
            spawnedAnimals.push({x: spot.x, z: spot.z, tick: ticks});
            broadcastAnimalSpawn(type, spot.x, spot.y, spot.z, Math.random() * 360);
            break;
        }
    }
}
