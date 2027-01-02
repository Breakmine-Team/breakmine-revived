import Packet from "../../../Packet.js";

function packVelocity(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.max(-32768, Math.min(32767, Math.round(number * 8000)));
}

export default class ClientDropItemPacket extends Packet {

    constructor(blockId, x, y, z, hasPickupDelay = false, velocityX = 0, velocityY = 0, velocityZ = 0) {
        super();
        this.blockId = blockId;
        this.x = x;
        this.y = y;
        this.z = z;
        this.hasPickupDelay = hasPickupDelay;
        this.velocityX = velocityX;
        this.velocityY = velocityY;
        this.velocityZ = velocityZ;
    }

    write(buffer) {
        buffer.writeShort(this.blockId);
        buffer.writeInt(this.x);
        buffer.writeInt(this.y);
        buffer.writeInt(this.z);
        buffer.writeByte(this.hasPickupDelay ? 1 : 0);
        buffer.writeShort(packVelocity(this.velocityX));
        buffer.writeShort(packVelocity(this.velocityY));
        buffer.writeShort(packVelocity(this.velocityZ));
    }
}
