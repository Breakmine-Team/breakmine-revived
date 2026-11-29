import Item from "../Item.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiRadio from "../../../gui/screens/GuiRadio.js";
import BlockRadio from "./BlockRadio.js";
import ClientRadioStatePacket from "../../../network/packet/play/client/ClientRadioStatePacket.js";
import { RADIO_SOURCE_PORTABLE } from "../../../../util/RadioConstants.js";

// A carryable version of the Radio block. It tunes into the same stations, but
// the source follows the player and only carries a few blocks, so it stays
// personal instead of filling the room.
export default class ItemPortableRadio extends Item {

    static TEXTURE = "portable_radio";

    constructor(id, textureSlotId = ItemPortableRadio.TEXTURE, description = "Portable Radio") {
        super(id, 0);
        this.tex = textureSlotId;
        this.description = description;
        this.shiftDescription = "Right-click to pick a station";
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
    }

    getTextureForFace(face) {
        return this.tex;
    }

    static getStation(world) {
        return BlockRadio.getPortableStation(world);
    }

    static setStation(world, player, station) {
        BlockRadio.startPortable(world, player, station);
        ItemPortableRadio.notifyServer(world, station);
    }

    static turnOff(world) {
        BlockRadio.stopPortable(world);
        ItemPortableRadio.notifyServer(world, "");
    }

    // Multiplayer servers hand the tuning to everyone else in the dimension, so
    // players nearby hear the radio too. Singleplayer has no connection.
    static notifyServer(world, station) {
        const networkHandler = world?.minecraft?.playerController?.getNetworkHandler?.();
        if (!networkHandler || typeof networkHandler.sendPacket !== "function") {
            return;
        }

        networkHandler.sendPacket(new ClientRadioStatePacket(RADIO_SOURCE_PORTABLE, station || ""));
    }

    static controller(world) {
        return {
            title: "Portable Radio",
            getStation: () => ItemPortableRadio.getStation(world),
            setStation: (station) => ItemPortableRadio.setStation(world, world?.minecraft?.player, station),
            turnOff: () => ItemPortableRadio.turnOff(world)
        };
    }

    onUse(world, x, y, z, itemstack, hitFace) {
        const minecraft = world ? world.minecraft : null;
        if (!minecraft || !minecraft.player || typeof minecraft.displayScreen !== "function") {
            return;
        }

        // Always tune into the real world: using the item while aiming at an
        // off-grid machine would otherwise hand us a local field world.
        const gameWorld = minecraft.world || world;
        minecraft.displayScreen(new GuiRadio(minecraft.player, null, ItemPortableRadio.controller(gameWorld)));
        minecraft.player.swingArm?.();
    }
}
