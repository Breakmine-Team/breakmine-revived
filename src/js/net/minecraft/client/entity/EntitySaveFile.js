// entities.bin layout, little endian:
//   0  "ENTB"            magic
//   4  uint32            version
//   8  uint32            record count
//   12 fixed-size records:
//        uint8   type id
//        float32 x, y, z
//        float32 yaw
//        float32 health
//
// Only entities that live on the client are stored here; players, dropped
// items and ragdolls have their own save paths.
const MAGIC = [0x45, 0x4e, 0x54, 0x42];
const VERSION = 1;
const HEADER_SIZE = 12;
const RECORD_SIZE = 21;

// Entity classes are resolved when a file is read rather than imported at the
// top: spawn egg items already pull the animals out of BlockRegistry, and a
// static import here would close that cycle from the save path as well.
const TYPE_LOADERS = new Map([
    [1, () => import('./CowEntity.js')],
    [2, () => import('./PigEntity.js')],
    [3, () => import('./ChickenEntity.js')],
    [4, () => import('./MinecartEntity.js')],
]);

const loadedTypes = new Map();

export function encodeEntityFile(entities) {
    const records = [];
    if (Array.isArray(entities)) {
        for (const entity of entities) {
            // A cart another player owns is only drawn here, never saved.
            if (!entity || entity.isDead || entity.remote === true) continue;
            const typeId = entity.constructor.SAVE_TYPE_ID;
            if (!TYPE_LOADERS.has(typeId)) continue;
            records.push({typeId, entity});
        }
    }

    const buffer = new ArrayBuffer(HEADER_SIZE + records.length * RECORD_SIZE);
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    bytes.set(MAGIC, 0);
    view.setUint32(4, VERSION, true);
    view.setUint32(8, records.length, true);

    let offset = HEADER_SIZE;
    for (const {typeId, entity} of records) {
        view.setUint8(offset, typeId);
        view.setFloat32(offset + 1, finite(entity.x), true);
        view.setFloat32(offset + 5, finite(entity.y), true);
        view.setFloat32(offset + 9, finite(entity.z), true);
        view.setFloat32(offset + 13, finite(entity.rotationYaw), true);
        view.setFloat32(offset + 17, Math.max(1, finite(entity.health, 10)), true);
        offset += RECORD_SIZE;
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
    if (view.getUint32(4, true) !== VERSION) return [];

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
