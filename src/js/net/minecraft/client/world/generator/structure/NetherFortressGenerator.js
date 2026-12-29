import { BlockRegistry } from "../../block/BlockRegistry.js";

const AIR_ID = 0;

const NORTH = "NORTH";
const SOUTH = "SOUTH";
const WEST = "WEST";
const EAST = "EAST";
const HORIZONTAL = [NORTH, SOUTH, WEST, EAST];

const PRIMARY_WEIGHTS = [
    { kind: "straight", weight: 30, max: 0, repeat: true },
    { kind: "crossing3", weight: 10, max: 4, repeat: false },
    { kind: "crossing", weight: 10, max: 4, repeat: false },
    { kind: "stairs", weight: 10, max: 3, repeat: false },
    { kind: "throne", weight: 5, max: 2, repeat: false },
    { kind: "entrance", weight: 5, max: 1, repeat: false }
];

const SECONDARY_WEIGHTS = [
    { kind: "corridor5", weight: 25, max: 0, repeat: true },
    { kind: "crossing2", weight: 15, max: 5, repeat: false },
    { kind: "corridor2", weight: 5, max: 10, repeat: false },
    { kind: "corridor", weight: 5, max: 10, repeat: false },
    { kind: "corridor3", weight: 10, max: 3, repeat: true },
    { kind: "corridor4", weight: 7, max: 2, repeat: false }
];

const PIECE_SPECS = {
    straight: [-1, -3, 0, 5, 10, 19],
    crossing3: [-8, -3, 0, 19, 10, 19],
    crossing: [-2, 0, 0, 7, 9, 7],
    crossing2: [-1, 0, 0, 5, 7, 5],
    corridor: [-1, 0, 0, 5, 7, 5],
    corridor2: [-1, 0, 0, 5, 7, 5],
    corridor3: [-1, -7, 0, 5, 14, 10],
    corridor4: [-3, 0, 0, 9, 7, 9],
    corridor5: [-1, 0, 0, 5, 7, 5],
    stairs: [-2, 0, 0, 7, 11, 7],
    throne: [-2, 0, 0, 7, 8, 9],
    entrance: [-5, -3, 0, 13, 14, 13],
    end: [-1, -3, 0, 5, 10, 8]
};

function hashString(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function createRandom(seedString, regionX, regionZ) {
    let state = hashString(`${seedString}:${regionX}:${regionZ}`);
    const next = () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0);
    };
    return {
        next,
        nextInt(max = -1) {
            if (max <= 0) return 0;
            return next() % max;
        }
    };
}

function componentBoundingBox(x, y, z, xOffset, yOffset, zOffset, width, height, depth, mode) {
    switch (mode) {
        case NORTH:
            return {
                minX: x + xOffset,
                minY: y + yOffset,
                minZ: z - depth + 1 + zOffset,
                maxX: x + width - 1 + xOffset,
                maxY: y + height - 1 + yOffset,
                maxZ: z + zOffset
            };
        case WEST:
            return {
                minX: x - depth + 1 + zOffset,
                minY: y + yOffset,
                minZ: z + xOffset,
                maxX: x + zOffset,
                maxY: y + height - 1 + yOffset,
                maxZ: z + width - 1 + xOffset
            };
        case EAST:
            return {
                minX: x + zOffset,
                minY: y + yOffset,
                minZ: z + xOffset,
                maxX: x + depth - 1 + zOffset,
                maxY: y + height - 1 + yOffset,
                maxZ: z + width - 1 + xOffset
            };
        case SOUTH:
        default:
            return {
                minX: x + xOffset,
                minY: y + yOffset,
                minZ: z + zOffset,
                maxX: x + width - 1 + xOffset,
                maxY: y + height - 1 + yOffset,
                maxZ: z + depth - 1 + zOffset
            };
    }
}

function intersects(a, b) {
    return !(a.maxX < b.minX || a.minX > b.maxX
        || a.maxY < b.minY || a.minY > b.maxY
        || a.maxZ < b.minZ || a.minZ > b.maxZ);
}

function intersectsChunk(box, chunkX, chunkZ) {
    const minX = chunkX * 16;
    const minZ = chunkZ * 16;
    return !(box.maxX < minX || box.minX > minX + 15
        || box.maxZ < minZ || box.minZ > minZ + 15);
}

class FortressPiece {
    constructor(kind, mode, bbox, type, fillSeed = 0) {
        this.kind = kind;
        this.mode = mode;
        this.bbox = bbox;
        this.type = type;
        this.fillSeed = fillSeed;
        this.ctx = null;
    }

    transformX(x, z) {
        switch (this.mode) {
            case WEST: return this.bbox.maxX - z;
            case EAST: return this.bbox.minX + z;
            case NORTH:
            case SOUTH:
            default: return this.bbox.minX + x;
        }
    }

    transformZ(x, z) {
        switch (this.mode) {
            case NORTH: return this.bbox.maxZ - z;
            case WEST:
            case EAST: return this.bbox.minZ + x;
            case SOUTH:
            default: return this.bbox.minZ + z;
        }
    }

    setLocal(x, y, z, typeId) {
        const wx = this.transformX(x, z);
        const wy = this.bbox.minY + y;
        const wz = this.transformZ(x, z);
        this.ctx.set(wx, wy, wz, typeId);
    }

    fill(x1, y1, z1, x2, y2, z2, typeId) {
        const minX = Math.min(x1, x2);
        const maxX = Math.max(x1, x2);
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        const minZ = Math.min(z1, z2);
        const maxZ = Math.max(z1, z2);
        for (let y = minY; y <= maxY; y++) {
            for (let z = minZ; z <= maxZ; z++) {
                for (let x = minX; x <= maxX; x++) {
                    this.setLocal(x, y, z, typeId);
                }
            }
        }
    }

    support(x, y, z) {
        const wx = this.transformX(x, z);
        const wy = this.bbox.minY + y;
        const wz = this.transformZ(x, z);
        this.ctx.support(wx, wy, wz);
    }

    shiftY(delta) {
        this.bbox.minY += delta;
        this.bbox.maxY += delta;
    }
}

export default class NetherFortressGenerator {

    static REGION_SIZE = 16;
    static MAX_DISTANCE = 112;

    constructor(generator, seed) {
        this.generator = generator;
        this.seedString = seed !== null && seed !== undefined && typeof seed.toString === "function"
            ? seed.toString()
            : String(seed);

        this.BRICK_ID = BlockRegistry.HELL_BRICKS.getId();
        this.FENCE_ID = BlockRegistry.HELL_BRICK_FENCE.getId();
        this.LAVA_ID = BlockRegistry.LAVA.getId();

        this.cache = new Map();
    }

    generateInChunk(chunkX, chunkZ, primer) {
        const regionX = chunkX >> 4;
        const regionZ = chunkZ >> 4;

        const brickId = this.BRICK_ID;
        const lavaId = this.LAVA_ID;

        for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
                const fortress = this.getFortress(regionX + dx, regionZ + dz);
                if (!fortress) continue;

                let touchesChunk = false;
                for (const piece of fortress.pieces) {
                    if (intersectsChunk(piece.bbox, chunkX, chunkZ)) {
                        touchesChunk = true;
                        break;
                    }
                }
                if (!touchesChunk) continue;

                const ctx = {
                    chunkX,
                    chunkZ,
                    primer,
                    set(wx, wy, wz, typeId) {
                        if (wy < 0 || wy >= 256) return;
                        if ((wx >> 4) !== chunkX || (wz >> 4) !== chunkZ) return;
                        primer.set(wx & 15, wy, wz & 15, typeId);
                    },
                    support(wx, wy, wz) {
                        if (wy < 1 || wy >= 256) return;
                        if ((wx >> 4) !== chunkX || (wz >> 4) !== chunkZ) return;
                        const lx = wx & 15;
                        const lz = wz & 15;
                        let y = wy;
                        while (y > 1) {
                            const id = primer.get(lx, y, lz);
                            if (id === AIR_ID || id === lavaId) {
                                primer.set(lx, y, lz, brickId);
                            } else if (id !== brickId) {
                                break;
                            }
                            y--;
                        }
                    }
                };

                for (const piece of fortress.pieces) {
                    if (!intersectsChunk(piece.bbox, chunkX, chunkZ)) continue;
                    this.applyPiece(piece, ctx);
                }
            }
        }
    }

    getFortress(regionX, regionZ) {
        const key = `${regionX},${regionZ}`;
        if (this.cache.has(key)) {
            return this.cache.get(key);
        }

        const fortress = this.buildFortress(regionX, regionZ);
        if (this.cache.size >= 64) {
            this.cache.delete(this.cache.keys().next().value);
        }
        this.cache.set(key, fortress);
        return fortress;
    }

    buildFortress(regionX, regionZ) {
        const rand = createRandom(this.seedString, regionX, regionZ);

        rand.nextInt();
        if (rand.nextInt(3) !== 0) {
            return null;
        }

        const anchorChunkX = (regionX << 4) + 4 + rand.nextInt(8);
        const anchorChunkZ = (regionZ << 4) + 4 + rand.nextInt(8);
        const centerX = anchorChunkX * 16 + 2;
        const centerZ = anchorChunkZ * 16 + 2;

        const start = new FortressPiece("crossing3", HORIZONTAL[rand.nextInt(4)], {
            minX: centerX,
            minY: 64,
            minZ: centerZ,
            maxX: centerX + 18,
            maxY: 73,
            maxZ: centerZ + 18
        }, 0);

        start.primaryWeights = PRIMARY_WEIGHTS.map(w => ({ ...w, count: 0 }));
        start.secondaryWeights = SECONDARY_WEIGHTS.map(w => ({ ...w, count: 0 }));
        start.lastWeight = null;

        const components = [start];
        const pending = [];

        this.buildChildren(start, components, pending, rand);

        while (pending.length > 0) {
            const index = rand.nextInt(pending.length);
            const piece = pending.splice(index, 1)[0];
            this.buildChildren(piece, components, pending, rand);
        }

        if (components.length <= 1) {
            return null;
        }

        const shift = (48 + rand.nextInt(23)) - 64;
        for (const piece of components) {
            piece.shiftY(shift);
        }

        return { pieces: components };
    }

    buildChildren(piece, components, pending, rand) {
        const start = components[0];
        switch (piece.kind) {
            case "corridor":
                this.addNext(start, components, pending, rand, piece, "x", 0, 1, true);
                break;
            case "corridor2":
                this.addNext(start, components, pending, rand, piece, "z", 0, 1, true);
                break;
            case "corridor3":
                this.addNext(start, components, pending, rand, piece, "normal", 1, 0, true);
                break;
            case "corridor4": {
                const offset = piece.mode === WEST || piece.mode === NORTH ? 5 : 1;
                this.addNext(start, components, pending, rand, piece, "x", 0, offset, rand.nextInt(8) > 0);
                this.addNext(start, components, pending, rand, piece, "z", 0, offset, rand.nextInt(8) > 0);
                break;
            }
            case "corridor5":
                this.addNext(start, components, pending, rand, piece, "normal", 1, 0, true);
                break;
            case "crossing":
                this.addNext(start, components, pending, rand, piece, "normal", 2, 0, false);
                this.addNext(start, components, pending, rand, piece, "x", 0, 2, false);
                this.addNext(start, components, pending, rand, piece, "z", 0, 2, false);
                break;
            case "crossing2":
                this.addNext(start, components, pending, rand, piece, "normal", 1, 0, true);
                this.addNext(start, components, pending, rand, piece, "x", 0, 1, true);
                this.addNext(start, components, pending, rand, piece, "z", 0, 1, true);
                break;
            case "crossing3":
                this.addNext(start, components, pending, rand, piece, "normal", 8, 3, false);
                this.addNext(start, components, pending, rand, piece, "x", 3, 8, false);
                this.addNext(start, components, pending, rand, piece, "z", 3, 8, false);
                break;
            case "stairs":
                this.addNext(start, components, pending, rand, piece, "z", 6, 2, false);
                break;
            case "straight":
                this.addNext(start, components, pending, rand, piece, "normal", 1, 3, false);
                break;
            case "entrance":
                this.addNext(start, components, pending, rand, piece, "normal", 5, 3, true);
                break;
            case "throne":
            case "end":
            default:
                break;
        }
    }

    addNext(start, components, pending, rand, piece, direction, xOffset, yOffset, useSecondary) {
        const box = piece.bbox;
        let originX;
        let originY = box.minY + yOffset;
        let originZ;
        let mode = piece.mode;
        let modeOut = piece.mode;

        if (direction === "normal") {
            switch (piece.mode) {
                case NORTH:
                    originX = box.minX + xOffset;
                    originZ = box.minZ - 1;
                    modeOut = NORTH;
                    break;
                case SOUTH:
                    originX = box.minX + xOffset;
                    originZ = box.maxZ + 1;
                    modeOut = SOUTH;
                    break;
                case WEST:
                    originX = box.minX - 1;
                    originZ = box.minZ + xOffset;
                    modeOut = WEST;
                    break;
                case EAST:
                    originX = box.maxX + 1;
                    originZ = box.minZ + xOffset;
                    modeOut = EAST;
                    break;
                default:
                    return null;
            }
        } else if (direction === "x") {
            switch (piece.mode) {
                case NORTH:
                case SOUTH:
                    originX = box.minX - 1;
                    originY = box.minY + xOffset;
                    originZ = box.minZ + yOffset;
                    modeOut = WEST;
                    break;
                case WEST:
                case EAST:
                    originX = box.minX + yOffset;
                    originY = box.minY + xOffset;
                    originZ = box.minZ - 1;
                    modeOut = NORTH;
                    break;
                default:
                    return null;
            }
        } else {
            switch (piece.mode) {
                case NORTH:
                case SOUTH:
                    originX = box.maxX + 1;
                    originY = box.minY + xOffset;
                    originZ = box.minZ + yOffset;
                    modeOut = EAST;
                    break;
                case WEST:
                case EAST:
                    originX = box.minX + yOffset;
                    originY = box.minY + xOffset;
                    originZ = box.maxZ + 1;
                    modeOut = SOUTH;
                    break;
                default:
                    return null;
            }
        }
        mode = modeOut;

        if (Math.abs(originX - start.bbox.minX) > NetherFortressGenerator.MAX_DISTANCE
            || Math.abs(originZ - start.bbox.minZ) > NetherFortressGenerator.MAX_DISTANCE) {
            const end = this.createPiece("end", components, originX, originY, originZ, mode, piece.type + 1);
            if (end) {
                components.push(end);
            }
            return end;
        }

        const weights = useSecondary ? start.secondaryWeights : start.primaryWeights;
        const newPiece = this.selectPiece(start, components, rand, weights, originX, originY, originZ, mode, piece.type + 1);
        if (newPiece) {
            components.push(newPiece);
            pending.push(newPiece);
        }
        return newPiece;
    }

    selectPiece(start, components, rand, weights, x, y, z, mode, depth) {
        let totalWeight = 0;
        let hasCapacity = false;
        for (const weight of weights) {
            if (weight.max === 0 || weight.count < weight.max) {
                hasCapacity = true;
            }
            totalWeight += weight.weight;
        }

        if (!hasCapacity || depth > 30) {
            return this.createPiece("end", components, x, y, z, mode, depth);
        }

        for (let attempt = 0; attempt < 5; attempt++) {
            let roll = rand.nextInt(totalWeight);
            for (const weight of weights) {
                roll -= weight.weight;
                if (roll < 0) {
                    const hasRoom = weight.max === 0 || weight.count < weight.max;
                    if (!hasRoom || (weight === start.lastWeight && !weight.repeat)) {
                        break;
                    }

                    const piece = this.createPiece(weight.kind, components, x, y, z, mode, depth);
                    if (piece) {
                        weight.count++;
                        start.lastWeight = weight;
                        return piece;
                    }
                    break;
                }
            }
        }

        return this.createPiece("end", components, x, y, z, mode, depth);
    }

    createPiece(kind, components, x, y, z, mode, depth) {
        const spec = PIECE_SPECS[kind];
        if (!spec) return null;

        const bbox = componentBoundingBox(x, y, z, spec[0], spec[1], spec[2], spec[3], spec[4], spec[5], mode);
        if (bbox.minY <= 10) return null;

        for (const other of components) {
            if (intersects(bbox, other.bbox)) {
                return null;
            }
        }

        return new FortressPiece(kind, mode, bbox, depth, kind === "end" ? (x * 31 + z * 17 + depth) | 0 : 0);
    }

    applyPiece(piece, ctx) {
        const B = this.BRICK_ID;
        const F = this.FENCE_ID;
        const L = this.LAVA_ID;
        const A = AIR_ID;

        piece.ctx = ctx;

        switch (piece.kind) {
            case "corridor":
                piece.fill(0, 0, 0, 4, 1, 4, B);
                piece.fill(0, 2, 0, 4, 5, 4, A);
                piece.fill(4, 2, 0, 4, 5, 4, B);
                piece.fill(4, 3, 1, 4, 4, 1, F);
                piece.fill(4, 3, 3, 4, 4, 3, F);
                piece.fill(0, 2, 0, 0, 5, 0, B);
                piece.fill(0, 2, 4, 3, 5, 4, B);
                piece.fill(1, 3, 4, 1, 4, 4, F);
                piece.fill(3, 3, 4, 3, 4, 4, F);
                piece.fill(0, 6, 0, 4, 6, 4, B);
                for (let x = 0; x <= 4; x++) {
                    for (let z = 0; z <= 4; z++) piece.support(x, -1, z);
                }
                break;

            case "corridor2":
                piece.fill(0, 0, 0, 4, 1, 4, B);
                piece.fill(0, 2, 0, 4, 5, 4, A);
                piece.fill(0, 2, 0, 0, 5, 4, B);
                piece.fill(0, 3, 1, 0, 4, 1, F);
                piece.fill(0, 3, 3, 0, 4, 3, F);
                piece.fill(4, 2, 0, 4, 5, 0, B);
                piece.fill(1, 2, 4, 4, 5, 4, B);
                piece.fill(1, 3, 4, 1, 4, 4, F);
                piece.fill(3, 3, 4, 3, 4, 4, F);
                piece.fill(0, 6, 0, 4, 6, 4, B);
                for (let x = 0; x <= 4; x++) {
                    for (let z = 0; z <= 4; z++) piece.support(x, -1, z);
                }
                break;

            case "corridor3":
                for (let j = 0; j <= 9; j++) {
                    const k = Math.max(1, 7 - j);
                    const l = Math.min(Math.max(k + 5, 14 - j), 13);
                    piece.fill(0, 0, j, 4, k, j, B);
                    piece.fill(1, k + 1, j, 3, l - 1, j, A);
                    if (j <= 6) {
                        piece.setLocal(1, k + 1, j, B);
                        piece.setLocal(2, k + 1, j, B);
                        piece.setLocal(3, k + 1, j, B);
                    }
                    piece.fill(0, l, j, 4, l, j, B);
                    piece.fill(0, k + 1, j, 0, l - 1, j, B);
                    piece.fill(4, k + 1, j, 4, l - 1, j, B);
                    if ((j & 1) === 0) {
                        piece.fill(0, k + 2, j, 0, k + 3, j, F);
                        piece.fill(4, k + 2, j, 4, k + 3, j, F);
                    }
                    for (let x = 0; x <= 4; x++) piece.support(x, -1, j);
                }
                break;

            case "corridor4":
                piece.fill(0, 0, 0, 8, 1, 8, B);
                piece.fill(0, 2, 0, 8, 5, 8, A);
                piece.fill(0, 6, 0, 8, 6, 5, B);
                piece.fill(0, 2, 0, 2, 5, 0, B);
                piece.fill(6, 2, 0, 8, 5, 0, B);
                piece.fill(1, 3, 0, 1, 4, 0, F);
                piece.fill(7, 3, 0, 7, 4, 0, F);
                piece.fill(0, 2, 4, 8, 2, 8, B);
                piece.fill(1, 1, 4, 2, 2, 4, A);
                piece.fill(6, 1, 4, 7, 2, 4, A);
                piece.fill(0, 3, 8, 8, 3, 8, F);
                piece.fill(0, 3, 6, 0, 3, 7, F);
                piece.fill(8, 3, 6, 8, 3, 7, F);
                piece.fill(0, 3, 4, 0, 5, 5, B);
                piece.fill(8, 3, 4, 8, 5, 5, B);
                piece.fill(1, 3, 5, 2, 5, 5, B);
                piece.fill(6, 3, 5, 7, 5, 5, B);
                piece.fill(1, 4, 5, 1, 5, 5, F);
                piece.fill(7, 4, 5, 7, 5, 5, F);
                for (let z = 0; z <= 5; z++) {
                    for (let x = 0; x <= 8; x++) piece.support(x, -1, z);
                }
                break;

            case "corridor5":
                piece.fill(0, 0, 0, 4, 1, 4, B);
                piece.fill(0, 2, 0, 4, 5, 4, A);
                piece.fill(0, 2, 0, 0, 5, 4, B);
                piece.fill(4, 2, 0, 4, 5, 4, B);
                piece.fill(0, 3, 1, 0, 4, 1, F);
                piece.fill(0, 3, 3, 0, 4, 3, F);
                piece.fill(4, 3, 1, 4, 4, 1, F);
                piece.fill(4, 3, 3, 4, 4, 3, F);
                piece.fill(0, 6, 0, 4, 6, 4, B);
                for (let x = 0; x <= 4; x++) {
                    for (let z = 0; z <= 4; z++) piece.support(x, -1, z);
                }
                break;

            case "crossing":
                piece.fill(0, 0, 0, 6, 1, 6, B);
                piece.fill(0, 2, 0, 6, 7, 6, A);
                piece.fill(0, 2, 0, 1, 6, 0, B);
                piece.fill(0, 2, 6, 1, 6, 6, B);
                piece.fill(5, 2, 0, 6, 6, 0, B);
                piece.fill(5, 2, 6, 6, 6, 6, B);
                piece.fill(0, 2, 0, 0, 6, 1, B);
                piece.fill(0, 2, 5, 0, 6, 6, B);
                piece.fill(6, 2, 0, 6, 6, 1, B);
                piece.fill(6, 2, 5, 6, 6, 6, B);
                piece.fill(2, 6, 0, 4, 6, 0, B);
                piece.fill(2, 5, 0, 4, 5, 0, F);
                piece.fill(2, 6, 6, 4, 6, 6, B);
                piece.fill(2, 5, 6, 4, 5, 6, F);
                piece.fill(0, 6, 2, 0, 6, 4, B);
                piece.fill(0, 5, 2, 0, 5, 4, F);
                piece.fill(6, 6, 2, 6, 6, 4, B);
                piece.fill(6, 5, 2, 6, 5, 4, F);
                for (let x = 0; x <= 6; x++) {
                    for (let z = 0; z <= 6; z++) piece.support(x, -1, z);
                }
                break;

            case "crossing2":
                piece.fill(0, 0, 0, 4, 1, 4, B);
                piece.fill(0, 2, 0, 4, 5, 4, A);
                piece.fill(0, 2, 0, 0, 5, 0, B);
                piece.fill(4, 2, 0, 4, 5, 0, B);
                piece.fill(0, 2, 4, 0, 5, 4, B);
                piece.fill(4, 2, 4, 4, 5, 4, B);
                piece.fill(0, 6, 0, 4, 6, 4, B);
                for (let x = 0; x <= 4; x++) {
                    for (let z = 0; z <= 4; z++) piece.support(x, -1, z);
                }
                break;

            case "crossing3":
                piece.fill(7, 3, 0, 11, 4, 18, B);
                piece.fill(0, 3, 7, 18, 4, 11, B);
                piece.fill(8, 5, 0, 10, 7, 18, A);
                piece.fill(0, 5, 8, 18, 7, 10, A);
                piece.fill(7, 5, 0, 7, 5, 7, B);
                piece.fill(7, 5, 11, 7, 5, 18, B);
                piece.fill(11, 5, 0, 11, 5, 7, B);
                piece.fill(11, 5, 11, 11, 5, 18, B);
                piece.fill(0, 5, 7, 7, 5, 7, B);
                piece.fill(11, 5, 7, 18, 5, 7, B);
                piece.fill(0, 5, 11, 7, 5, 11, B);
                piece.fill(11, 5, 11, 18, 5, 11, B);
                piece.fill(7, 2, 0, 11, 2, 5, B);
                piece.fill(7, 2, 13, 11, 2, 18, B);
                piece.fill(7, 0, 0, 11, 1, 3, B);
                piece.fill(7, 0, 15, 11, 1, 18, B);
                for (let x = 7; x <= 11; x++) {
                    for (let z = 0; z <= 2; z++) {
                        piece.support(x, 2, z);
                        piece.support(x, 2, 18 - z);
                    }
                }
                piece.fill(0, 2, 7, 5, 2, 11, B);
                piece.fill(13, 2, 7, 18, 2, 11, B);
                piece.fill(0, 0, 7, 3, 1, 11, B);
                piece.fill(15, 0, 7, 18, 1, 11, B);
                for (let x = 0; x <= 2; x++) {
                    for (let z = 7; z <= 11; z++) {
                        piece.support(x, 2, z);
                        piece.support(18 - x, 2, z);
                    }
                }
                break;

            case "stairs":
                piece.fill(0, 0, 0, 6, 1, 6, B);
                piece.fill(0, 2, 0, 6, 10, 6, A);
                piece.fill(0, 2, 0, 1, 8, 0, B);
                piece.fill(5, 2, 0, 6, 8, 0, B);
                piece.fill(0, 2, 1, 0, 8, 6, B);
                piece.fill(6, 2, 1, 6, 8, 6, B);
                piece.fill(1, 2, 6, 5, 8, 6, B);
                piece.fill(0, 3, 2, 0, 5, 4, F);
                piece.fill(6, 3, 2, 6, 5, 2, F);
                piece.fill(6, 3, 4, 6, 5, 4, F);
                piece.setLocal(5, 2, 5, B);
                piece.fill(4, 2, 5, 4, 3, 5, B);
                piece.fill(3, 2, 5, 3, 4, 5, B);
                piece.fill(2, 2, 5, 2, 5, 5, B);
                piece.fill(1, 2, 5, 1, 6, 5, B);
                piece.fill(1, 7, 1, 5, 7, 4, B);
                piece.fill(6, 8, 2, 6, 8, 4, A);
                piece.fill(2, 6, 0, 4, 8, 0, B);
                piece.fill(2, 5, 0, 4, 5, 0, F);
                for (let x = 0; x <= 6; x++) {
                    for (let z = 0; z <= 6; z++) piece.support(x, -1, z);
                }
                break;

            case "straight":
                piece.fill(0, 3, 0, 4, 4, 18, B);
                piece.fill(1, 5, 0, 3, 7, 18, A);
                piece.fill(0, 5, 0, 0, 5, 18, B);
                piece.fill(4, 5, 0, 4, 5, 18, B);
                piece.fill(0, 2, 0, 4, 2, 5, B);
                piece.fill(0, 2, 13, 4, 2, 18, B);
                piece.fill(0, 0, 0, 4, 1, 3, B);
                piece.fill(0, 0, 15, 4, 1, 18, B);
                for (let x = 0; x <= 4; x++) {
                    for (let z = 0; z <= 18; z++) piece.support(x, 2, z);
                }
                piece.fill(0, 1, 1, 0, 4, 1, F);
                piece.fill(0, 3, 4, 0, 4, 4, F);
                piece.fill(0, 3, 14, 0, 4, 14, F);
                piece.fill(0, 1, 17, 0, 4, 17, F);
                piece.fill(4, 1, 1, 4, 4, 1, F);
                piece.fill(4, 3, 4, 4, 4, 4, F);
                piece.fill(4, 3, 14, 4, 4, 14, F);
                piece.fill(4, 1, 17, 4, 4, 17, F);
                break;

            case "throne":
                piece.fill(0, 2, 0, 6, 7, 7, A);
                piece.fill(1, 0, 0, 5, 1, 7, B);
                piece.fill(1, 2, 1, 5, 2, 7, B);
                piece.fill(1, 3, 2, 5, 3, 7, B);
                piece.fill(1, 4, 3, 5, 4, 7, B);
                piece.fill(1, 2, 0, 1, 4, 2, B);
                piece.fill(5, 2, 0, 5, 4, 2, B);
                piece.fill(1, 5, 2, 1, 5, 3, B);
                piece.fill(5, 5, 2, 5, 5, 3, B);
                piece.fill(0, 5, 3, 0, 5, 8, B);
                piece.fill(6, 5, 3, 6, 5, 8, B);
                piece.fill(1, 5, 8, 5, 5, 8, B);
                piece.setLocal(1, 6, 3, F);
                piece.setLocal(5, 6, 3, F);
                piece.fill(0, 6, 3, 0, 6, 8, F);
                piece.fill(6, 6, 3, 6, 6, 8, F);
                piece.fill(1, 6, 8, 5, 7, 8, F);
                piece.fill(2, 8, 8, 4, 8, 8, F);
                for (let x = 0; x <= 6; x++) {
                    for (let z = 0; z <= 6; z++) piece.support(x, -1, z);
                }
                break;

            case "entrance":
                piece.fill(0, 3, 0, 12, 4, 12, B);
                piece.fill(0, 5, 0, 12, 13, 12, A);
                piece.fill(0, 5, 0, 1, 12, 12, B);
                piece.fill(11, 5, 0, 12, 12, 12, B);
                piece.fill(2, 5, 11, 4, 12, 12, B);
                piece.fill(8, 5, 11, 10, 12, 12, B);
                piece.fill(5, 9, 11, 7, 12, 12, B);
                piece.fill(2, 5, 0, 4, 12, 1, B);
                piece.fill(8, 5, 0, 10, 12, 1, B);
                piece.fill(5, 9, 0, 7, 12, 1, B);
                piece.fill(2, 11, 2, 10, 12, 10, B);
                piece.fill(5, 8, 0, 7, 8, 0, F);
                for (let i = 1; i <= 11; i += 2) {
                    piece.fill(i, 10, 0, i, 11, 0, F);
                    piece.fill(i, 10, 12, i, 11, 12, F);
                    piece.fill(0, 10, i, 0, 11, i, F);
                    piece.fill(12, 10, i, 12, 11, i, F);
                    piece.setLocal(i, 13, 0, B);
                    piece.setLocal(i, 13, 12, B);
                    piece.setLocal(0, 13, i, B);
                    piece.setLocal(12, 13, i, B);
                    piece.setLocal(i + 1, 13, 0, F);
                    piece.setLocal(i + 1, 13, 12, F);
                    piece.setLocal(0, 13, i + 1, F);
                    piece.setLocal(12, 13, i + 1, F);
                }
                piece.setLocal(0, 13, 0, F);
                piece.setLocal(0, 13, 12, F);
                piece.setLocal(12, 13, 0, F);
                piece.setLocal(12, 13, 12, F);
                for (let k = 3; k <= 9; k += 2) {
                    piece.fill(1, 7, k, 1, 8, k, F);
                    piece.fill(11, 7, k, 11, 8, k, F);
                }
                piece.fill(4, 2, 0, 8, 2, 12, B);
                piece.fill(0, 2, 4, 12, 2, 8, B);
                piece.fill(4, 0, 0, 8, 1, 3, B);
                piece.fill(4, 0, 9, 8, 1, 12, B);
                piece.fill(0, 0, 4, 3, 1, 8, B);
                piece.fill(9, 0, 4, 12, 1, 8, B);
                for (let x = 0; x <= 12; x++) {
                    for (let z = 0; z <= 12; z++) piece.support(x, 2, z);
                }
                piece.fill(5, 5, 5, 7, 5, 7, B);
                piece.fill(6, 1, 6, 6, 4, 6, A);
                piece.setLocal(6, 0, 6, B);
                piece.setLocal(6, 5, 6, L);
                break;

            case "end": {
                const random = createRandom(`end:${piece.fillSeed}`, 0, 0);
                for (let x = 0; x <= 4; x++) {
                    for (let y = 3; y <= 4; y++) {
                        const k = random.nextInt(8);
                        piece.fill(x, y, 0, x, y, k, B);
                    }
                }
                let l = random.nextInt(8);
                piece.fill(0, 5, 0, 0, 5, l, B);
                l = random.nextInt(8);
                piece.fill(4, 5, 0, 4, 5, l, B);
                for (l = 0; l <= 4; l++) {
                    const i1 = random.nextInt(5);
                    piece.fill(l, 2, 0, l, 2, i1, B);
                }
                for (l = 0; l <= 4; l++) {
                    for (let j1 = 0; j1 <= 1; j1++) {
                        const k1 = random.nextInt(3);
                        piece.fill(l, j1, 0, l, j1, k1, B);
                    }
                }
                break;
            }

            default:
                break;
        }

        piece.ctx = null;
    }
}
