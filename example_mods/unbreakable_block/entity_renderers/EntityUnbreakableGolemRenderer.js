// The renderer for EntityUnbreakableGolem (Patchwork 1.2.0).
//
// Renderers in entity_renderers/ (or renderers/) are paired with their entity
// automatically by normalized class name: EntityUnbreakableGolemRenderer
// matches EntityUnbreakableGolem. An explicit static `entity = "..."` on the
// renderer also works when the names do not line up.
//
// CustomEntityRenderer already ships a textured box model, so an empty
// subclass is enough to see the golem in the world. Override its model
// methods (ModelBase / ModelRenderer) for custom geometry.
export default class EntityUnbreakableGolemRenderer extends CustomEntityRenderer {
    // static entity = "unbreakable_golem"; // explicit pairing (optional)
}
