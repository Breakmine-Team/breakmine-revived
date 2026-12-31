import ProtocolState from "./ProtocolState.js";
import HandshakePacket from "./packet/handshake/client/HandshakePacket.js";
import StatusQueryPacket from "./packet/status/client/StatusQueryPacket.js";
import LoginStartPacket from "./packet/login/client/LoginStartPacket.js";
import StatusResponsePacket from "./packet/status/server/StatusResponsePacket.js";
import EncryptionRequestPacket from "./packet/login/server/EncryptionRequestPacket.js";
import EncryptionResponsePacket from "./packet/login/client/EncryptionResponsePacket.js";
import LoginDisconnectPacket from "./packet/login/server/LoginDisconnectPacket.js";
import LoginSuccessPacket from "./packet/login/server/LoginSuccessPacket.js";
import EnableCompressionPacket from "./packet/login/server/EnableCompressionPacket.js";
import ServerKeepAlivePacket from "./packet/play/server/ServerKeepAlivePacket.js";
import ServerJoinGamePacket from "./packet/play/server/ServerJoinGamePacket.js";
import ClientKeepAlivePacket from "./packet/play/client/ClientKeepAlivePacket.js";
import ClientChatPacket from "./packet/play/client/ClientChatPacket.js";
import ClientPlayerMovementPacket from "./packet/play/client/ClientPlayerMovementPacket.js";
import ClientPlayerRotationPacket from "./packet/play/client/ClientPlayerRotationPacket.js";
import ClientPlayerPositionPacket from "./packet/play/client/ClientPlayerPositionPacket.js";
import ClientPlayerPositionRotationPacket from "./packet/play/client/ClientPlayerPositionRotationPacket.js";
import ClientPlayerBlockPlacementPacket from "./packet/play/client/ClientPlayerBlockPlacementPacket.js";
import ClientPlayerDiggingPacket from "./packet/play/client/ClientPlayerDiggingPacket.js";
import ClientDropItemPacket from "./packet/play/client/ClientDropItemPacket.js";
import ClientPickupItemPacket from "./packet/play/client/ClientPickupItemPacket.js";
import ServerChunkDataPacket from "./packet/play/server/ServerChunkDataPacket.js";
import ServerMultiChunkDataPacket from "./packet/play/server/ServerMultiChunkDataPacket.js";
import ServerBlockChangePacket from "./packet/play/server/ServerBlockChangePacket.js";
import ServerBlockEffectPacket from "./packet/play/server/ServerBlockEffectPacket.js";
import ServerChatPacket from "./packet/play/server/ServerChatPacket.js";
import ServerDisconnectPacket from "./packet/play/server/ServerDisconnectPacket.js";
import ServerPlayerPositionRotationPacket from "./packet/play/server/ServerPlayerPositionRotationPacket.js";
import ServerPlayerListEntryPacket from "./packet/play/server/ServerPlayerListEntryPacket.js";
import ServerPlayerListDataPacket from "./packet/play/server/ServerPlayerListDataPacket.js";
import ServerSpawnPlayerPacket from "./packet/play/server/ServerSpawnPlayerPacket.js";
import ServerEntityPositionRotationPacket from "./packet/play/server/ServerEntityPositionRotationPacket.js";
import ServerEntityMovementPacket from "./packet/play/server/ServerEntityMovementPacket.js";
import ServerEntityRotationPacket from "./packet/play/server/ServerEntityRotationPacket.js";
import ServerEntityPositionPacket from "./packet/play/server/ServerEntityPositionPacket.js";
import ServerEntityTeleportPacket from "./packet/play/server/ServerEntityTeleportPacket.js";
import ServerDestroyEntitiesPacket from "./packet/play/server/ServerDestroyEntitiesPacket.js";
import ServerEntityHeadLookPacket from "./packet/play/server/ServerEntityHeadLookPacket.js";
import ClientPlayerStatePacket from "./packet/play/client/ClientPlayerStatePacket.js";
import ClientSwingArmPacket from "./packet/play/client/ClientSwingArmPacket.js";
import ServerAnimationPacket from "./packet/play/server/ServerAnimationPacket.js";
import ServerEntityMetadataPacket from "./packet/play/server/ServerEntityMetadataPacket.js";
import ServerEntityEquipmentPacket from "./packet/play/server/ServerEntityEquipmentPacket.js";
import ServerConfirmTransactionPacket from "./packet/play/server/ServerConfirmTransactionPacket.js";
import ServerSpawnPositionPacket from "./packet/play/server/ServerSpawnPositionPacket.js";
import ClientConfirmTransactionPacket from "./packet/play/client/ClientConfirmTransactionPacket.js";
import ServerResetWorldPacket from "./packet/play/server/ServerResetWorldPacket.js";
import ServerTimeUpdatePacket from "./packet/play/server/ServerTimeUpdatePacket.js";
import ServerWeatherUpdatePacket from "./packet/play/server/ServerWeatherUpdatePacket.js";
import ServerSpawnObjectPacket from "./packet/play/server/ServerSpawnObjectPacket.js";
import ClientUpdateSignTextPacket from "./packet/play/client/ClientUpdateSignTextPacket.js";
import ClientModListPacket from "./packet/play/client/ClientModListPacket.js";
import ServerUpdateSignTextPacket from "./packet/play/server/ServerUpdateSignTextPacket.js";
import ServerOffGridStatePacket from "./packet/play/server/ServerOffGridStatePacket.js";
import ServerOffGridUpdatePacket from "./packet/play/server/ServerOffGridUpdatePacket.js";
import ClientOffGridRequestPacket from "./packet/play/client/ClientOffGridRequestPacket.js";
import ClientOffGridCellPacket from "./packet/play/client/ClientOffGridCellPacket.js";
import ClientOffGridBearingPacket from "./packet/play/client/ClientOffGridBearingPacket.js";
import ClientOffGridBearingCellPacket from "./packet/play/client/ClientOffGridBearingCellPacket.js";
import ClientRadioStatePacket from "./packet/play/client/ClientRadioStatePacket.js";
import ServerRadioStatePacket from "./packet/play/server/ServerRadioStatePacket.js";
import { RADIO_STATE_PACKET_ID, RADIO_UPDATE_PACKET_ID } from "../../util/RadioConstants.js";
import {
    OFF_GRID_BEARING_CELL_PACKET_ID,
    OFF_GRID_BEARING_PACKET_ID
} from "../../util/OffGridConstants.js";
import {
    OFF_GRID_CELL_PACKET_ID,
    OFF_GRID_REQUEST_PACKET_ID,
    OFF_GRID_STATE_PACKET_ID,
    OFF_GRID_UPDATE_PACKET_ID
} from "../../util/OffGridConstants.js";

export default class PacketRegistry {

    constructor() {
        this.packetsClient = [];
        this.packetsServer = [];

        this.registerClient(ProtocolState.HANDSHAKE, 0x00, HandshakePacket);

        this.registerClient(ProtocolState.STATUS, 0x00, StatusQueryPacket);
        this.registerServer(ProtocolState.STATUS, 0x00, StatusResponsePacket);

        this.registerServer(ProtocolState.LOGIN, 0x00, LoginDisconnectPacket);
        this.registerServer(ProtocolState.LOGIN, 0x01, EncryptionRequestPacket);
        this.registerServer(ProtocolState.LOGIN, 0x02, LoginSuccessPacket);
        this.registerServer(ProtocolState.LOGIN, 0x03, EnableCompressionPacket);

        this.registerClient(ProtocolState.LOGIN, 0x00, LoginStartPacket);
        this.registerClient(ProtocolState.LOGIN, 0x01, EncryptionResponsePacket);

        this.registerServer(ProtocolState.PLAY, 0x00, ServerKeepAlivePacket);
        this.registerServer(ProtocolState.PLAY, 0x01, ServerJoinGamePacket);
        this.registerServer(ProtocolState.PLAY, 0x02, ServerChatPacket);
        this.registerServer(ProtocolState.PLAY, 0x03, ServerTimeUpdatePacket);
        this.registerServer(ProtocolState.PLAY, 0x04, ServerEntityEquipmentPacket);
        this.registerServer(ProtocolState.PLAY, 0x4A, ServerWeatherUpdatePacket);
        this.registerServer(ProtocolState.PLAY, 0x05, ServerSpawnPositionPacket);
        this.registerServer(ProtocolState.PLAY, 0x08, ServerPlayerPositionRotationPacket);
        this.registerServer(ProtocolState.PLAY, 0x0B, ServerAnimationPacket);
        this.registerServer(ProtocolState.PLAY, 0x0C, ServerSpawnPlayerPacket);
        this.registerServer(ProtocolState.PLAY, 0x0E, ServerSpawnObjectPacket);
        this.registerServer(ProtocolState.PLAY, 0x13, ServerDestroyEntitiesPacket);
        this.registerServer(ProtocolState.PLAY, 0x14, ServerEntityMovementPacket);
        this.registerServer(ProtocolState.PLAY, 0x15, ServerEntityPositionPacket);
        this.registerServer(ProtocolState.PLAY, 0x16, ServerEntityRotationPacket);
        this.registerServer(ProtocolState.PLAY, 0x17, ServerEntityPositionRotationPacket);
        this.registerServer(ProtocolState.PLAY, 0x18, ServerEntityTeleportPacket);
        this.registerServer(ProtocolState.PLAY, 0x19, ServerEntityHeadLookPacket);
        this.registerServer(ProtocolState.PLAY, 0x1C, ServerEntityMetadataPacket);
        this.registerServer(ProtocolState.PLAY, 0x21, ServerChunkDataPacket);
        this.registerServer(ProtocolState.PLAY, 0x23, ServerBlockChangePacket);
        this.registerServer(ProtocolState.PLAY, 0x24, ServerBlockEffectPacket);
        this.registerServer(ProtocolState.PLAY, 0x26, ServerMultiChunkDataPacket);
        this.registerServer(ProtocolState.PLAY, 0x32, ServerConfirmTransactionPacket);
        this.registerServer(ProtocolState.PLAY, 0x38, ServerPlayerListEntryPacket);
        this.registerServer(ProtocolState.PLAY, 0x40, ServerDisconnectPacket);
        this.registerServer(ProtocolState.PLAY, 0x47, ServerPlayerListDataPacket);
        this.registerServer(ProtocolState.PLAY, 0x48, ServerResetWorldPacket);
        this.registerServer(ProtocolState.PLAY, 0x49, ServerUpdateSignTextPacket);
        this.registerServer(ProtocolState.PLAY, RADIO_STATE_PACKET_ID, ServerRadioStatePacket);
        this.registerServer(ProtocolState.PLAY, OFF_GRID_STATE_PACKET_ID, ServerOffGridStatePacket);
        this.registerServer(ProtocolState.PLAY, OFF_GRID_UPDATE_PACKET_ID, ServerOffGridUpdatePacket);

        this.registerClient(ProtocolState.PLAY, 0x00, ClientKeepAlivePacket);
        this.registerClient(ProtocolState.PLAY, 0x01, ClientChatPacket);
        this.registerClient(ProtocolState.PLAY, 0x03, ClientPlayerMovementPacket);
        this.registerClient(ProtocolState.PLAY, 0x04, ClientPlayerPositionPacket);
        this.registerClient(ProtocolState.PLAY, 0x05, ClientPlayerRotationPacket);
        this.registerClient(ProtocolState.PLAY, 0x06, ClientPlayerPositionRotationPacket);
        this.registerClient(ProtocolState.PLAY, 0x0A, ClientSwingArmPacket);
        this.registerClient(ProtocolState.PLAY, 0x0B, ClientPlayerStatePacket);
        this.registerClient(ProtocolState.PLAY, 0x0F, ClientConfirmTransactionPacket);
        this.registerClient(ProtocolState.PLAY, 0x07, ClientPlayerDiggingPacket);
        this.registerClient(ProtocolState.PLAY, 0x08, ClientPlayerBlockPlacementPacket);
        this.registerClient(ProtocolState.PLAY, 0x09, ClientDropItemPacket);
        this.registerClient(ProtocolState.PLAY, 0x0E, ClientUpdateSignTextPacket);
        this.registerClient(ProtocolState.PLAY, 0x0D, ClientPickupItemPacket);
        this.registerClient(ProtocolState.PLAY, 0x1F, ClientModListPacket);
        this.registerClient(ProtocolState.PLAY, RADIO_UPDATE_PACKET_ID, ClientRadioStatePacket);
        this.registerClient(ProtocolState.PLAY, OFF_GRID_REQUEST_PACKET_ID, ClientOffGridRequestPacket);
        this.registerClient(ProtocolState.PLAY, OFF_GRID_CELL_PACKET_ID, ClientOffGridCellPacket);
        this.registerClient(ProtocolState.PLAY, OFF_GRID_BEARING_PACKET_ID, ClientOffGridBearingPacket);
        this.registerClient(ProtocolState.PLAY, OFF_GRID_BEARING_CELL_PACKET_ID, ClientOffGridBearingCellPacket);
    }

    registerClient(state, id, packet) {
        this._register(this.packetsClient, state, id, packet);
    }

    registerServer(state, id, packet) {
        this._register(this.packetsServer, state, id, packet);
    }

    _register(registry, state, id, packet) {
        if (typeof registry[state.getId()] === "undefined") {
            registry[state.getId()] = [];
        }
        registry[state.getId()][id] = packet;
    }

    getServerBoundById(state, id) {
        if (typeof this.packetsServer[state.getId()][id] === "undefined") {
            return null;
        }
        return this.packetsServer[state.getId()][id];
    }

    getClientBoundById(state, id) {
        if (typeof this.packetsClient[state.getId()][id] === "undefined") {
            return null;
        }
        return this.packetsClient[state.getId()][id];
    }

    getClientBoundPacketId(state, packet) {
        for (let id in this.packetsClient[state.getId()]) {
            if (this.packetsClient[state.getId()][id] === packet.constructor) {
                return id;
            }
        }
        return null;
    }

    getServerBoundPacketId(state, packet) {
        for (let id in this.packetsServer[state]) {
            if (this.packetsServer[state.getId()][id] === packet.constructor) {
                return id;
            }
        }
        return null;
    }

    getPacketState(packet) {
        for (const [state, value] of Object.entries(this.packetsClient)) {
            for (let id in value) {
                if (value[id] === packet.constructor) {
                    return ProtocolState.fromId(parseInt(state));
                }
            }
        }
        for (const [state, value] of Object.entries(this.packetsServer)) {
            for (let id in value) {
                if (value[id] === packet.constructor) {
                    return ProtocolState.fromId(parseInt(state));
                }
            }
        }
        return null;
    }
}