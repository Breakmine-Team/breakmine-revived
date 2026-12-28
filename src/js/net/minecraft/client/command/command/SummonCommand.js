import Command from "../Command.js";
import CreeperEntity from "../../entity/CreeperEntity.js";
import PigEntity from "../../entity/PigEntity.js";
import CowEntity from "../../entity/CowEntity.js";
import ChickenEntity from "../../entity/ChickenEntity.js";
import MuttMuttEntity from "../../entity/MuttMuttEntity.js";
import MoverMuttMuttEntity from "../../entity/MoverMuttMuttEntity.js";

export default class SummonCommand extends Command {

    constructor() {
        super("summon", "<x> <y> <z> <entity>", "Summon entity at position")
    }

    execute(minecraft, args) {
        if (args.length !== 4) {
            return false;
        }

        let x = parseInt(args[0]);
        let y = parseInt(args[1]);
        let z = parseInt(args[2]);

        if (args[0] === "~") {
            x = Math.trunc(minecraft.player.getBlockPosX());
        } else if (args[0].startsWith("~")) {
            x = parseInt(args[0].slice(1)) + Math.trunc(minecraft.player.getBlockPosX());
        }
        
        if (args[1] === "~") {
            y = Math.trunc(minecraft.player.getBlockPosY());
        } else if (args[1].startsWith("~")) {
            y = parseInt(args[1].slice(1)) + Math.trunc(minecraft.player.getBlockPosY());
        }
        
        if (args[2] === "~") {
            z = Math.trunc(minecraft.player.getBlockPosZ());
        } else if (args[2].startsWith("~")) {
            z = parseInt(args[2].slice(1)) + Math.trunc(minecraft.player.getBlockPosZ());
        }

        if (isNaN(x) || isNaN(y) || isNaN(z)) {
            return false;
        }

        const entitiesToPick = {
            "creeper": {
                type: "Creeper",
                x,
                y,
                z,
                yaw: 0,
                pitch: 0
            },
            "pig": {
                type: "Pig",
                x,
                y,
                z,
                yaw: 0,
                pitch: 0
            },
            "cow": {
                type: "Cow",
                x,
                y,
                z,
                yaw: 0,
                pitch: 0
            },
            "chicken": {
                type: "Chicken",
                x,
                y,
                z,
                yaw: 0,
                pitch: 0
            },
            "muttmutt": {
                type: "Mutt Mutt",
                x,
                y,
                z,
                yaw: 0,
                pitch: 0
            },
            "movermuttmutt": {
                type: "Mover Mutt Mutt",
                x,
                y,
                z,
                yaw: 0,
                pitch: 0
            },
            "player": {
                type: "Player",
                x,
                y,
                z,
                yaw: 0,
                pitch: 0
            }
        };

        if (entitiesToPick[args[3]] !== undefined) {
            const entity = entitiesToPick[args[3]];
            minecraft.addMessageToChat("Summoned " + args[3] + " at " + x + " " + y + " " + z);

            if (minecraft.broadcastEntitySpawn) {
                minecraft.broadcastEntitySpawn(entity);
            } else if (minecraft.world && typeof minecraft.world.addEntity === 'function') {
                let spawned = null;
                if (entity.type === "Creeper") {
                    spawned = new CreeperEntity(minecraft, minecraft.world, -2, x, y, z);
                } else if (entity.type === "Pig") {
                    spawned = new PigEntity(minecraft, minecraft.world, -2, x, y, z);
                } else if (entity.type === "Cow") {
                    spawned = new CowEntity(minecraft, minecraft.world, -2, x, y, z);
                } else if (entity.type === "Chicken") {
                    spawned = new ChickenEntity(minecraft, minecraft.world, -2, x, y, z);
                } else if (entity.type === "Mutt Mutt") {
                    spawned = new MuttMuttEntity(minecraft, minecraft.world, -2, x, y, z);
                } else if (entity.type === "Mover Mutt Mutt") {
                    spawned = new MoverMuttMuttEntity(minecraft, minecraft.world, -2, x, y, z);
                }
                if (spawned !== null) {
                    spawned.rotationYaw = entity.yaw;
                    minecraft.world.addEntity(spawned);
                }
            }

            return true;
        } else {
            minecraft.addMessageToChat("There is no entity named " + args[3]);
        }

        return true;
    }

}
