// Natural animal spawns are decided by the server. This only checks how many
// animals a client already holds, so a join that restored a full herd from
// entities.bin does not stack a second herd on top of it when the server's
// spawn messages arrive.
const POPULATION_RADIUS = 64;
const MAX_ANIMALS = 12;

export function countNearbyAnimals(world, x, z, radius = POPULATION_RADIUS) {
    let count = 0;

    for (const entity of world.entities) {
        if (!entity || entity.isDead || !entity.constructor.IS_ANIMAL) continue;

        const dx = entity.x - x;
        const dz = entity.z - z;
        if (dx * dx + dz * dz > radius * radius) continue;

        count++;
    }

    return count;
}

export function canAcceptAnimalSpawn(world, x, z) {
    return countNearbyAnimals(world, x, z) < MAX_ANIMALS;
}
