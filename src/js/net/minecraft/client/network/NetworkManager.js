import ByteBuf from "./util/ByteBuf.js";
import PacketRegistry from "./PacketRegistry.js";
import ProtocolState from "./ProtocolState.js";
import {require} from "./util/Require.js";
import MissingPackets from "../../util/MissingPackets.js";
import InventoryBasic from "../inventory/inventory/InventoryBasic.js";
import IsomorphicWebSocket from "../../util/IsomorphicWebSocket.js";
import CreeperEntity from "../entity/CreeperEntity.js";
import PigEntity from "../entity/PigEntity.js";
import CowEntity from "../entity/CowEntity.js";
import ChickenEntity from "../entity/ChickenEntity.js";
import { canAcceptAnimalSpawn } from "../world/AnimalPopulation.js";
import RagdollEntity from "../entity/RagdollEntity.js";
import ContraptionEntity from "../entity/ContraptionEntity.js";
import MinecartEntity from "../entity/MinecartEntity.js";
import JsonMultiplayer from "./JsonMultiplayer.js";
import { parseTerrainDescriptor, queueTerrain, clearQueuedTerrain } from "../world/generator/JsonTerrain.js";

export default class NetworkManager {

    static DEBUG = false;
    static MAX_COMPRESSION = 2097152;

    static PROTOCOL_BINARY = "binary";
    static PROTOCOL_JSON = "json";

    constructor(minecraft) {
        this.minecraft = minecraft;
        this.socket = null;
        this.connected = false;
        this.networkHandler = null;

        this.registry = new PacketRegistry();
        this.protocolState = ProtocolState.HANDSHAKE;
        this.protocol = NetworkManager.PROTOCOL_BINARY;

        this.queue = [];

        this.pako = require("pako");
        this.compressionThreshold = 0;

        this.carryBuffer = [];

        this.pendingInventory = null;
        this.pendingHealth = null;
        this.pendingGamemode = null;

        this._serverModsPromise = null;

        this.lastMovementPacketTime = 0;
        this.movementThrottleCooldown = 50; 
    }

    setNetworkHandler(networkHandler) {
        this.networkHandler = networkHandler;
    }

    connect(address, port, proxy, protocol) {
        this.protocol = protocol === NetworkManager.PROTOCOL_JSON
            ? NetworkManager.PROTOCOL_JSON
            : NetworkManager.PROTOCOL_BINARY;

        let wsUrl;
        if (typeof address === 'string' && address.startsWith('tunnel://')) {
            wsUrl = address;
            proxy = null;
        } else {
            wsUrl = proxy ? proxy.url : `ws://${address}:${port}`;
        }

        this.address = address;
        this.port = port;
        this.useProxy = !!proxy;
        this.isTunnel = typeof address === 'string' && address.startsWith('tunnel://');
        this.tunnelServerUrl = this.isTunnel
            ? (this.minecraft?.settings?.tunnelServer || null)
            : null;
        this._protocolFallbacks = [];

        if (wsUrl.startsWith('ws://')) {
            this._protocolFallbacks.push(wsUrl.replace('ws://', 'wss://'));
            this._protocolFallbacks.push(wsUrl);
        } else {
            this._protocolFallbacks.push(wsUrl);
        }

        this._connectNext();
    }

    isJsonProtocol() {
        return this.protocol === NetworkManager.PROTOCOL_JSON;
    }

    _connectNext() {
        const url = this._protocolFallbacks.shift();
        if (!url) {
            if (!this.connected) {
                this._onClose({ wasClean: false, code: 1006, reason: 'All connection attempts failed' });
            }
            return;
        }

        const socket = new IsomorphicWebSocket(url, {
            tunnelServerUrl: this.tunnelServerUrl
        });
        socket.binaryType = "arraybuffer";
        this.socket = socket;

        socket.onopen = e => {
            if (socket !== this.socket) return;
            this._protocolFallbacks = [];
            this._onOpen(e);
        };

        socket.onclose = e => {
            if (socket !== this.socket) return;
            if (!this.connected && this._protocolFallbacks.length > 0) {
                this._connectNext();
            } else {
                this._onClose(e);
            }
        };

        socket.onmessage = e => {
            if (socket !== this.socket) return;
            this._onMessage(e);
        };

        socket.onerror = () => {};
    }

    _onOpen() {
        this.connected = true;

        // Announce that this client can generate flat/normal terrain itself.
        // The server only acts on it after login, so sending it first is enough.
        // A proxied connection speaks the proxy's framing, so it keeps receiving
        // chunks as usual.
        if (!this.useProxy) {
            this.sendJson({ type: 'clientCapabilities', clientWorldGen: true });
        }

        if (this.useProxy) {
            this.sendProxyPacket(0, {
                "host": this.address,
                "port": this.port,
            });
        }

        this.networkHandler.onConnect();
        this.flushPacketQueue();
    }

    sendProxyPacket(id, payload) {
        let object = {
            "id": id,
            "payload": payload
        };
        this.socket.send(JSON.stringify(object));
    }

    sendPacket(packet) {
        if (this.connected) {
            this._sendPacketImmediately(packet);
        } else {
            this.queue.push(packet);
        }
    }

    sendJson(payload) {
        if (this.connected && this.socket && this.socket.readyState === 1) {
            this.socket.send(JSON.stringify(payload));
        }
    }

    _sendPacketImmediately(packet) {
        const packetName = packet.constructor.name;
        if (packetName === 'ClientPlayerPositionPacket' || 
            packetName === 'ClientPlayerLookPacket' || 
            packetName === 'ClientPlayerPosLookPacket' ||
            packetName === 'ClientPlayerMovementPacket') {
            
            let now = Date.now();
            if (now - this.lastMovementPacketTime < this.movementThrottleCooldown) {
                return; 
            }
            this.lastMovementPacketTime = now;
        }

        let packetState = this.registry.getPacketState(packet);
        if (packetState !== this.protocolState) {
            if (packetState === null) {
                console.error("[Network] Tried to send unknown packet: " + packet.constructor.name);
                return;
            }

            this.setState(packetState);
        }

        if (this.isJsonProtocol()) {
            const message = JsonMultiplayer.encode(packet);
            if (message === null) {
                if (NetworkManager.DEBUG) {
                    console.log("[Network] [OUT] QuickJSON does not support " + packet.constructor.name);
                }
                return;
            }

            if (this.socket && this.socket.readyState === 1) {
                this.socket.send(JSON.stringify(message));
            }
            return;
        }

        let buffer = new ByteBuf();
        buffer.writeByte(this.registry.getClientBoundPacketId(this.protocolState, packet));
        packet.write(buffer);
        buffer.setPosition(0);

        if (this.compressionThreshold !== 0) {
            let length = buffer.length();
            if (length > this.compressionThreshold) {
                let compressed = this.pako.deflate(buffer.getArray(), {
                    chunkSize: 8192
                });

                buffer = new ByteBuf();
                buffer.writeVarInt(length);
                buffer.write(compressed);
            } else {
                let copy = buffer.getArray();
                buffer = new ByteBuf();
                buffer.writeVarInt(0);
                buffer.write(copy);
            }
            buffer.setPosition(0);
        }

        let wrapper = new ByteBuf();
        wrapper.writeVarInt(buffer.length());
        wrapper.write(buffer.getArray());

        if (this.isEncrypted) {
            wrapper = new ByteBuf(this.encryption.encrypt(wrapper.getArray()));
        }

        this.socket.send(wrapper.getArray());

        if (NetworkManager.DEBUG) {
            console.log("[Network] [OUT] " + packet.constructor.name);
        }
    }

    _onJsonMessage(message) {
        try {
            const payload = JSON.parse(message);
            if (!payload || typeof payload !== 'object') {
                return;
            }

            this.minecraft?.modLoader?.handleNetworkMessage(payload, this);

            if (payload.type === 'ping') {
                this.sendJson({ type: 'pong', id: payload.id });
            } else if (payload.type === 'serverRules') {
                if (this.minecraft) {
                    this.minecraft.serverRules = {
                        allowTNT: payload.allowTNT !== false,
                        allowLiquidFlow: payload.allowLiquidFlow !== false
                    };
                }
            } else if (payload.type === 'serverMods') {
                const modLoader = this.minecraft?.modLoader;
                const mods = Array.isArray(payload.mods) ? payload.mods : [];
                if (modLoader && typeof modLoader.loadServerMods === 'function') {
                    const pending = modLoader.loadServerMods(mods);
                    this._serverModsPromise = pending;

                    const finish = () => {
                        if (this._serverModsPromise !== pending) return;
                        this._serverModsPromise = null;
                        if (mods.length > 0) {
                            this.minecraft?.setLoadingStatus?.("Building terrain...");
                        }
                    };

                    pending.then(finish, (err) => {
                        console.error('[Network] Failed to load server mods:', err);
                        finish();
                    });
                }
            } else if (payload.type === 'terrain') {
                // The server lets this client generate the world; build terrain
                // locally from the descriptor instead of waiting for chunks.
                const descriptor = parseTerrainDescriptor(payload);
                if (descriptor !== null) {
                    queueTerrain(this.minecraft ? this.minecraft.world : null, descriptor);
                }
            } else if (payload.type === 'cape:state') {
                this.minecraft?.capeManager?.handleState(payload.username, payload.cape);
            } else if (payload.type === 'seat:state') {
                // Another client owns that player's seat, so all this client does
                // is draw them sitting where their report says.
                const entity = this.minecraft?.world?.getEntityById?.(payload.eid);
                if (entity && entity !== this.minecraft.player
                    && typeof entity.applyRemoteSeat === 'function') {
                    entity.applyRemoteSeat(payload.seat);
                }
            } else if (payload.type === 'blocking:state') {
                const entity = this.minecraft?.world?.getEntityById?.(payload.eid);
                if (entity && entity !== this.minecraft.player
                    && typeof entity.applyRemoteBlocking === 'function') {
                    entity.applyRemoteBlocking(payload.blocking === true);
                }
            } else if (payload.type === 'cctv:state') {
                this.minecraft?.cctvManager?.handleState(payload.camera);
            } else if (payload.type === 'dimension') {
                const world = this.minecraft?.world;
                const previousType = world ? world.worldType : null;
                if (world) {
                    // Paint is stored per dimension, so the meshes that are about
                    // to be rebuilt read the colors of the dimension entered.
                    world.dimension = payload.dimension ?? 0;
                    world.clearChunks();

                    const provider = typeof world.getChunkProvider === 'function' ? world.getChunkProvider() : null;
                    if (provider && typeof provider.clearTerrain === 'function') {
                        provider.clearTerrain();
                    }
                    clearQueuedTerrain();

                    if (payload.worldType) {
                        world.setWorldType(payload.worldType);
                    }
                }
                if (this.minecraft && typeof this.minecraft.showLoadingScreen === 'function') {
                    const label = (type) => type === 'hellish' ? 'Hell'
                        : type === 'bob' ? 'the Bob Dimension'
                        : 'the Overworld';
                    this.minecraft.showLoadingScreen(payload.dimension === 0
                        ? `Leaving ${label(previousType)}...`
                        : `Entering ${label(payload.worldType)}...`);
                }
            } else if (payload.type === 'playerState') {
                const player = this.minecraft?.player;
                if (player) {
                    this._applyPlayerState(player, payload);
                } else {
                    this.pendingPlayerState = payload;
                }
            } else if (payload.type === 'respawn') {
                // Leave the death camera and limp body before respawning.
                this.minecraft?.endPlayerRagdoll?.();
                const player = this.minecraft?.player;
                if (player) {
                    this._applyPlayerState(player, payload);
                } else {
                    this.pendingPlayerState = payload;
                }
                if (this.minecraft) {
                    this.minecraft.showLoadingScreen("Respawning...");
                }
            } else if (payload.type === 'placeRejected') {
                this.minecraft?.restoreRejectedPlacement?.(payload.x, payload.y, payload.z);
            } else if (payload.type === 'inventory') {
                const player = this.minecraft?.player;
                if (player) {
                    player.inventory.applyNetworkState(payload.inventory);
                } else {
                    this.pendingInventory = payload.inventory;
                }
            } else if (payload.type === 'blockInventories' && this.minecraft?.world) {
                const world = this.minecraft.world;
                if (!world.blockInventories) {
                    world.blockInventories = new Map();
                }

                for (const entry of Array.isArray(payload.inventories) ? payload.inventories : []) {
                    if (!entry || typeof entry !== 'object' || !entry.key) {
                        continue;
                    }
                    const inventory = new InventoryBasic(entry.state?.size || entry.inventory?.size || 27);
                    inventory.applyNetworkState(entry.state || entry.inventory);
                    world.blockInventories.set(entry.key, inventory);
                }
            } else if (payload.type === 'blockInventory' && this.minecraft?.world) {
                const world = this.minecraft.world;
                if (!world.blockInventories) {
                    world.blockInventories = new Map();
                }
                let inventory = world.blockInventories.get(payload.key);
                if (inventory?.applyNetworkState) {
                    inventory.applyNetworkState(payload.inventory);
                } else {
                    inventory = new InventoryBasic(payload.inventory?.size || 27);
                    inventory.applyNetworkState(payload.inventory);
                    world.blockInventories.set(payload.key, inventory);
                }
            } else if (payload.type === 'paintTints' && this.minecraft?.world) {
                const world = this.minecraft.world;
                for (const entry of Array.isArray(payload.tints) ? payload.tints : []) {
                    if (!entry || typeof entry !== 'object') {
                        continue;
                    }
                    world.setBlockTint(entry.x, entry.y, entry.z, entry.color, entry.dimension ?? 0);
                }
            } else if (payload.type === 'paint' && this.minecraft?.world) {
                this.minecraft.world.setBlockTint(payload.x, payload.y, payload.z, payload.color,
                    payload.dimension ?? 0);
            } else if (payload.type === 'ropes' && this.minecraft?.world) {
                this.minecraft.world.setRopes(payload.ropes);
            } else if (payload.type === 'rope:add' && this.minecraft?.world) {
                this.minecraft.world.addRope(payload.rope);
            } else if (payload.type === 'rope:remove' && this.minecraft?.world) {
                this.minecraft.world.removeRope(payload.id);
            } else if (payload.type === 'health') {
                const player = this.minecraft?.player;
                if (player) {
                    player.health = payload.health;
                } else {
                    this.pendingHealth = payload.health;
                }
            } else if (payload.type === 'gamemode') {
                const player = this.minecraft?.player;
                if (player) {
                    const gamemode = payload.gamemode;
                    player.creative = (gamemode === 1);
                    player.spectator = (gamemode === 3);
                    if (typeof payload.flying === 'boolean') {
                        player.flying = payload.flying;
                    } else if (gamemode === 0) {
                        player.flying = false;
                    } else if (gamemode === 1 || gamemode === 3) {
                        player.flying = true;
                    }
                } else {
                    this.pendingGamemode = payload;
                }
            } else if (payload.type === 'voice') {
                if (this.minecraft?.voiceChat) {
                    this.minecraft.voiceChat.handleRelayMessage(payload);
                }
            } else if (payload.type === 'hurt' && this.minecraft?.world) {
                const entity = this.minecraft.world.getEntityById(payload.eid);
                if (entity && entity.renderer) {
                    entity.renderer.hurtTimestamp = performance.now();
                    if (payload.damage) {
                        entity.damageEntity(payload.damage, payload.attacker, true, payload.fromX, payload.fromZ);
                    }
                    if (typeof entity.applyKnockback === 'function' && payload.fromX !== undefined && payload.fromZ !== undefined) {
                        entity.applyKnockback(payload.fromX, payload.fromZ, payload.knockback ?? 0.4);
                    }
                }
            } else if (payload.type === 'cart:state' || payload.type === 'cart:remove'
                || payload.type === 'cart:owner') {
                this._handleCartMessage(payload);
            } else if (payload.type === 'ragdoll:state' || payload.type === 'ragdoll:remove'
                || payload.type === 'ragdoll:owner') {
                this._handleRagdollMessage(payload);
            } else if (payload.type === 'contraption:state' || payload.type === 'contraption:pose'
                || payload.type === 'contraption:remove' || payload.type === 'contraption:control'
                || payload.type === 'contraption:cell') {
                this._handleContraptionMessage(payload);
            } else if (payload.type === 'spawnEntity' && this.minecraft?.world) {
                const world = this.minecraft.world;
                const entityType = payload.entityType;
                const x = payload.x;
                const y = payload.y;
                const z = payload.z;
                let entity = null;
                if (entityType === 'Creeper' || entityType === 'creeper') {
                    entity = new CreeperEntity(this.minecraft, world, -2, x, y, z);
                } else if (entityType === 'Pig' || entityType === 'pig') {
                    entity = new PigEntity(this.minecraft, world, -2, x, y, z);
                } else if (entityType === 'Cow' || entityType === 'cow') {
                    entity = new CowEntity(this.minecraft, world, -2, x, y, z);
                } else if (entityType === 'Chicken' || entityType === 'chicken') {
                    entity = new ChickenEntity(this.minecraft, world, -2, x, y, z);
                }
                if (entity !== null) {
                    // Natural herds are the server's decision, but a client that
                    // already holds a full one (restored from entities.bin, or
                    // bred with eggs) declines the extra body.
                    if (payload.natural === true
                        && (entityType === 'Cow' || entityType === 'cow'
                            || entityType === 'Pig' || entityType === 'pig'
                            || entityType === 'Chicken' || entityType === 'chicken')
                        && !canAcceptAnimalSpawn(world, x, z)) {
                        return;
                    }

                    if (payload.yaw) entity.rotationYaw = payload.yaw;
                    if (payload.pitch) entity.rotationPitch = payload.pitch;
                    world.addEntity(entity);
                }
            }
        } catch (error) {
            console.error("Failed to parse JSON network message", error);
        }
    }

    // Minecarts are simulated by the client that made them and reported ten
    // times a second, so every other client keeps a drawn-only copy.
    _handleCartMessage(payload) {
        const world = this.minecraft?.world;
        if (!world || !Array.isArray(world.entities)) {
            return;
        }

        const syncId = typeof payload.id === 'string' ? payload.id : '';
        if (syncId.length === 0 || syncId.length > 64) {
            return;
        }

        let cart = null;
        for (const entity of world.entities) {
            if (entity instanceof MinecartEntity && entity.syncId === syncId) {
                cart = entity;
                break;
            }
        }

        const dropLocalCopy = () => {
            if (cart === null) {
                return;
            }

            // Free anyone riding it here, then take it out of the world.
            cart.isDead = true;
            if (typeof cart.ejectPassenger === "function") {
                cart.ejectPassenger();
            }
            world.removeEntityById(cart.id);
        };

        if (payload.type === 'cart:remove') {
            dropLocalCopy();
            return;
        }

        if (payload.type === 'cart:owner') {
            if (cart === null) {
                return;
            }

            const localEid = this.minecraft?.serverEntityId;
            const owner = Number(payload.owner);
            if (typeof localEid === 'number' && owner === localEid) {
                cart.takeControl?.();
            } else {
                cart.releaseControl?.();
            }
            return;
        }

        // A cart belongs to the world its owner is in. Hearing about one from
        // another dimension just clears any stale copy left here.
        const cartDimension = Number(payload.dimension);
        if (Number.isFinite(cartDimension) && cartDimension !== (world.dimension ?? 0)) {
            dropLocalCopy();
            return;
        }

        if (cart === null) {
            cart = new MinecartEntity(
                this.minecraft, world, -2,
                Number(payload.x) || 0, Number(payload.y) || 0, Number(payload.z) || 0,
                Number(payload.yaw) || 0
            );
            cart.syncId = syncId;
            cart.remote = true;
            world.addEntity(cart);
        }

        if (!cart.remote) {
            return;
        }

        cart.applySyncState(payload);
    }

    // Ragdolls are simulated by exactly one client, which reports the pose five
    // times a second. Every other client replays that snapshot.
    _handleRagdollMessage(payload) {
        const world = this.minecraft?.world;
        if (!world || !Array.isArray(world.entities)) {
            return;
        }

        const syncId = typeof payload.id === 'string'
            ? payload.id
            : (typeof payload.id === 'number' ? String(payload.id) : '');
        if (syncId.length === 0 || syncId.length > 64) {
            return;
        }

        let ragdoll = null;
        for (const entity of world.entities) {
            if (entity instanceof RagdollEntity && entity.syncId === syncId) {
                ragdoll = entity;
                break;
            }
        }

        if (payload.type === 'ragdoll:remove') {
            if (ragdoll !== null) {
                world.removeEntityById(ragdoll.id);
            }
            return;
        }

        const localEid = this.minecraft?.serverEntityId;
        const mine = typeof localEid === 'number' && payload.owner === localEid;

        if (payload.type === 'ragdoll:owner') {
            if (ragdoll === null) {
                return;
            }

            ragdoll.ownerEid = payload.owner === null ? null : payload.owner;

            // The server moved the simulation to or away from this client, so
            // either start running the physics here or go back to replaying.
            if (mine) {
                ragdoll.adoptLocalSimulation();
            } else {
                ragdoll.releaseToReplay();
            }
            return;
        }

        if (ragdoll === null) {
            ragdoll = RagdollEntity.fromNetworkState(this.minecraft, world, payload);
            if (ragdoll === null) {
                return;
            }

            ragdoll.ownerEid = typeof payload.owner === 'number' ? payload.owner : null;
            world.addEntity(ragdoll);

            // A restored ragdoll can already be assigned to this client; it
            // keeps its saved pose and stays frozen until something touches it.
            if (mine) {
                ragdoll.adoptLocalSimulation();
            }
            return;
        }

        ragdoll.ownerEid = typeof payload.owner === 'number' ? payload.owner : ragdoll.ownerEid;

        // The sender's own copy comes back through the server; its local
        // simulation is always the authority, so ignore the echo.
        if (!ragdoll.remote) {
            return;
        }

        ragdoll.applyRemoteState(payload);
    }

    // Contraptions are simulated by one client, which reports their cells and
    // pose. Everything else replays that report, so every client sees the same
    // body and a saved world brings it back.
    _handleContraptionMessage(payload) {
        const world = this.minecraft?.world;
        if (!world || !Array.isArray(world.entities)) {
            return;
        }

        const syncId = typeof payload.id === 'string' ? payload.id : '';
        if (syncId.length === 0 || syncId.length > 64) {
            return;
        }

        let existing = null;
        for (const entity of world.entities) {
            if (entity instanceof ContraptionEntity && entity.syncId === syncId) {
                existing = entity;
                break;
            }
        }

        if (payload.type === 'contraption:remove') {
            if (existing !== null) {
                world.removeEntityById(existing.id);
            }
            return;
        }

        // Only the client that simulates the body can move it. Keys from a
        // player at the helm on another client arrive here and are applied to
        // the local body, which then reports the new pose as usual.
        if (payload.type === 'contraption:control') {
            if (existing !== null && !existing.remote) {
                existing.applyRemoteControl(payload);
            }
            return;
        }

        // A cell edit changes only the blocks, never who simulates the body, so
        // it is applied straight to the hull and leaves its pose alone.
        if (payload.type === 'contraption:cell') {
            if (existing !== null) {
                existing.applyCellEdits(payload.add, payload.remove);
            }
            return;
        }

        // The server names the client that simulates the body, so exactly one
        // client runs the physics and everybody else replays its reports.
        // Deciding that per client (the old way, from whether the body came out
        // of a save) let several clients simulate the same boat, and each of
        // them then ignored the others' reports: the boat stood still on every
        // screen but the driver's.
        const localEid = this.minecraft?.serverEntityId;
        const mine = typeof localEid === 'number'
            && typeof payload.owner === 'number'
            && payload.owner === localEid;

        // A moving body sends pose only reports between full ones; they move the
        // replay and carry anyone standing on it.
        if (payload.type === 'contraption:pose') {
            if (existing !== null && existing.remote) {
                existing.applyRemoteState(payload);
            }
            return;
        }

        // The client that simulates the body gets its own report echoed back;
        // its local copy is the authority. A block another player placed can
        // still arrive inside that report before its cell edit does, so those
        // cells are applied to the hull instead of rebuilding it.
        if (existing !== null && !existing.remote) {
            if (mine) {
                this._applyReportedCells(existing, payload);
                return;
            }

            // The simulation moved to another client. This copy would keep
            // running its own physics next to theirs, so drop it and follow the
            // report instead.
            world.removeEntityById(existing.id);
            existing = null;
        }

        if (existing !== null) {
            if (!mine) {
                // A replay follows the reported shape and pose in place, so the
                // hull (and whoever stands on it) never blinks out and back.
                this._applyReportedCells(existing, payload);
                existing.applyRemoteState(payload);
                return;
            }

            // Ownership moved to this client: the body has to start simulating
            // here, so it is built again as a local body instead of a replay.
            world.removeEntityById(existing.id);
            existing = null;
        }

        // A body this client has not seen yet.
        const contraption = ContraptionEntity.fromNetworkState(
            this.minecraft, world, payload, !mine
        );
        if (contraption === null) {
            return;
        }

        world.addEntity(contraption);
    }

    // The blocks a full report carries that this hull does not have yet (or has
    // in another state), written into it without reporting them back.
    _applyReportedCells(existing, payload) {
        if (!Array.isArray(existing.cells) || !Array.isArray(payload.cells)) {
            return;
        }

        const {add, remove} = ContraptionEntity.diffCells(existing.cells, payload.cells);
        existing.applyCellEdits(add, remove);
    }

    _applyPlayerState(player, state) {
        if (typeof state.x === 'number' && typeof state.y === 'number' && typeof state.z === 'number') {
            player.setPositionAndRotation(state.x, state.y, state.z, state.yaw, state.pitch);
            player.motionX = 0;
            player.motionY = 0;
            player.motionZ = 0;
            player.fallDistance = 0;
            if (typeof player.lastReportedX === 'number') {
                player.lastReportedX = state.x;
                player.lastReportedY = state.y;
                player.lastReportedZ = state.z;
                player.lastReportedYaw = state.yaw;
                player.lastReportedPitch = state.pitch;
                player.positionUpdateTicks = 0;
            }
        }

        if (typeof state.health === 'number') {
            player.health = state.health;
        }

        player.isDead = false;

        if (typeof state.gamemode === 'number') {
            const gamemode = state.gamemode;
            player.creative = (gamemode === 1);
            player.spectator = (gamemode === 3);
            if (typeof state.flying === 'boolean') {
                player.flying = state.flying;
            } else if (gamemode === 0) {
                player.flying = false;
            } else if (gamemode === 1 || gamemode === 3) {
                player.flying = true;
            }
        }
    }

    _onMessage(event) {
        if (this.isJsonProtocol()) {
            if (typeof event.data === 'string') {
                if (!JsonMultiplayer.handleMessage(event.data, this)) {
                    this._onJsonMessage(event.data);
                }
            }
            return;
        }

        if (typeof event.data === 'string') {
            this._onJsonMessage(event.data);
            return;
        }

        if (this._serverModsPromise) {
            const pending = this._serverModsPromise;
            const resume = () => {
                if (!this.connected) return;
                if (this._serverModsPromise && this._serverModsPromise !== pending) {
                    this._onMessage(event);
                    return;
                }
                if (this._serverModsPromise === pending) {
                    this._serverModsPromise = null;
                }
                this._onMessage(event);
            };
            pending.then(resume, resume);
            return;
        }

        try {
            let data = new Uint8Array(event.data);

            if (this.isEncrypted) {
                data = this.decryption.decrypt(data);
            }

            let bufferIn = new ByteBuf(new Int8Array([]));
            bufferIn.write(this.carryBuffer);
            bufferIn.write(data);
            bufferIn.setPosition(0);
            this.carryBuffer = [];
            while (bufferIn.readableBytes() > 0) {
                let three = [0, 0, 0];
                let start = bufferIn.getPosition();
                for (let i = 0; i < three.length; i++) {
                    three[i] = bufferIn.readByte();
                    if (three[i] >= 0) {
                        let length = new ByteBuf(three).readVarInt();
                        if (length === 0) {
                            throw new Error("Empty Packet!");
                        }

                        if (bufferIn.readableBytes() < length) {
                            bufferIn.setPosition(start);
                            this.carryBuffer = bufferIn.getSlicedArray();
                            return;
                        } else {
                            this.handlePacket(new ByteBuf(bufferIn.getSlicedArray(length)));
                            bufferIn.skipBytes(length);
                        }
                        break;
                    }
                }
            }
        } catch (e) {
            console.error(e);
            console.log(e.stack);
        }
    }

    handlePacket(buffer) {
        if (this.compressionThreshold !== 0) {
            let uncompressedLength = buffer.readVarInt();

            if (uncompressedLength !== 0) {
                if (uncompressedLength < this.compressionThreshold) {
                    throw new Error("Badly compressed packet - size of " + uncompressedLength + " is below server threshold of " + this.compressionThreshold);
                }
                if (uncompressedLength > NetworkManager.MAX_COMPRESSION) {
                    throw new Error("Badly compressed packet - size of " + uncompressedLength + " is larger than protocol maximum of " + NetworkManager.MAX_COMPRESSION);
                }

                buffer = new ByteBuf(this.pako.inflate(new Uint8Array(buffer.getSlicedArray()), {
                    chunkSize: 8192
                }));

                if (buffer.length() !== uncompressedLength) {
                    throw new Error("Badly compressed packet - decompressed size of " + buffer.length() + " is not equal to original size of " + uncompressedLength);
                }
            }
        }

        let packetId = buffer.readByte();
        let clazz = this.registry.getServerBoundById(this.protocolState, packetId);
        if (clazz === null) {
            if (NetworkManager.DEBUG) {
                console.log("[Network] [IN] Unknown packet id: " + packetId + " (0x" + packetId.toString(16) + ") (" + new MissingPackets().get(packetId) + ")");
            }
            return;
        } else {
            if (NetworkManager.DEBUG) {
                console.log("[Network] [IN] " + clazz.name);
            }
        }

        let packet = new clazz;
        packet.read(buffer, buffer.length);
        packet.handle(this.networkHandler);
    }

    _onError(event) {
        console.error("[Network] Error: " + event.data);
    }

    /** Human readable reason for a closed connection, for the disconnect screen. */
    _disconnectReason(event) {
        const reason = event && typeof event.reason === 'string' ? event.reason.trim() : '';
        if (reason.length > 0) {
            return reason;
        }

        if (this.isTunnel) {
            return event && event.code === 1003
                ? "Tunnel not found or expired"
                : "Could not reach the tunnel server";
        }

        return "Disconnected from server";
    }

    _onClose(event) {
        const reason = this._disconnectReason(event);
        const wasConnected = this.connected;

        this.connected = false;

        // Also report closes that happen before login finishes (a failed
        // tunnel join, a refused server, a dead proxy). Without this the
        // player was left staring at "Connecting to server..." forever.
        if (!this.closedIntentionally) {
            this.networkHandler?.onDisconnect?.(reason, wasConnected);
        }

        this.minecraft?.capeManager?.reset();

        if (this.minecraft?.voiceChat) {
            this.minecraft.voiceChat.reset();
        }
    }

    close() {
        this.connected = false;
        this.closedIntentionally = true;

        if (this.minecraft?.voiceChat) {
            this.minecraft.voiceChat.reset();
        }

        if (this.socket !== null) {
            this.socket.close();
        }
        if (this.networkHandler !== null) {
            this.networkHandler.onDisconnect();
        }
    }

    isConnected() {
        return this.connected;
    }

    flushPacketQueue() {
        this.queue.forEach(packet => this.sendPacket(packet));
        this.queue = [];
    }

    enableEncryption(secretKey) {
        this.isEncrypted = true;
        this.decryption = new (require("aesjs").ModeOfOperation).cfb(secretKey, secretKey, 1);
        this.encryption = new (require("aesjs").ModeOfOperation).cfb(secretKey, secretKey, 1);
    }

    setState(packetState) {
        console.log("[Network] Switching protocol state from " + this.protocolState.getName() + " to " + packetState.getName());
        this.protocolState = packetState;
    }

    getState() {
        return this.protocolState;
    }

    setCompressionThreshold(threshold) {
        console.log("[Network] Set compression threshold to " + threshold);

        if (threshold >= 0) {
            this.compressionThreshold = threshold;
        } else {
            this.compressionThreshold = 0;
        }
    }
}
