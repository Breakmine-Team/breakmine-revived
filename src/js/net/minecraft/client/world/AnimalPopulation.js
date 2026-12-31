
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
