import Command from "../Command.js";
import RagdollEntity from "../../entity/RagdollEntity.js";
import ContraptionEntity from "../../entity/ContraptionEntity.js";

export default class CleanupCommand extends Command {

    constructor() {
        super("cleanup", "", "Deletes all ragdolls and contraptions (super operators only)");
    }

    execute(minecraft) {
        if (!minecraft.world || !minecraft.player) {
            return false;
        }

        if (typeof minecraft.isSingleplayer === "function" && !minecraft.isSingleplayer()) {
            minecraft.addMessageToChat("Only super operators can use this command on a server.");
            return true;
        }

        if (minecraft.playerRagdoll !== null) {
            minecraft.endPlayerRagdoll();
        }

        if (minecraft.heldRagdoll !== null) {
            minecraft.releaseHeldRagdoll();
        }
        if (minecraft.heldContraption !== null) {
            minecraft.releaseHeldContraption();
        }

        let ragdolls = 0;
        let contraptions = 0;

        for (const entity of [...minecraft.world.entities]) {
            if (entity instanceof RagdollEntity) {
                ragdolls++;
            } else if (entity instanceof ContraptionEntity) {
                contraptions++;
            } else {
                continue;
            }

            minecraft.world.removeEntityById(entity.id);
        }

        minecraft.addMessageToChat("Removed "
            + ragdolls + (ragdolls === 1 ? " ragdoll" : " ragdolls") + " and "
            + contraptions + (contraptions === 1 ? " contraption" : " contraptions"));

        return true;
    }

}
