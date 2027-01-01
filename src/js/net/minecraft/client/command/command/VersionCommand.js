import Command from "../Command.js";
import { Version } from "../../../../../../resources/version.js";

export default class VersionCommand extends Command {

    constructor() {
        super("version", "", "Shows the game version");
        this.clientOnly = true;
    }

    execute(minecraft, args) {
        if (!minecraft || typeof minecraft.addMessageToChat !== "function") {
            return false;
        }

        minecraft.addMessageToChat("Breakmine " + Version.VERSION);
        return true;
    }
}
