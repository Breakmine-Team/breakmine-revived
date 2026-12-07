import Block from "./Block.js";
import ShaftDrive from "./ShaftDrive.js";
import { sendBearingPose, sendBearingCell } from "../../render/OffGridClientSync.js";
import OffGridBlockField from "../../render/OffGridBlockField.js";

export default class BearingDrive {

    static MAX_CELLS = 64;

    static MAX_VISITED = 256;

    static DEGREES_PER_RPM = 0.3;

    static RELEASE_TICKS = 10;

    static groups = new WeakMap();

    static bearings = new WeakMap();

    static fields = new WeakMap();

    
    static getField(world, x, y, z) {
        let fields = BearingDrive.fields.get(world);
        if (!fields) {
            fields = new Map();
            BearingDrive.fields.set(world, fields);
        }

        const key = BearingDrive.keyOf(x, y, z);
        let field = fields.get(key);
        if (field) {
            return field;
        }

        field = new OffGridBlockField(world.minecraft || null);
        field._suppressCellSync = true;
        field.isolateNeighbors = true;
        field.bind(world, world.offGridField !== null);
        fields.set(key, field);
        return field;
    }

    static dropField(world, x, y, z) {
        const fields = world ? BearingDrive.fields.get(world) : null;
        if (!fields) {
            return;
        }

        const key = BearingDrive.keyOf(x, y, z);
        const field = fields.get(key);
        if (!field) {
            return;
        }

        fields.delete(key);
        field.dispose();
    }

    
    static VERTICAL = Object.freeze({
        normal: Object.freeze({x: 0, y: 1, z: 0}),
        axis: "y",
        axisIndex: 0,
        sign: 1
    });

    
    static stepFor(rpm, direction) {
        const rate = Number(rpm);
        if (!Number.isFinite(rate) || rate === 0) {
            return 0;
        }

        return (direction < 0 ? -1 : 1) * rate * BearingDrive.DEGREES_PER_RPM;
    }

    static keyOf(x, y, z) {
        return x + "," + y + "," + z;
    }

    static getGroup(world, x, y, z) {
        const groups = world ? BearingDrive.groups.get(world) : null;
        return groups ? groups.get(BearingDrive.keyOf(x, y, z)) || null : null;
    }

    
    static attachmentOf(block, data) {
        if (block && typeof block.getBearingAttachment === "function") {
            const attachment = block.getBearingAttachment(data);
            if (attachment && attachment.normal) {
                return attachment;
            }
        }

        return BearingDrive.VERTICAL;
    }

    static sameAttachment(group, attachment) {
        if (!group || !attachment || !attachment.normal) {
            return true;
        }

        return group.axis === attachment.axis &&
            group.normal.x === attachment.normal.x &&
            group.normal.y === attachment.normal.y &&
            group.normal.z === attachment.normal.z;
    }

    
    static stillCarried(group) {
        if (!group || !group.field || !group.live || group.live.size === 0) {
            return false;
        }

        for (const cell of group.live.values()) {
            if (group.field.covers(cell.x, cell.y, cell.z)) {
                return true;
            }
        }

        return false;
    }

    
    static register(world, x, y, z) {
        if (!world || typeof world.getBlockAt !== "function") {
            return;
        }

        let bearings = BearingDrive.bearings.get(world);
        if (!bearings) {
            bearings = new Map();
            BearingDrive.bearings.set(world, bearings);
        }

        const key = BearingDrive.keyOf(x, y, z);
        if (!bearings.has(key)) {
            bearings.set(key, {x: x, y: y, z: z});
        }
    }

    static unregister(world, x, y, z) {
        const bearings = world ? BearingDrive.bearings.get(world) : null;
        if (bearings) {
            bearings.delete(BearingDrive.keyOf(x, y, z));
        }
    }

    
    static tickWorld(world) {
        const bearings = world ? BearingDrive.bearings.get(world) : null;
        if (!bearings || bearings.size === 0) {
            return;
        }

        for (const [key, pos] of bearings) {
            const block = Block.getById(world.getBlockAt(pos.x, pos.y, pos.z));
            if (!block || block.isMechanicalBearing !== true) {
                bearings.delete(key);
                BearingDrive.release(world, pos.x, pos.y, pos.z);
                continue;
            }

            const data = typeof world.getBlockDataAt === "function"
                ? world.getBlockDataAt(pos.x, pos.y, pos.z)
                : 0;
            const attachment = BearingDrive.attachmentOf(block, data);

            let group = BearingDrive.getGroup(world, pos.x, pos.y, pos.z);

            if (group !== null && !BearingDrive.sameAttachment(group, attachment)) {
                BearingDrive.release(world, pos.x, pos.y, pos.z);
                group = null;
            }

            if (group !== null &&
                (group.field.world !== world || !BearingDrive.stillCarried(group))) {
                BearingDrive.release(world, pos.x, pos.y, pos.z);
                group = null;
            }

            const tick = world.ticks !== undefined ? world.ticks : world.time;
            const rpm = block.getShaftRpm(world, pos.x, pos.y, pos.z, tick);
            const direction = block.getShaftDirection(world, pos.x, pos.y, pos.z, tick);

            if (Number.isFinite(rpm) && rpm > 0) {
                if (group === null) {
                    group = BearingDrive.attach(world, pos.x, pos.y, pos.z, attachment);
                }
                if (group !== null) {
                    group.idle = 0;
                    BearingDrive.spin(world, pos.x, pos.y, pos.z, rpm, direction);
                }
            } else if (group !== null) {
                group.idle = (group.idle || 0) + 1;
                if (group.idle >= BearingDrive.RELEASE_TICKS) {
                    BearingDrive.release(world, pos.x, pos.y, pos.z);
                }
            }
        }
    }

    
    static collect(world, x, y, z, attachment = BearingDrive.VERTICAL) {
        const cells = [];
        if (!world || typeof world.getBlockAt !== "function") {
            return cells;
        }

        const normal = attachment.normal || BearingDrive.VERTICAL.normal;
        const start = {x: x + normal.x, y: y + normal.y, z: z + normal.z};
        const seen = new Set([BearingDrive.keyOf(start.x, start.y, start.z)]);
        const queue = [start];
        let visited = 0;

        while (queue.length > 0 && visited < BearingDrive.MAX_VISITED) {
            const cell = queue.shift();
            visited++;

            const typeId = world.getBlockAt(cell.x, cell.y, cell.z);
            if (!typeId) {
                continue;
            }

            const block = Block.getById(typeId);
            if (!block) {
                continue;
            }

            // A tire is a shaft part so it can be powered, but it is also a part
            // of a machine like any other block: a bearing still picks it up and
            // turns the wheel with the hull it is bolted to.
            const machine = (block.isShaftPart === true && block.isTire !== true)
                || block.isMechanicalBearing === true;
            if (!machine && cells.length < BearingDrive.MAX_CELLS) {
                cells.push({
                    x: cell.x,
                    y: cell.y,
                    z: cell.z,
                    typeId: typeId,
                    data: world.getBlockDataAt(cell.x, cell.y, cell.z)
                });
            }

            if (machine || cells.length >= BearingDrive.MAX_CELLS) {
                continue;
            }

            for (const step of ShaftDrive.NEIGHBOURS) {
                const nx = cell.x + step.delta[0];
                const ny = cell.y + step.delta[1];
                const nz = cell.z + step.delta[2];
                const key = BearingDrive.keyOf(nx, ny, nz);
                if (seen.has(key)) {
                    continue;
                }
                seen.add(key);
                queue.push({x: nx, y: ny, z: nz});
            }
        }

        return cells;
    }

    
    static attach(world, x, y, z, attachment = BearingDrive.VERTICAL) {
        if (!world || BearingDrive.getGroup(world, x, y, z) !== null) {
            return null;
        }

        const cells = BearingDrive.collect(world, x, y, z, attachment);
        if (cells.length === 0) {
            // A powered bearing with nothing on it retries every tick; don't
            // build and throw away a whole field (and scene node) each time.
            BearingDrive.dropField(world, x, y, z);
            return null;
        }

        const field = BearingDrive.getField(world, x, y, z);

        field._suppressCellSync = true;

        for (const cell of cells) {
            world.setBlockAt(cell.x, cell.y, cell.z, 0);
        }

        for (const cell of cells) {
            field.fill(cell.x, cell.y, cell.z, 1, 1, 1, cell.typeId, cell.data);
        }

        const normal = attachment.normal || BearingDrive.VERTICAL.normal;
        const pivot = {
            x: x + 0.5 + normal.x * 0.5,
            y: y + 0.5 + normal.y * 0.5,
            z: z + 0.5 + normal.z * 0.5
        };
        field.setPose({x: 0, y: 0, z: 0}, {x: 0, y: 0, z: 0}, pivot);

        const group = {
            cells: cells,
            live: new Map(),
            field: field,
            pivot: pivot,
            idle: 0,
            axis: attachment.axis,
            axisIndex: attachment.axisIndex,
            sign: attachment.sign,
            normal: {x: normal.x, y: normal.y, z: normal.z}
        };
        for (const cell of cells) {
            group.live.set(BearingDrive.keyOf(cell.x, cell.y, cell.z), {
                x: cell.x, y: cell.y, z: cell.z,
                typeId: cell.typeId,
                data: cell.data || 0
            });
        }

        field.onCellEdit = (ex, ey, ez, typeId, data, fromNetwork) => {
            const cellKey = BearingDrive.keyOf(ex, ey, ez);
            if (typeId > 0) {
                group.live.set(cellKey, {x: ex, y: ey, z: ez, typeId: typeId, data: data || 0});
            } else {
                group.live.delete(cellKey);
            }

            
            if (!fromNetwork) {
                sendBearingCell(world.minecraft || null, x, y, z, ex, ey, ez, typeId, data || 0);
            }
        };

        let groups = BearingDrive.groups.get(world);
        if (!groups) {
            groups = new Map();
            BearingDrive.groups.set(world, groups);
        }
        groups.set(BearingDrive.keyOf(x, y, z), group);

        BearingDrive.syncPose(world, group, x, y, z);

        return group;
    }

    
    static syncPose(world, group, x, y, z) {
        if (!world || !group || !group.field) {
            return;
        }

        const angle = Number(group.field.rotation[group.axis]) || 0;
        sendBearingPose(world.minecraft || null, x, y, z, group.axisIndex, angle, group.pivot);
    }

    
    static spin(world, x, y, z, rpm, direction) {
        const group = BearingDrive.getGroup(world, x, y, z);
        const field = group === null ? null : group.field;
        const step = BearingDrive.stepFor(rpm, direction);

        if (!field || field.world !== world || step === 0) {
            return false;
        }

        field.rotate(step * (group.sign < 0 ? -1 : 1), group.axis || "y");
        BearingDrive.syncPose(world, group, x, y, z);
        return true;
    }

    
    static release(world, x, y, z) {
        const groups = world ? BearingDrive.groups.get(world) : null;
        if (!groups) {
            return false;
        }

        const key = BearingDrive.keyOf(x, y, z);
        const group = groups.get(key);
        if (!group) {
            return false;
        }
        groups.delete(key);

        const field = group.field !== null && group.field.world === world
            ? group.field : null;
        if (field) {
            field.onCellEdit = null;
            field._suppressCellSync = false;

            field.setPose({x: 0, y: 0, z: 0}, {x: 0, y: 0, z: 0}, null);

            sendBearingPose(world.minecraft || null, x, y, z, group.axisIndex, 0, group.pivot);
        }

        for (const cell of group.live.values()) {
            if (field !== null && field.covers(cell.x, cell.y, cell.z)) {
                field.applyWrite(cell.x, cell.y, cell.z, 0, 0, true);
            }

            if (world.getBlockAt(cell.x, cell.y, cell.z) !== 0) {
                continue;
            }

            world.setBlockAt(cell.x, cell.y, cell.z, cell.typeId);
            if (cell.data) {
                world.setBlockDataAt(cell.x, cell.y, cell.z, cell.data);
            }
        }

        if (field) {
            for (const cell of [...field.cells.values()]) {
                field.applyWrite(cell.x, cell.y, cell.z, 0, 0, true);
            }
        }

        BearingDrive.dropField(world, x, y, z);

        return true;
    }
}
