const registry = new Map();
const classToId = new Map();

function normalizeEntityId(id, modId = null) {
    if (typeof id !== 'string') return null;
    let value = id.trim().toLowerCase();
    if (!value) return null;
    if (!value.includes(':')) value = `${modId || 'breakmine'}:${value}`;
    return value;
}

function createEntityInstance(entry, minecraft, world, x, y, z, options = {}) {
    const EntityClass = entry.EntityClass;
    let entity = null;

    try {
        entity = new EntityClass(minecraft, world, options.entityId ?? -2, x, y, z);
    } catch (err) {
        try {
            entity = new EntityClass(minecraft, world, options.entityId ?? -2);
        } catch (innerErr) {
            console.error(`[Patchwork] Failed to create custom entity '${entry.id}':`, innerErr);
            return null;
        }
    }

    if (!entity) return null;
    if (entity.world === undefined || entity.world === null) entity.world = world;
    if (!Number.isFinite(entity.x) || !Number.isFinite(entity.y) || !Number.isFinite(entity.z)
        || (x !== undefined && entity.x === 0 && x !== 0)
        || (y !== undefined && entity.y === 0 && y !== 0)
        || (z !== undefined && entity.z === 0 && z !== 0)) {
        if (typeof entity.setPosition === 'function') entity.setPosition(x, y, z);
    }
    if (typeof entity.setPosition === 'function') {
        entity.setPosition(x, y, z);
        if ('prevX' in entity) entity.prevX = x;
        if ('prevY' in entity) entity.prevY = y;
        if ('prevZ' in entity) entity.prevZ = z;
    }
    if (typeof entity.setRotation === 'function') {
        const yaw = Number.isFinite(options.yaw) ? options.yaw : (Number.isFinite(entity.rotationYaw) ? entity.rotationYaw : 0);
        const pitch = Number.isFinite(options.pitch) ? options.pitch : (Number.isFinite(entity.rotationPitch) ? entity.rotationPitch : 0);
        entity.setRotation(yaw, pitch);
        entity.prevRotationYaw = yaw;
        entity.prevRotationPitch = pitch;
    }
    if (Number.isFinite(options.health) && 'health' in entity) {
        entity.health = options.health;
    }
    if (options.properties && typeof options.properties === 'object') {
        Object.assign(entity, options.properties);
    }
    if (options.metaData && typeof options.metaData === 'object' && entity.metaData) {
        Object.assign(entity.metaData, options.metaData);
    }

    return entity;
}

export class EntityRegistry {
    static normalizeId(id, modId = null) {
        return normalizeEntityId(id, modId);
    }

    static register(id, EntityClass, RendererClass = null, options = {}) {
        const normalized = normalizeEntityId(id, options.modId || null);
        if (!normalized) throw new Error('EntityRegistry.register needs a valid entity id.');
        if (typeof EntityClass !== 'function') throw new Error(`Entity class for '${normalized}' is invalid.`);
        if (RendererClass !== null && typeof RendererClass !== 'function') {
            throw new Error(`Entity renderer for '${normalized}' is invalid.`);
        }

        const entry = {
            id: normalized,
            EntityClass,
            RendererClass,
            modId: options.modId || null,
            options: { ...options }
        };

        registry.set(normalized, entry);
        classToId.set(EntityClass, normalized);
        return entry;
    }

    static get(id, modId = null) {
        const normalized = normalizeEntityId(id, modId);
        if (!normalized) return null;
        return registry.get(normalized) || registry.get(id) || null;
    }

    static getByClass(EntityClass) {
        const id = classToId.get(EntityClass);
        return id ? registry.get(id) || null : null;
    }

    static has(id, modId = null) {
        return EntityRegistry.get(id, modId) !== null;
    }

    static unregister(id, modId = null) {
        const entry = EntityRegistry.get(id, modId);
        if (!entry) return false;
        registry.delete(entry.id);
        if (classToId.get(entry.EntityClass) === entry.id) {
            classToId.delete(entry.EntityClass);
        }
        return true;
    }

    static unregisterMod(modId) {
        let count = 0;
        for (const [id, entry] of [...registry.entries()]) {
            if (entry.modId !== modId) continue;
            registry.delete(id);
            if (classToId.get(entry.EntityClass) === id) {
                classToId.delete(entry.EntityClass);
            }
            count++;
        }
        return count;
    }

    static getAll() {
        return [...registry.values()];
    }

    static create(id, minecraft, world, x, y, z, options = {}) {
        const entry = EntityRegistry.get(id);
        if (!entry) return null;
        return createEntityInstance(entry, minecraft, world, x, y, z, options);
    }
}

export { normalizeEntityId };
