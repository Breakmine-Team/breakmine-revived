// A custom entity, auto-registered from entities/*.js (Patchwork 1.2.0).
//
// The class name decides the entity id: EntityUnbreakableGolem becomes
// 'unbreakable_block:unbreakable_golem'. Spawn it with /unbreakable_golem or
// ModAPI.spawnEntity('unbreakable_golem', x, y, z).
//
// Every entity NEEDS a renderer: the render manager instantiates one when the
// entity is added to the world and throws if none is registered. The matching
// renderer lives in entity_renderers/EntityUnbreakableGolemRenderer.js.
export default class EntityUnbreakableGolem extends EntityLiving {

    constructor(minecraft, world, entityId, x = 0, y = 0, z = 0) {
        super(minecraft, world, entityId);

        // Bounding box size; call setPosition() again after changing it.
        this.width = 0.6;
        this.height = 1.2;
        this.health = 40;
        this.friendly = true;
        this.setPosition(x, y, z);
    }

    onLivingUpdate() {
        super.onLivingUpdate();

        // Slowly rotate in place so the golem is easy to spot.
        this.rotationYaw += 1.5;
    }
}
