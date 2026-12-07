import Command from "../Command.js";
import {BlockRegistry} from "../../world/block/BlockRegistry.js";
import World from "../../world/World.js";

const MAX_VOLUME = 32768;

export default class FillCommand extends Command {

    constructor() {
        super("fill", "<x1> <y1> <z1> <x2> <y2> <z2> <block>", "Fill a region with a block")
    }

    execute(minecraft, args) {
        if (args.length !== 7) {
            return false;
        }

        let x1 = this.parseCoordinate(minecraft, args[0], "x");
        let y1 = this.parseCoordinate(minecraft, args[1], "y");
        let z1 = this.parseCoordinate(minecraft, args[2], "z");
        let x2 = this.parseCoordinate(minecraft, args[3], "x");
        let y2 = this.parseCoordinate(minecraft, args[4], "y");
        let z2 = this.parseCoordinate(minecraft, args[5], "z");

        if (isNaN(x1) || isNaN(y1) || isNaN(z1) || isNaN(x2) || isNaN(y2) || isNaN(z2)) {
            return false;
        }

        let typeId;

        if (args[6].toUpperCase() === "AIR") {
            typeId = 0;
        } else {
            let block = BlockRegistry.getBlockByName(args[6]);
            if (!block) {
                return false;
            }
            typeId = block.id;
        }

        const fromX = Math.min(x1, x2);
        const fromY = Math.min(y1, y2);
        const fromZ = Math.min(z1, z2);
        const toX = Math.max(x1, x2);
        const toY = Math.max(y1, y2);
        const toZ = Math.max(z1, z2);

        if (fromY < 0 || toY >= World.TOTAL_HEIGHT) {
            minecraft.addMessageToChat("The fill area is outside the world height (0-" + (World.TOTAL_HEIGHT - 1) + ").");
            return true;
        }

        const volume = (toX - fromX + 1) * (toY - fromY + 1) * (toZ - fromZ + 1);
        if (volume > MAX_VOLUME) {
            minecraft.addMessageToChat("Too many blocks in the fill area (" + volume + "). The limit is " + MAX_VOLUME + ".");
            return true;
        }

        for (let x = fromX; x <= toX; x++) {
            for (let y = fromY; y <= toY; y++) {
                for (let z = fromZ; z <= toZ; z++) {
                    minecraft.world.setBlockAt(x, y, z, typeId);
                }
            }
        }

        minecraft.addMessageToChat("Filled " + volume + " blocks with " + args[6] + ".");

        return true;
    }

    parseCoordinate(minecraft, value, axis) {
        const player = minecraft.player;

        if (value.startsWith("~")) {
            const offset = value === "~" ? 0 : parseInt(value.slice(1));
            if (isNaN(offset)) {
                return NaN;
            }

            let base;
            if (axis === "x") {
                base = Math.trunc(player.getBlockPosX());
            } else if (axis === "y") {
                base = Math.trunc(player.getBlockPosY());
            } else {
                base = Math.trunc(player.getBlockPosZ());
            }

            return base + offset;
        }

        return parseInt(value);
    }

}
