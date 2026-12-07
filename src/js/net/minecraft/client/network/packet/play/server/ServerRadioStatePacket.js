import Packet from "../../../Packet.js";
import {
    RADIO_MAX_STATION_LENGTH,
    RADIO_SOURCE_BLOCK
} from "../../../../../util/RadioConstants.js";

// Tells clients that a radio was tuned to a station (empty station = off).
// Portable radios are identified by the player entity carrying them, placed
// radios by their block position.
export default class ServerRadioStatePacket extends Packet {

    constructor() {
        super();
        this.kind = 0;
        this.entityId = -1;
        this.position = null;
        this.station = "";
    }

    read(buffer) {
        this.kind = buffer.readUnsignedByte();
        this.entityId = -1;
        this.position = null;

        if (this.kind === RADIO_SOURCE_BLOCK) {
            this.position = {
                x: buffer.readInt(),
                y: buffer.readVarInt(),
                z: buffer.readInt()
            };
        } else {
            this.entityId = buffer.readVarInt();
        }

        this.station = buffer.readString(RADIO_MAX_STATION_LENGTH);
    }

    handle(handler) {
        handler.handleRadioState(this);
    }

    getKind() {
        return this.kind;
    }

    getEntityId() {
        return this.entityId;
    }

    getPosition() {
        return this.position;
    }

    getStation() {
        return this.station;
    }
}
