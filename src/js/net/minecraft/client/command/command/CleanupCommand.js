import Command from "../Command.js";
import RagdollEntity from "../../entity/RagdollEntity.js";
import ContraptionEntity from "../../entity/ContraptionEntity.js";

// Wipes every loose ragdoll and physics body at once. A server runs this itself
// and only for super operators; the host of a local world owns it outright.
export default class CleanupCommand extends Command {

    constructor() {
        super("cleanup", "", "Deletes all ragdolls and contraptions (super operators only)");
    }

    execute(minecraft) {
        if (!minecraft.world || !minecraft.player) {
            return false;
        }

        // On a server the command is handled there, where the super operator
        // permission is known; this local path is the host's own world.
        if (typeof minecraft.isSingleplayer === "function" && !minecraft.isSingleplayer()) {
            minecraft.addMessageToChat("Only super operators can use this command on a server.");
            return true;
        }

        // A player lying limp is their own body, so stand them up before the
        // body is removed underneath them.
        if (minecraft.playerRagdoll !== null) {
            minecraft.endPlayerRagdoll();
        }

        // Whatever a player is carrying must not be deleted from their hands.
        if (minecraft.heldRagdoll !== null) {
            minecraft.releaseHeldRagdoll();
        }
        if (minecraft.heldContraption !== null) {
            minecraft.releaseHeldContraption();
        }

        let ragdolls = 0;
        let contraptions = 0;

        // Copy the list first: removing an entity while iterating it skips the
        // next one.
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
