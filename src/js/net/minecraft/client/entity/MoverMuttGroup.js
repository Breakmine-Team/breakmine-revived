import Block from '../world/block/Block.js';
import { BlockRegistry } from '../world/block/BlockRegistry.js';
import MathHelper from '../../util/MathHelper.js';

const worldGroups = new WeakMap();

const JOIN_RADIUS = 12;

const LEAVE_RADIUS = 96;
const DEPOSIT_RADIUS = 5;

const GATHER_RADIUS = 64;

function blockIds(...keys) {
    const result = [];
    for (const key of keys) {
        const block = BlockRegistry[key];
        if (block && typeof block.getId === 'function') {
            result.push(block.getId());
        }
    }
    return result;
}

let smileyTemplate = null;
let houseTemplate = null;

function getSmileyTemplate() {
    if (smileyTemplate !== null) {
        return smileyTemplate;
    }

    const yellow = blockIds('YELLOW_WOOL', 'YELLOW_CONCRETE', 'YELLOW_TERRACOTTA');
    const black = blockIds('BLACK_WOOL', 'BLACK_CONCRETE', 'BLACK_TERRACOTTA');
    const rows = [
        "..YYYYY..",
        ".YBBBBBY.",
        "YBYYYYYBY",
        "YYYYYYYYY",
        "YYYYYYYYY",
        "YYBYYYBYY",
        ".YYYYYYY.",
        "..YYYYY.."
    ];

    const cells = [];
    for (let dy = 0; dy < rows.length; dy++) {
        const row = rows[dy];
        for (let i = 0; i < row.length; i++) {
            const ch = row[i];
            if (ch === '.') {
                continue;
            }
            cells.push({
                dx: i - 4,
                dy,
                dz: 0,
                role: ch,
                accepted: ch === 'B' ? black : yellow
            });
        }
    }

    smileyTemplate = { name: 'smiley', cells, width: 9, depth: 1, height: 8 };
    return smileyTemplate;
}

function getHouseTemplate() {
    if (houseTemplate !== null) {
        return houseTemplate;
    }

    const wall = blockIds(
        'WOOD', 'SPRUCE_PLANKS', 'BIRCH_PLANKS', 'JUNGLE_PLANKS',
        'ACACIA_PLANKS', 'DARK_OAK_PLANKS', 'COBBLE_STONE'
    );
    const log = blockIds(
        'LOG', 'SPRUCE_LOG', 'BIRCH_LOG', 'JUNGLE_LOG',
        'ACACIA_LOG', 'DARK_OAK_LOG', 'LOG_BARK'
    );
    const roof = blockIds(
        'WOOD', 'SPRUCE_PLANKS', 'BIRCH_PLANKS', 'JUNGLE_PLANKS',
        'COBBLE_STONE', 'STONEBRICK'
    );

    const cells = [];
    const add = (dx, dy, dz, role, accepted) => cells.push({ dx, dy, dz, role, accepted });

    for (let dy = 0; dy <= 1; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
            for (let dz = -2; dz <= 2; dz++) {
                const onX = Math.abs(dx) === 2;
                const onZ = Math.abs(dz) === 2;
                if (!onX && !onZ) continue;
                if (dx === 0 && dz === 2) continue;
                if (dy === 1 && dz === 0 && Math.abs(dx) === 2) continue;
                const corner = onX && onZ;
                add(dx, dy, dz, corner ? 'log' : 'wall', corner ? log : wall);
            }
        }
    }

    for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
            add(dx, 2, dz, 'roof', roof);
        }
    }

    houseTemplate = { name: 'house', cells, width: 5, depth: 5, height: 3 };
    return houseTemplate;
}

function rotateOffset(dx, dz, rot) {
    switch (rot & 3) {
        case 1:
            return [-dz, dx];
        case 2:
            return [-dx, -dz];
        case 3:
            return [dz, -dx];
        default:
            return [dx, dz];
    }
}

function blockKey(x, y, z) {
    return x + "," + y + "," + z;
}

function isMoverMuttEntity(entity) {
    return entity !== null
        && entity !== undefined
        && entity.constructor
        && entity.constructor.NETWORK_TYPE === 'MoverMuttMutt';
}

export default class MoverMuttGroup {
    static tryJoin(mutt) {
        const world = mutt.world;
        if (!world || !Array.isArray(world.entities)) {
            return null;
        }

        if (mutt.group && !mutt.group.dissolved && mutt.group.members.has(mutt)) {
            mutt.group.prune();
            if (!mutt.group.dissolved) {
                return mutt.group;
            }
            mutt.group = null;
        }

        const mates = [];
        for (const entity of world.entities) {
            if (entity === mutt || entity.remote || entity.isDead || !isMoverMuttEntity(entity)) {
                continue;
            }
            const dx = entity.x - mutt.x;
            const dy = entity.y - mutt.y;
            const dz = entity.z - mutt.z;
            if (dx * dx + dy * dy + dz * dz <= JOIN_RADIUS * JOIN_RADIUS) {
                mates.push(entity);
            }
        }

        for (const mate of mates) {
            const group = mate.group;
            if (group && !group.dissolved && group.members.size > 0) {
                group.prune();
                if (!group.dissolved) {
                    group.add(mutt);
                    return group;
                }
            }
        }

        if (mates.length === 0) {
            return null;
        }

        const all = [mutt, ...mates];
        all.sort((a, b) => String(a.syncId).localeCompare(String(b.syncId)));
        if (all[0] !== mutt) {
            return null;
        }

        let groups = worldGroups.get(world);
        if (!groups) {
            groups = [];
            worldGroups.set(world, groups);
        }

        const group = new MoverMuttGroup(world);
        groups.push(group);
        group.add(mutt);
        return group;
    }

    constructor(world) {
        this.world = world;
        this.members = new Set();
        this.leader = null;
        this.dissolved = false;
        this.lonelyTicks = 0;

        this.site = null;
        this.cells = [];
        this.cellKeys = new Set();
        this.claims = new Map();
        this.scaffoldCells = new Set();
        this.stockpile = [];
        this.stockpileKeys = new Set();

        this.state = 'idle';
        this.buildCount = 0;
        this.doneTimer = 0;
        this.siteTimer = 0;
        this.buildTicks = 0;
        this.groupTicks = 0;
    }

    add(mutt) {
        if (this.members.has(mutt)) {
            return;
        }
        this.members.add(mutt);
        mutt.group = this;
        mutt.groupTask = null;
        mutt.groupRole = null;
        mutt.groupCooldown = 0;
        mutt.wanderMode = false;
        mutt.clearGoal();
        mutt.stopMoving();
        this.lonelyTicks = 0;
    }

    sortedMembers() {
        return Array.from(this.members).sort((a, b) => String(a.syncId).localeCompare(String(b.syncId)));
    }

    prune() {
        if (this.dissolved) {
            return;
        }

        for (const mutt of Array.from(this.members)) {
            if (!mutt || mutt.isDead || mutt.remote || mutt.world !== this.world) {
                this.removeMember(mutt);
            }
        }

        const members = this.sortedMembers();
        if (members.length === 0) {
            this.dissolve();
            return;
        }

        this.leader = members[0];

        if (this.site !== null) {
            for (const mutt of Array.from(this.members)) {
                const dx = mutt.x - (this.site.x + 0.5);
                const dz = mutt.z - (this.site.z + 0.5);
                if (dx * dx + dz * dz > LEAVE_RADIUS * LEAVE_RADIUS) {
                    this.removeMember(mutt);
                }
            }
        } else {
            for (const mutt of Array.from(this.members)) {
                const dx = mutt.x - this.leader.x;
                const dy = mutt.y - this.leader.y;
                const dz = mutt.z - this.leader.z;
                if (dx * dx + dy * dy + dz * dz > (JOIN_RADIUS * 2) * (JOIN_RADIUS * 2)) {
                    this.removeMember(mutt);
                }
            }
        }

        if (this.members.size < 2) {
            this.lonelyTicks++;
            if (this.lonelyTicks > 100) {
                this.dissolve();
            }
        } else {
            this.lonelyTicks = 0;
        }
    }

    removeMember(mutt) {
        if (!mutt) {
            return;
        }
        if (mutt.groupTask) {
            if (mutt.carriedBlockId !== 0) {
                this.refundCarried(mutt);
            }
            this.releaseStockClaim(mutt);
            this.releaseCell(mutt, mutt.groupTask.cell);
        }
        this.members.delete(mutt);
        mutt.group = null;
        mutt.groupTask = null;
        mutt.groupRole = null;
        mutt.clearGoal();
        mutt.wanderMode = false;
    }

    dissolve() {
        if (this.dissolved) {
            return;
        }
        this.cleanupScaffolds();
        for (const mutt of Array.from(this.members)) {
            if (mutt.groupTask) {
                this.refundCarried(mutt);
                this.releaseStockClaim(mutt);
                this.releaseCell(mutt, mutt.groupTask.cell);
            }
            this.members.delete(mutt);
            mutt.group = null;
            mutt.groupTask = null;
            mutt.groupRole = null;
            mutt.clearGoal();
            mutt.wanderMode = false;
        }
        this.stockpile = [];
        this.stockpileKeys.clear();
        this.dissolved = true;

        const groups = worldGroups.get(this.world);
        if (groups) {
            const index = groups.indexOf(this);
            if (index !== -1) {
                groups.splice(index, 1);
            }
        }
    }

    roleFor(mutt) {
        if (this.members.size < 2) {
            return 'idle';
        }
        const members = this.sortedMembers();
        const index = members.indexOf(mutt);
        if (index === -1) {
            return 'idle';
        }
        const gatherCount = Math.max(1, Math.floor(members.length / 3));
        return index < gatherCount ? 'gatherer' : 'builder';
    }

    tickMember(mutt) {
        if (this.dissolved) {
            return;
        }

        this.prune();
        if (this.dissolved) {
            return;
        }

        if (mutt === this.leader) {
            this.updateLeader();
        }

        if (this.state === 'done') {
            if (mutt.groupRole !== 'done') {
                mutt.clearGoal();
                mutt.groupRole = 'done';
            }
            if (typeof mutt.wanderFreely === 'function') {
                mutt.wanderFreely();
            } else {
                mutt.stopMoving();
            }
            return;
        }
        if (mutt === this.leader && this.state === 'building') {
            this.buildTicks++;
        }

        if (!this.site || this.cells.length === 0) {
            mutt.stopMoving();
            return;
        }

        const role = this.roleFor(mutt);
        if (mutt.groupRole && mutt.groupRole !== role) {
            this.releaseTask(mutt, mutt.groupRole === 'builder');
        }
        mutt.groupRole = role;

        if (role === 'gatherer') {
            if (mutt.groupTask) {
                this.releaseTask(mutt, true);
            }
            this.runGatherer(mutt);
        } else if (role === 'builder') {
            this.runBuilder(mutt);
        } else {
            mutt.stopMoving();
        }
    }

    updateLeader() {
        this.groupTicks++;
        if (this.state === 'done') {
            if (this.scaffoldCells.size > 0) {
                this.cleanupScaffolds(false);
            }
            this.buildTicks++;
            this.doneTimer--;
            if (this.doneTimer <= 0) {
                this.resetForNextBuild();
            }
            return;
        }

        if (this.site !== null && this.cells.length > 0 && this.builtCount >= this.cells.length) {
            this.finishBuild();
            return;
        }

        if (this.site === null) {
            if (this.siteTimer > 0) {
                this.siteTimer--;
                return;
            }
            if (!this.planSite()) {
                this.siteTimer = 80;
            }
        }
    }

    finishBuild() {
        this.cleanupScaffolds();
        for (const mutt of Array.from(this.members)) {
            if (mutt.groupTask) {
                this.releaseTask(mutt, true);
            } else if (mutt.carriedBlockId !== 0) {
                this.refundCarried(mutt);
            }
            mutt.stopMoving();
            mutt.clearGoal();
        }
        this.claims.clear();
        this.state = 'done';
        this.doneTimer = 20 * 30;
        if (this.site && this.site.template === 'smiley') {
            this.leader?.playMuttSound('smiley.wav', 1.5, 1.0);
        } else {
            this.leader?.playMuttSound('ooo.wav', 1.2, 1.0);
        }
    }

    resetForNextBuild() {
        this.site = null;
        this.cells = [];
        this.cellKeys = new Set();
        this.claims.clear();
        this.stockpile = [];
        this.stockpileKeys.clear();
        this.builtCount = 0;
        this.state = 'idle';
        this.siteTimer = 0;
        this.buildTicks = 0;
    }

    planSite() {
        const world = this.world;
        const leader = this.leader || this.sortedMembers()[0];
        if (!leader) {
            return false;
        }

        const template = this.buildCount % 2 === 0 ? getSmileyTemplate() : getHouseTemplate();
        const baseX = MathHelper.floor(leader.x);
        const baseY = MathHelper.floor(leader.y + 0.05);
        const baseZ = MathHelper.floor(leader.z);
        const player = world.minecraft ? world.minecraft.player : null;
        const otherGroups = (worldGroups.get(world) || [])
            .filter(group => group !== this && !group.dissolved && group.site !== null);

        for (let attempt = 0; attempt < 80; attempt++) {
            let cx;
            let cz;
            if (attempt < 5) {
                const offsets = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]];
                cx = baseX + offsets[attempt][0];
                cz = baseZ + offsets[attempt][1];
            } else {
                const angle = Math.random() * Math.PI * 2;
                const radius = 4 + Math.random() * 10;
                cx = baseX + Math.round(Math.cos(angle) * radius);
                cz = baseZ + Math.round(Math.sin(angle) * radius);
            }

            let conflict = false;
            for (const group of otherGroups) {
                if (Math.abs(group.site.x - cx) <= 9 && Math.abs(group.site.z - cz) <= 9) {
                    conflict = true;
                    break;
                }
            }
            if (conflict) {
                continue;
            }

            const rot = this.chooseRotation(player, cx, cz);
            const rotated = template.cells.map(cell => {
                const [rdx, rdz] = rotateOffset(cell.dx, cell.dz, rot);
                return { ...cell, rdx, rdz };
            });

            const ys = [baseY, baseY + 1, baseY - 1, baseY + 2, baseY - 2];
            for (const sy of ys) {
                if (sy < 1 || sy > 240) {
                    continue;
                }
                if (!this.isValidSite(world, cx, sy, cz, rotated, player)) {
                    continue;
                }

                this.startSite(cx, sy, cz, rot, template.name, rotated);
                return true;
            }
        }

        return false;
    }

    chooseRotation(player, cx, cz) {
        if (!player) {
            return 0;
        }
        const dx = player.x - (cx + 0.5);
        const dz = player.z - (cz + 0.5);
        if (Math.abs(dx) > Math.abs(dz)) {
            return dx > 0 ? 3 : 1;
        }
        return dz > 0 ? 0 : 2;
    }

    isValidSite(world, cx, sy, cz, rotated, player) {
        const footprint = new Set();

        for (const cell of rotated) {
            const wx = cx + cell.rdx;
            const wy = sy + cell.dy;
            const wz = cz + cell.rdz;

            if (wy < 1 || wy > 250) {
                return false;
            }

            if (!this.isAirOrReplaceable(world, wx, wy, wz)) {
                return false;
            }

            if (player) {
                const px = MathHelper.floor(player.x);
                const pz = MathHelper.floor(player.z);
                const py = MathHelper.floor(player.y);
                if (px === wx && pz === wz && (py === wy || py + 1 === wy)) {
                    return false;
                }
            }

            footprint.add(cell.rdx + "," + cell.rdz);
        }

        for (const column of footprint) {
            const parts = column.split(",");
            const gx = cx + parseInt(parts[0], 10);
            const gz = cz + parseInt(parts[1], 10);
            if (!this.isSolidGround(world, gx, sy - 1, gz)) {
                return false;
            }
        }

        return true;
    }

    startSite(cx, sy, cz, rot, templateName, rotated) {
        this.site = { x: cx, y: sy, z: cz, rot, template: templateName };
        this.cells = rotated.map(cell => ({
            x: cx + cell.rdx,
            y: sy + cell.dy,
            z: cz + cell.rdz,
            role: cell.role,
            accepted: cell.accepted,
            built: false
        }));
        this.cells.sort((a, b) => {
            if (a.y !== b.y) {
                return a.y - b.y;
            }
            const da = Math.abs(a.x - cx) + Math.abs(a.z - cz);
            const db = Math.abs(b.x - cx) + Math.abs(b.z - cz);
            return da - db;
        });
        this.cellKeys = new Set(this.cells.map(cell => blockKey(cell.x, cell.y, cell.z)));
        this.claims.clear();
        this.stockpile = [];
        this.stockpileKeys.clear();
        this.builtCount = 0;
        this.buildCount++;
        this.state = 'building';
        this.buildTicks = 0;

        if (templateName === 'smiley') {
            this.leader?.playMuttSound('smiley.wav', 1.5, 1.0);
        } else {
            this.leader?.playMuttSound('ooo.wav', 1.2, 1.0);
        }
    }

    isSolidGround(world, x, y, z) {
        const id = world.getBlockAt(x, y, z);
        if (!id) {
            return false;
        }
        const block = Block.getById(id);
        if (!block) {
            return false;
        }
        if (typeof block.isLiquid === 'function' && block.isLiquid()) {
            return false;
        }
        if (typeof block.isLava === 'function' && block.isLava()) {
            return false;
        }
        return typeof block.isSolid === 'function' ? block.isSolid() : true;
    }

    isAirOrReplaceable(world, x, y, z) {
        const id = world.getBlockAt(x, y, z);
        if (id === 0 || id === undefined || id === null) {
            return true;
        }
        const block = Block.getById(id);
        if (!block) {
            return true;
        }
        if (block.isScaffolding === true) {
            return false;
        }
        if (typeof block.isLiquid === 'function' && block.isLiquid()) {
            return false;
        }
        if (typeof block.isLava === 'function' && block.isLava()) {
            return false;
        }
        return typeof block.isReplaceable === 'function' && block.isReplaceable(world, x, y, z);
    }

    isProtectedBlock(x, y, z) {
        const k = blockKey(x, y, z);
        return this.cellKeys.has(k) || this.scaffoldCells.has(k) || this.stockpileKeys.has(k);
    }

    isPositionFreeOfEntities(x, y, z, ignore = null) {
        const world = this.world;
        const minX = x + 0.05;
        const maxX = x + 0.95;
        const minY = y + 0.05;
        const maxY = y + 0.95;
        const minZ = z + 0.05;
        const maxZ = z + 0.95;
        const overlaps = (entity) => {
            if (!entity || entity === ignore || entity.isDead || !entity.boundingBox) {
                return false;
            }
            const box = entity.boundingBox;
            return box.maxX > minX && box.minX < maxX
                && box.maxY > minY && box.minY < maxY
                && box.maxZ > minZ && box.minZ < maxZ;
        };
        if (Array.isArray(world.entities)) {
            for (const entity of world.entities) {
                if (overlaps(entity)) {
                    return false;
                }
            }
        }
        const player = world.minecraft ? world.minecraft.player : null;
        if (overlaps(player)) {
            return false;
        }
        return true;
    }

    isCellBlockedByEntities(x, y, z) {
        const world = this.world;
        const overlaps = (entity) => {
            if (!entity || entity.isDead || !entity.boundingBox) {
                return false;
            }
            const box = entity.boundingBox;
            return box.maxX > x + 0.01 && box.minX < x + 0.99
                && box.maxY > y + 0.01 && box.minY < y + 0.99
                && box.maxZ > z + 0.01 && box.minZ < z + 0.99;
        };
        if (Array.isArray(world.entities)) {
            for (const entity of world.entities) {
                if (overlaps(entity)) {
                    return true;
                }
            }
        }
        const player = world.minecraft ? world.minecraft.player : null;
        return overlaps(player);
    }

    clearStockpileTracking() {
        this.stockpile = [];
        this.stockpileKeys.clear();
    }

    isStockEntryValid(entry) {
        if (!entry) {
            return false;
        }
        return this.stockpileKeys.has(blockKey(entry.x, entry.y, entry.z))
            && this.world.getBlockAt(entry.x, entry.y, entry.z) === entry.blockId;
    }

    removeStockEntry(entry) {
        const index = this.stockpile.indexOf(entry);
        if (index !== -1) {
            this.stockpile.splice(index, 1);
        }
        this.stockpileKeys.delete(blockKey(entry.x, entry.y, entry.z));
    }

    findStockpileSpot(mutt) {
        const site = this.site;
        const world = this.world;
        if (!site) {
            return null;
        }
        let best = null;
        let bestDist = Infinity;
        for (let dx = -9; dx <= 9; dx++) {
            for (let dz = -9; dz <= 9; dz++) {
                const r2 = dx * dx + dz * dz;
                if (r2 < 9 || r2 > 81) {
                    continue;
                }
                for (let dy = 2; dy >= -2; dy--) {
                    const x = site.x + dx;
                    const y = site.y + dy;
                    const z = site.z + dz;
                    const k = blockKey(x, y, z);
                    if (this.cellKeys.has(k) || this.scaffoldCells.has(k) || this.stockpileKeys.has(k)) {
                        continue;
                    }
                    if (!this.isAirOrReplaceable(world, x, y, z)) {
                        continue;
                    }
                    if (!this.isSolidGround(world, x, y - 1, z)) {
                        continue;
                    }
                    if (!this.isPositionFreeOfEntities(x, y, z, mutt)) {
                        continue;
                    }
                    const ddx = x + 0.5 - mutt.x;
                    const ddz = z + 0.5 - mutt.z;
                    const ddy = y - mutt.y;
                    const dist = ddx * ddx + ddz * ddz + ddy * ddy * 0.5;
                    if (dist < bestDist) {
                        bestDist = dist;
                        best = { x, y, z };
                    }
                }
            }
        }
        return best;
    }

    placeStockpileBlock(mutt, blockId, blockData) {
        if (!blockId || !this.site) {
            return false;
        }
        const spot = this.findStockpileSpot(mutt);
        if (!spot) {
            return false;
        }
        this.world.setBlockAt(spot.x, spot.y, spot.z, blockId, blockData);
        mutt.sendBlockEdit(spot.x, spot.y, spot.z, blockId, blockData);
        this.stockpile.push({
            blockId,
            blockData,
            x: spot.x,
            y: spot.y,
            z: spot.z,
            claimedBy: null,
            failedUntil: 0
        });
        this.stockpileKeys.add(blockKey(spot.x, spot.y, spot.z));
        return true;
    }

    dropCarriedBlock(mutt) {
        const blockId = mutt.carriedBlockId;
        if (!blockId) {
            return true;
        }
        const world = this.world;
        const baseX = MathHelper.floor(mutt.x);
        const baseY = MathHelper.floor(mutt.y + 0.05);
        const baseZ = MathHelper.floor(mutt.z);
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
        for (const [dx, dz] of dirs) {
            const x = baseX + dx;
            const z = baseZ + dz;
            for (let y = baseY; y >= baseY - 1; y--) {
                const k = blockKey(x, y, z);
                if (this.cellKeys.has(k) || this.scaffoldCells.has(k) || this.stockpileKeys.has(k)) {
                    continue;
                }
                if (!this.isAirOrReplaceable(world, x, y, z) || !this.isSolidGround(world, x, y - 1, z)) {
                    continue;
                }
                if (!this.isPositionFreeOfEntities(x, y, z, mutt)) {
                    continue;
                }
                world.setBlockAt(x, y, z, blockId, mutt.carriedBlockData);
                mutt.sendBlockEdit(x, y, z, blockId, mutt.carriedBlockData);
                mutt.carriedBlockId = 0;
                mutt.carriedBlockData = 0;
                mutt.carryTicks = 0;
                return true;
            }
        }
        return false;
    }

    refundCarried(mutt) {
        if (mutt.carriedBlockId === 0) {
            return true;
        }
        if (this.site && this.isNearSite(mutt, 12)
            && this.placeStockpileBlock(mutt, mutt.carriedBlockId, mutt.carriedBlockData)) {
            mutt.carriedBlockId = 0;
            mutt.carriedBlockData = 0;
            mutt.carryTicks = 0;
            return true;
        }
        return this.dropCarriedBlock(mutt);
    }

    releaseStockClaim(mutt) {
        for (const entry of this.stockpile) {
            if (entry.claimedBy === mutt) {
                entry.claimedBy = null;
            }
        }
    }

    claimStockForCell(mutt, cell) {
        let fallback = null;
        for (const entry of this.stockpile) {
            if (!this.isStockEntryValid(entry)) {
                continue;
            }
            if (entry.failedUntil > this.groupTicks) {
                continue;
            }
            const claimer = entry.claimedBy;
            if (claimer && claimer !== mutt && claimer.group === this && !claimer.isDead) {
                continue;
            }
            if (cell.accepted.includes(entry.blockId)) {
                entry.claimedBy = mutt;
                return entry;
            }
            if (!fallback) {
                fallback = entry;
            }
        }
        if (this.site && this.site.template === 'smiley' && this.buildTicks < 20 * 30) {
            return null;
        }
        if (fallback) {
            fallback.claimedBy = mutt;
            return fallback;
        }
        return null;
    }

    isNearBlock(mutt, bx, by, bz, radius = 3.0) {
        const dx = bx + 0.5 - mutt.x;
        const dz = bz + 0.5 - mutt.z;
        const dy = by + 0.5 - (mutt.y + mutt.height * 0.5);
        return dx * dx + dy * dy + dz * dz <= radius * radius;
    }

    findStandNearBlock(mutt, bx, by, bz) {
        let best = null;
        let bestDist = Infinity;
        const consider = (x, y, z) => {
            const k = blockKey(x, y, z);
            if (this.cellKeys.has(k) || this.scaffoldCells.has(k) || this.stockpileKeys.has(k)) {
                return;
            }
            if (!mutt.canStandAt(x, y, z)) {
                return;
            }
            const dx = x + 0.5 - mutt.x;
            const dz = z + 0.5 - mutt.z;
            const dy = y - mutt.y;
            const dist = dx * dx + dz * dz + dy * dy * 4;
            if (dist < bestDist) {
                bestDist = dist;
                best = { x, y, z };
            }
        };
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                if (dx === 0 && dz === 0) {
                    continue;
                }
                consider(bx + dx, by, bz + dz);
                consider(bx + dx, by + 1, bz + dz);
            }
        }
        return best;
    }

    takeStockEntry(mutt, entry) {
        if (!this.isStockEntryValid(entry)) {
            this.removeStockEntry(entry);
            return false;
        }
        this.world.setBlockAt(entry.x, entry.y, entry.z, 0, 0);
        mutt.sendBlockEdit(entry.x, entry.y, entry.z, 0, 0);
        mutt.carriedBlockId = entry.blockId;
        mutt.carriedBlockData = entry.blockData;
        mutt.carryTicks = 0;
        mutt.pickupX = mutt.x;
        mutt.pickupY = mutt.y;
        mutt.pickupZ = mutt.z;
        this.removeStockEntry(entry);
        mutt.clearGoal();
        return true;
    }

    getWantedBlockIds() {
        const wanted = new Set();
        for (const cell of this.cells) {
            if (cell.built) {
                continue;
            }
            for (const id of cell.accepted) {
                wanted.add(id);
            }
        }
        return wanted;
    }

    isNearSite(mutt, radius) {
        if (!this.site) {
            return false;
        }
        const dx = mutt.x - (this.site.x + 0.5);
        const dz = mutt.z - (this.site.z + 0.5);
        const dy = mutt.y - this.site.y;
        return dx * dx + dz * dz <= radius * radius && Math.abs(dy) <= 4;
    }

    findStandNearSite() {
        const world = this.world;
        const site = this.site;
        if (!site) {
            return null;
        }

        let best = null;
        let bestDist = Infinity;
        for (let dx = -5; dx <= 5; dx++) {
            for (let dz = -5; dz <= 5; dz++) {
                for (let dy = 2; dy >= -3; dy--) {
                    const x = site.x + dx;
                    const y = site.y + dy;
                    const z = site.z + dz;
                    if (this.cellKeys.has(blockKey(x, y, z)) || this.scaffoldCells.has(blockKey(x, y, z))) {
                        continue;
                    }
                    if (!this.worldCanStandAtAnyMutt(x, y, z)) {
                        continue;
                    }
                    const dist = dx * dx + dz * dz + dy * dy * 4;
                    if (dist < bestDist) {
                        bestDist = dist;
                        best = { x, y, z };
                    }
                }
            }
        }
        return best;
    }

    worldCanStandAtAnyMutt(x, y, z) {
        const mutt = this.leader;
        if (!mutt) {
            return false;
        }
        return mutt.canStandAt(x, y, z);
    }

    depositCarried(mutt) {
        if (mutt.carriedBlockId === 0) {
            return true;
        }
        if (!this.placeStockpileBlock(mutt, mutt.carriedBlockId, mutt.carriedBlockData)) {
            return false;
        }
        mutt.carriedBlockId = 0;
        mutt.carriedBlockData = 0;
        mutt.carryTicks = 0;
        mutt.clearGoal();
        return true;
    }

    runGatherer(mutt) {
        if (!this.site) {
            mutt.stopMoving();
            return;
        }

        if (mutt.carriedBlockId !== 0) {
            if (this.isNearSite(mutt, DEPOSIT_RADIUS)) {
                if (this.depositCarried(mutt)) {
                    mutt.groupCooldown = 5;
                } else {
                    mutt.stopMoving();
                    mutt.groupCooldown = 10;
                }
                return;
            }

            if (mutt.goal === null || mutt.goal.type !== 'groupDeposit') {
                if (mutt.groupCooldown > 0) {
                    mutt.groupCooldown--;
                    mutt.stopMoving();
                    return;
                }
                const stand = this.findStandNearSite();
                if (stand === null) {
                    mutt.stopMoving();
                    mutt.groupCooldown = 10;
                    return;
                }
                const path = mutt.findPath(stand);
                if (path === null) {
                    mutt.stopMoving();
                    mutt.groupCooldown = 10;
                    return;
                }
                mutt.goal = { type: 'groupDeposit' };
                mutt.path = path;
                mutt.pathIndex = 0;
                mutt.resetProgress();
            }

            if (mutt.path === null || mutt.pathIndex >= mutt.path.length) {
                if (this.isNearSite(mutt, DEPOSIT_RADIUS + 2) && this.depositCarried(mutt)) {
                    mutt.groupCooldown = 5;
                } else {
                    mutt.clearGoal();
                    mutt.groupCooldown = 5;
                }
                mutt.stopMoving();
                return;
            }

            if (!mutt.followPath(0.6)) {
                mutt.stopMoving();
                if (mutt.pathIndex >= mutt.path.length) {
                    if (this.isNearSite(mutt, DEPOSIT_RADIUS + 2) && this.depositCarried(mutt)) {
                        mutt.groupCooldown = 5;
                    } else {
                        mutt.clearGoal();
                        mutt.groupCooldown = 5;
                    }
                    return;
                }
                mutt.clearGoal();
                mutt.groupCooldown = 5;
            }
            return;
        }

        const wanted = this.getWantedBlockIds();

        if (mutt.goal !== null && mutt.goal.type === 'pickup') {
            const goal = mutt.goal;
            if (mutt.getPickUpCandidate(mutt.world, goal.blockX, goal.blockY, goal.blockZ) === null) {
                mutt.clearGoal();
                mutt.groupCooldown = 5;
            }
        }

        if (mutt.goal === null) {
            if (mutt.groupCooldown > 0) {
                mutt.groupCooldown--;
                if (mutt.wanderMode) {
                    if (mutt.tryPickUpBlockAboveHead(wanted)) {
                        return;
                    }
                    if (mutt.path === null || mutt.pathIndex >= mutt.path.length) {
                        mutt.wanderMode = false;
                        mutt.clearPath();
                        if (!mutt.startPickUpWander()) {
                            mutt.stopMoving();
                        }
                    } else if (!mutt.followPath(0.5)) {
                        mutt.wanderMode = false;
                        mutt.clearPath();
                        if (!mutt.startPickUpWander()) {
                            mutt.stopMoving();
                        }
                    }
                } else {
                    mutt.stopMoving();
                }
                return;
            }

            if (mutt.tryPickUpBlockAboveHead(wanted)) {
                return;
            }

            mutt.wanderMode = false;
            const result = mutt.ensurePickUpSearch(wanted, GATHER_RADIUS);
            if (result === 'found') {
                return;
            }
            mutt.stopMoving();
            if (result === 'empty') {
                mutt.groupCooldown = 40 + Math.floor(Math.random() * 40);
                if (!mutt.startPickUpWander()) {
                    mutt.stopMoving();
                }
            }
            return;
        }

        if (mutt.path === null || mutt.pathIndex >= mutt.path.length) {
            mutt.stopMoving();
            const picked = mutt.tryPickUpBlockAboveHead(wanted);
            mutt.clearGoal();
            mutt.groupCooldown = picked ? 0 : 10 + Math.floor(Math.random() * 15);
            return;
        }

        if (!mutt.followPath(0.6)) {
            mutt.stopMoving();
            if (mutt.pathIndex >= mutt.path.length) {
                const picked = mutt.tryPickUpBlockAboveHead(wanted);
                mutt.clearGoal();
                mutt.groupCooldown = picked ? 0 : 10;
                return;
            }
            mutt.clearGoal();
            mutt.groupCooldown = 10;
        }
    }

    runBuilder(mutt) {
        if (!this.site) {
            mutt.stopMoving();
            return;
        }

        let task = mutt.groupTask;
        if (task && task.cell && task.cell.built) {
            this.releaseTask(mutt, true);
            task = null;
        }

        if (!task) {
            if (mutt.groupCooldown > 0) {
                mutt.groupCooldown--;
                mutt.stopMoving();
                return;
            }
            const cell = this.claimNextCell(mutt);
            if (!cell) {
                mutt.stopMoving();
                return;
            }
            task = { cell, stand: null, entry: null, grabStand: null };
            mutt.groupTask = task;
            mutt.clearGoal();
        }

        const cell = task.cell;

        if (mutt.carriedBlockId === 0) {
            this.runBuilderFetch(mutt, task);
            return;
        }

        if (task.stand === null) {
            const route = this.findBuilderRoute(mutt, cell);
            if (route === null) {
                this.releaseTask(mutt, true);
                mutt.groupCooldown = 15;
                mutt.stopMoving();
                return;
            }
            task.stand = route.stand;
            mutt.path = route.path;
            mutt.pathIndex = 0;
            mutt.resetProgress();
            mutt.goal = { type: 'groupBuild' };
        }

        if (mutt.path === null || mutt.pathIndex >= mutt.path.length) {
            this.arriveAtCell(mutt, cell);
            return;
        }

        if (!mutt.followPath(0.55)) {
            mutt.stopMoving();
            if (mutt.pathIndex >= mutt.path.length) {
                this.arriveAtCell(mutt, cell);
                return;
            }
            this.releaseTask(mutt, true);
            mutt.groupCooldown = 10;
            return;
        }
    }

    runBuilderFetch(mutt, task) {
        const cell = task.cell;
        let entry = task.entry;

        if (entry && !this.isStockEntryValid(entry)) {
            task.entry = null;
            entry = null;
            mutt.clearGoal();
        }

        if (!entry) {
            if (mutt.goal && mutt.goal.type === 'groupGrab') {
                mutt.clearGoal();
            }
            if (mutt.groupCooldown > 0) {
                mutt.groupCooldown--;
                mutt.stopMoving();
                return;
            }
            entry = this.claimStockForCell(mutt, cell);
            if (!entry) {
                mutt.stopMoving();
                mutt.groupCooldown = 8;
                return;
            }
            const stand = this.findStandNearBlock(mutt, entry.x, entry.y, entry.z);
            if (!stand) {
                this.releaseStockClaim(mutt);
                entry.failedUntil = this.groupTicks + 300;
                mutt.groupCooldown = 8;
                mutt.stopMoving();
                return;
            }
            const path = mutt.findPath(stand);
            if (path === null) {
                this.releaseStockClaim(mutt);
                entry.failedUntil = this.groupTicks + 300;
                mutt.groupCooldown = 8;
                mutt.stopMoving();
                return;
            }
            task.entry = entry;
            task.grabStand = stand;
            mutt.path = path;
            mutt.pathIndex = 0;
            mutt.resetProgress();
            mutt.goal = { type: 'groupGrab' };
            return;
        }

        if (mutt.path === null || mutt.pathIndex >= mutt.path.length) {
            if (this.isNearBlock(mutt, entry.x, entry.y, entry.z)) {
                if (this.takeStockEntry(mutt, entry)) {
                    task.entry = null;
                    task.grabStand = null;
                    task.stand = null;
                    mutt.groupCooldown = 0;
                } else {
                    task.entry = null;
                    task.grabStand = null;
                    mutt.groupCooldown = 5;
                }
            } else {
                this.releaseStockClaim(mutt);
                task.entry = null;
                task.grabStand = null;
                mutt.clearGoal();
                mutt.groupCooldown = 5;
            }
            mutt.stopMoving();
            return;
        }

        if (!mutt.followPath(0.6)) {
            mutt.stopMoving();
            if (mutt.pathIndex >= mutt.path.length) {
                if (this.isNearBlock(mutt, entry.x, entry.y, entry.z)) {
                    if (this.takeStockEntry(mutt, entry)) {
                        task.entry = null;
                        task.grabStand = null;
                        task.stand = null;
                        mutt.groupCooldown = 0;
                    } else {
                        task.entry = null;
                        task.grabStand = null;
                        mutt.groupCooldown = 5;
                    }
                } else {
                    this.releaseStockClaim(mutt);
                    task.entry = null;
                    task.grabStand = null;
                    mutt.clearGoal();
                    mutt.groupCooldown = 5;
                }
                return;
            }
            this.releaseStockClaim(mutt);
            task.entry = null;
            task.grabStand = null;
            mutt.clearGoal();
            mutt.groupCooldown = 5;
        }
    }

    arriveAtCell(mutt, cell) {
        mutt.stopMoving();
        const dx = mutt.x - (cell.x + 0.5);
        const dz = mutt.z - (cell.z + 0.5);
        const dy = mutt.y - cell.y;
        if (dx * dx + dz * dz <= 2.6 * 2.6 && Math.abs(dy) <= 2.6) {
            if (this.placeCell(mutt, cell)) {
                this.releaseCell(mutt, cell);
                mutt.groupTask = null;
                mutt.clearGoal();
                mutt.groupCooldown = 2;
                return;
            }
        }
        const task = mutt.groupTask;
        if (task) {
            task.stand = null;
        }
        mutt.clearGoal();
        mutt.groupCooldown = 5;
    }

    findBuilderRoute(mutt, cell) {
        const world = mutt.world;
        const offsets = [[1, 0], [-1, 0], [0, 1], [0, -1]];

        for (const [ox, oz] of offsets) {
            const sx = cell.x + ox;
            const sz = cell.z + oz;
            const sy = cell.y;

            if (this.cellKeys.has(blockKey(sx, sy, sz))) {
                continue;
            }

            const standId = world.getBlockAt(sx, sy, sz);
            const scaffoldId = BlockRegistry.MUTT_SCAFFOLDING.getId();
            if (standId !== 0 && standId !== scaffoldId && !this.isAirOrReplaceable(world, sx, sy, sz)) {
                continue;
            }

            let groundTop = null;
            for (let y = sy - 1; y >= sy - 7; y--) {
                if (this.isSolidGround(world, sx, y, sz)) {
                    groundTop = y;
                    break;
                }
            }
            if (groundTop === null) {
                continue;
            }

            const added = [];
            let ok = true;
            const baseY = groundTop + 1;
            for (let y = baseY; y < sy; y++) {
                const k = blockKey(sx, y, sz);
                if (this.cellKeys.has(k) || this.stockpileKeys.has(k)) {
                    ok = false;
                    break;
                }
                const current = world.getBlockAt(sx, y, sz);
                if (current === scaffoldId) {
                    if (!this.isPositionFreeOfEntities(sx, y, sz)) {
                        ok = false;
                        break;
                    }
                    continue;
                }
                if (current !== 0 && !this.isAirOrReplaceable(world, sx, y, sz)) {
                    ok = false;
                    break;
                }
                if (!this.isPositionFreeOfEntities(sx, y, sz)) {
                    ok = false;
                    break;
                }
                world.setBlockAt(sx, y, sz, scaffoldId, 0);
                mutt.sendBlockEdit(sx, y, sz, scaffoldId, 0);
                this.scaffoldCells.add(k);
                added.push({ x: sx, y, z: sz, key: k });
            }

            if (!ok) {
                this.removeScaffolds(added);
                continue;
            }

            if (!mutt.canStandAt(sx, sy, sz)) {
                this.removeScaffolds(added);
                continue;
            }

            const path = mutt.findPath({ x: sx, y: sy, z: sz });
            if (path === null) {
                this.removeScaffolds(added);
                continue;
            }

            return { stand: { x: sx, y: sy, z: sz }, path };
        }

        return null;
    }

    removeScaffolds(entries) {
        const scaffoldId = BlockRegistry.MUTT_SCAFFOLDING.getId();
        for (const entry of entries) {
            if (this.world.getBlockAt(entry.x, entry.y, entry.z) === scaffoldId
                && !this.isScaffoldOccupied(entry.x, entry.y, entry.z)) {
                this.world.setBlockAt(entry.x, entry.y, entry.z, 0, 0);
                this.leader?.sendBlockEdit(entry.x, entry.y, entry.z, 0, 0);
                this.scaffoldCells.delete(entry.key);
            }
        }
    }

    isScaffoldOccupied(x, y, z) {
        const world = this.world;
        const minX = x + 0.05;
        const maxX = x + 0.95;
        const minZ = z + 0.05;
        const maxZ = z + 0.95;
        const minY = y + 0.05;
        const maxY = y + 1.3;
        const overlaps = (entity) => {
            if (!entity || entity.isDead || !entity.boundingBox) {
                return false;
            }
            if (!isMoverMuttEntity(entity) && entity !== (world.minecraft ? world.minecraft.player : null)) {
                return false;
            }
            const box = entity.boundingBox;
            return box.maxX > minX && box.minX < maxX
                && box.maxY > minY && box.minY < maxY
                && box.maxZ > minZ && box.minZ < maxZ;
        };
        if (Array.isArray(world.entities)) {
            for (const entity of world.entities) {
                if (overlaps(entity)) {
                    return true;
                }
            }
        }
        const player = world.minecraft ? world.minecraft.player : null;
        return overlaps(player);
    }

    cleanupScaffolds(sweepSite = true) {
        const scaffoldId = BlockRegistry.MUTT_SCAFFOLDING.getId();
        const sender = this.leader || this.sortedMembers()[0] || null;
        const remove = (x, y, z, key) => {
            if (this.world.getBlockAt(x, y, z) !== scaffoldId) {
                this.scaffoldCells.delete(key);
                return true;
            }
            if (this.isScaffoldOccupied(x, y, z)) {
                this.scaffoldCells.add(key);
                return false;
            }
            this.world.setBlockAt(x, y, z, 0, 0);
            if (sender) {
                sender.sendBlockEdit(x, y, z, 0, 0);
            }
            this.scaffoldCells.delete(key);
            return true;
        };

        for (const k of Array.from(this.scaffoldCells)) {
            const parts = k.split(",");
            remove(
                parseInt(parts[0], 10),
                parseInt(parts[1], 10),
                parseInt(parts[2], 10),
                k
            );
        }

        if (sweepSite && this.site) {
            const x0 = this.site.x - 9;
            const x1 = this.site.x + 9;
            const z0 = this.site.z - 9;
            const z1 = this.site.z + 9;
            const y0 = Math.max(0, this.site.y - 3);
            const y1 = Math.min(255, this.site.y + 14);
            for (let x = x0; x <= x1; x++) {
                for (let z = z0; z <= z1; z++) {
                    for (let y = y0; y <= y1; y++) {
                        if (this.world.getBlockAt(x, y, z) === scaffoldId) {
                            remove(x, y, z, blockKey(x, y, z));
                        }
                    }
                }
            }
        }
    }

    claimNextCell(mutt) {
        for (const cell of this.cells) {
            if (cell.built) {
                continue;
            }
            const k = blockKey(cell.x, cell.y, cell.z);
            const claimer = this.claims.get(k);
            if (claimer && claimer !== mutt && claimer.group === this
                && claimer.groupTask && claimer.groupTask.cell === cell) {
                continue;
            }
            this.claims.set(k, mutt);
            return cell;
        }
        return null;
    }

    releaseCell(mutt, cell) {
        if (!cell) {
            return;
        }
        const k = blockKey(cell.x, cell.y, cell.z);
        if (this.claims.get(k) === mutt) {
            this.claims.delete(k);
        }
    }

    releaseTask(mutt, refund) {
        const task = mutt.groupTask;
        if (task) {
            this.releaseCell(mutt, task.cell);
            this.releaseStockClaim(mutt);
            mutt.groupTask = null;
        }
        if (refund) {
            this.refundCarried(mutt);
        }
        mutt.clearGoal();
    }

    placeCell(mutt, cell) {
        const world = mutt.world;
        const currentId = world.getBlockAt(cell.x, cell.y, cell.z);
        if (currentId !== 0 && !this.isAirOrReplaceable(world, cell.x, cell.y, cell.z)) {
            return false;
        }

        const player = world.minecraft ? world.minecraft.player : null;
        if (player) {
            const px = MathHelper.floor(player.x);
            const pz = MathHelper.floor(player.z);
            const py = MathHelper.floor(player.y);
            if (px === cell.x && pz === cell.z && (py === cell.y || py + 1 === cell.y)) {
                return false;
            }
        }

        if (this.isCellBlockedByEntities(cell.x, cell.y, cell.z)) {
            return false;
        }

        const blockId = mutt.carriedBlockId;
        if (!blockId) {
            return false;
        }

        world.setBlockAt(cell.x, cell.y, cell.z, blockId, 0);
        mutt.sendBlockEdit(cell.x, cell.y, cell.z, blockId, 0);

        const block = Block.getById(blockId);
        if (block && typeof block.getSound === 'function') {
            const sound = block.getSound();
            const soundName = sound && typeof sound.getStepSound === 'function' ? sound.getStepSound() : null;
            const soundManager = mutt.minecraft ? mutt.minecraft.soundManager : null;
            if (soundName && soundManager && typeof soundManager.playSound === 'function') {
                soundManager.playSound(soundName, cell.x + 0.5, cell.y + 0.5, cell.z + 0.5, 1.0, 1.0);
            }
        }

        mutt.carriedBlockId = 0;
        mutt.carriedBlockData = 0;
        mutt.carryTicks = 0;
        cell.built = true;
        this.builtCount++;
        return true;
    }
}
