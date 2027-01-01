import { BlockRegistry } from "./block/BlockRegistry.js";
import MuttMuttEntity from "../entity/MuttMuttEntity.js";

const SPAWN_INTERVAL_TICKS = 200;
const MUTT_RADIUS = 48;
const MAX_VILLAGE_MUTTS = 4;
const SEARCH_RADIUS = 32;
const SEARCH_ATTEMPTS = 64;

function countVillageMutts(world, x, z, radius) {
    let count = 0;
    const radiusSq = radius * radius;
    for (const entity of world.entities) {
        if (!entity || entity.isDead) continue;
        if (!(entity instanceof MuttMuttEntity)) continue;
        if (entity.constructor.NETWORK_TYPE !== "MuttMutt") continue;
        const dx = entity.x - x;
        const dz = entity.z - z;
        if (dx * dx + dz * dz <= radiusSq) {
            count++;
        }
    }
    return count;
}

function findVillageSpawn(world, originX, originZ) {
    const pathId = BlockRegistry.GRASS_PATH.getId();
    for (let attempt = 0; attempt < SEARCH_ATTEMPTS; attempt++) {
        const x = originX + Math.floor((Math.random() * 2 - 1) * SEARCH_RADIUS);
        const z = originZ + Math.floor((Math.random() * 2 - 1) * SEARCH_RADIUS);
        if (!world.chunkExists(x >> 4, z >> 4)) continue;

        const height = world.getHeightAt(x, z);
        if (height <= 1) continue;

        for (let y = Math.min(254, height); y >= Math.max(1, height - 6); y--) {
            if (world.getBlockAt(x, y, z) !== pathId) continue;
            const standY = y + 1;
            if (world.getBlockAt(x, standY, z) !== 0) continue;
            if (world.getBlockAt(x, standY + 1, z) !== 0) continue;
            return { x: x + 0.5, y: standY, z: z + 0.5 };
        }
    }
    return null;
}

export function tickVillageMutts(world) {
    if (!world || world.isFieldLocalWorld === true) return;
    if (world.ticks % SPAWN_INTERVAL_TICKS !== 0) return;

    const minecraft = world.minecraft;
    const player = minecraft?.player;
    if (!player) return;

    const px = Math.floor(player.x);
    const pz = Math.floor(player.z);

    if (countVillageMutts(world, px, pz, MUTT_RADIUS) >= MAX_VILLAGE_MUTTS) return;

    const spot = findVillageSpawn(world, px, pz);
    if (spot === null) return;

    const mutt = new MuttMuttEntity(minecraft, world, -2, spot.x, spot.y, spot.z);
    mutt.rotationYaw = Math.random() * 360;
    world.addEntity(mutt);
}
