// The bottom of the world. Nothing holds anything up below it, so collision
// queries that reach under it are answered with an invisible floor there, and
// anything that ends up underneath is put back on top of it.
//
// Shared here instead of on World because the entity classes need it too, and
// importing World from an entity closes a module loop through the blocks.
export const VOID_FLOOR_Y = 0.0;
