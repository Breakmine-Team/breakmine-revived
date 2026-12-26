import { EntityRegistry } from "../../mod/EntityRegistry.js";

const MAGIC = [0x45, 0x4e, 0x54, 0x42];
const VERSION_V1 = 1;
const VERSION_V2 = 2;
const HEADER_SIZE = 12;
const RECORD_SIZE = 21;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const TYPE_LOADERS = new Map([
    [1, () => import('./CowEntity.js')],
    [2, () => import('./PigEntity.js')],
    [3, () => import('./ChickenEntity.js')],
    [4, () => import('./MinecartEntity.js')],
]);

const loadedTypes = new Map();

function entitySaveKey(entity) {
    const entityClass = entity.constructor;
    const registered = EntityRegistry.getByClass(entityClass);
    if (registered) return registered.id;
    const typeId = entityClass.SAVE_TYPE_ID;
    if (TYPE_LOADERS.has(typeId)) return `#${typeId}`;
    return null;
}

export function encodeEntityFile(entities) {
    const records = [];
    if (Array.isArray(entities)) {
        for (const entity of entities) {
            if (!entity || entity.isDead || entity.remote === true) continue;
            const key = entitySaveKey(entity);
            if (!key) continue;
            const nameBytes = encoder.encode(key);
            if (nameBytes.length === 0 || nameBytes.length > 255) continue;
            records.push({ nameBytes, entity });
        }
    }

    let size = HEADER_SIZE;
    for (const record of records) {
        size += 1 + record.nameBytes.length + 20;
    }

    const buffer = new ArrayBuffer(size);
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    bytes.set(MAGIC, 0);
    view.setUint32(4, VERSION_V2, true);
    view.setUint32(8, records.length, true);

    let offset = HEADER_SIZE;
    for (const { nameBytes, entity } of records) {
        view.setUint8(offset, nameBytes.length);
        offset += 1;
        bytes.set(nameBytes, offset);
        offset += nameBytes.length;
        view.setFloat32(offset, finite(entity.x), true);
        view.setFloat32(offset + 4, finite(entity.y), true);
        view.setFloat32(offset + 8, finite(entity.z), true);
        view.setFloat32(offset + 12, finite(entity.rotationYaw), true);
        view.setFloat32(offset + 16, Math.max(1, finite(entity.health, 10)), true);
        offset += 20;
    }

    return bytes;
}

export async function decodeEntityFile(input, minecraft, world) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.length < HEADER_SIZE) return [];

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < MAGIC.length; i++) {
        if (bytes[i] !== MAGIC[i]) return [];
    }

    const version = view.getUint32(4, true);
    if (version === VERSION_V1) return decodeV1(bytes, view, minecraft, world);
    if (version === VERSION_V2) return decodeV2(bytes, view, minecraft, world);
    return [];
}

async function decodeV1(bytes, view, minecraft, world) {
    const storedCount = view.getUint32(8, true);
    const availableCount = Math.floor((bytes.length - HEADER_SIZE) / RECORD_SIZE);
    const count = Math.min(storedCount, availableCount);

    const entities = [];
    let offset = HEADER_SIZE;
    for (let i = 0; i < count; i++, offset += RECORD_SIZE) {
        const EntityClass = await loadType(view.getUint8(offset));
        if (!EntityClass) continue;

        const x = view.getFloat32(offset + 1, true);
        const y = view.getFloat32(offset + 5, true);
        const z = view.getFloat32(offset + 9, true);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

        const entity = new EntityClass(minecraft, world, -2, x, y, z);
        entity.rotationYaw = view.getFloat32(offset + 13, true);
        entity.health = Math.max(1, view.getFloat32(offset + 17, true));
        entities.push(entity);
    }

    return entities;
}

async function decodeV2(bytes, view, minecraft, world) {
    const storedCount = view.getUint32(8, true);
    const entities = [];
    let offset = HEADER_SIZE;

    for (let i = 0; i < storedCount; i++) {
        if (offset + 1 > bytes.length) break;
        const nameLength = view.getUint8(offset);
        offset += 1;
        if (nameLength === 0 || offset + nameLength + 20 > bytes.length) break;

        const key = decoder.decode(bytes.subarray(offset, offset + nameLength));
        offset += nameLength;

        const x = view.getFloat32(offset, true);
        const y = view.getFloat32(offset + 4, true);
        const z = view.getFloat32(offset + 8, true);
        const yaw = view.getFloat32(offset + 12, true);
        const health = view.getFloat32(offset + 16, true);
        offset += 20;

        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

        let entity = null;
        if (key.startsWith('#')) {
            const typeId = Number(key.slice(1));
            const EntityClass = await loadType(typeId);
            if (EntityClass) {
                entity = new EntityClass(minecraft, world, -2, x, y, z);
            }
        } else if (EntityRegistry.get(key)) {
            entity = EntityRegistry.create(key, minecraft, world, x, y, z);
        }
        if (!entity) continue;

        entity.rotationYaw = Number.isFinite(yaw) ? yaw : 0;
        entity.prevRotationYaw = entity.rotationYaw;
        entity.health = Math.max(1, Number.isFinite(health) ? health : 10);
        entities.push(entity);
    }

    return entities;
}

async function loadType(typeId) {
    const loader = TYPE_LOADERS.get(typeId);
    if (!loader) return null;

    if (loadedTypes.has(typeId)) {
        return loadedTypes.get(typeId);
    }

    const module = await loader();
    loadedTypes.set(typeId, module.default);
    return module.default;
}

function finite(value, fallback = 0) {
    return Number.isFinite(value) ? value : fallback;
}
