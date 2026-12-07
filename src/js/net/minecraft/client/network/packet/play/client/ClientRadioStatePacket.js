import Packet from "../../../Packet.js";
import { RADIO_SOURCE_BLOCK, RADIO_SOURCE_PORTABLE } from "../../../../../util/RadioConstants.js";

// Tells the server which station this player tuned a radio to. An empty
// station turns it off. Portable radios identify the player from the
// connection; placed radios send their block position.
export default class ClientRadioStatePacket extends Packet {

    constructor(kind = RADIO_SOURCE_PORTABLE, station = "", position = null) {
        super();
        this.kind = kind;
        this.station = station;
        this.position = position;
    }

    write(buffer) {
        buffer.writeByte(this.kind);

        if (this.kind === RADIO_SOURCE_BLOCK && this.position) {
            buffer.writeInt(this.position.x);
            buffer.writeVarInt(this.position.y);
            buffer.writeInt(this.position.z);
        }

        buffer.writeString(this.station);
    }
}
