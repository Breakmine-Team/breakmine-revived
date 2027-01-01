import Command from "../Command.js";

export default class SeedCommand extends Command {

    constructor() {
        super("seed", "", "Shows the world seed");
    }

    execute(minecraft, args) {
        if (!minecraft || typeof minecraft.addMessageToChat !== "function") {
            return false;
        }

        let seed = null;
        if (typeof minecraft.getLocalSeed === "function") {
            seed = minecraft.getLocalSeed();
        }
        if (seed === null || seed === undefined || seed === "") {
            const world = minecraft.world;
            if (world && world.seed !== undefined && world.seed !== null && world.seed !== "") {
                seed = String(world.seed);
            }
        }
        if (seed === null || seed === undefined || seed === "") {
            seed = "unknown";
        }

        minecraft.addMessageToChat("Seed: " + seed);
        return true;
    }
}
