import PacketHandler from "./PacketHandler.js";
import GuiDisconnected from "../../gui/screens/GuiDisconnected.js";
import WorldClient from "../../world/WorldClient.js";
import ClientKeepAlivePacket from "../packet/play/client/ClientKeepAlivePacket.js";
import PlayerControllerMultiplayer from "../controller/PlayerControllerMultiplayer.js";
import ClientPlayerPositionRotationPacket from "../packet/play/client/ClientPlayerPositionRotationPacket.js";
import PlayerEntity from "../../entity/PlayerEntity.js";
import ServerAnimationPacket from "../packet/play/server/ServerAnimationPacket.js";
import ServerBlockEffectPacket from "../packet/play/server/ServerBlockEffectPacket.js";
import ClientConfirmTransactionPacket from "../packet/play/client/ClientConfirmTransactionPacket.js";
import ClientOffGridRequestPacket from "../packet/play/client/ClientOffGridRequestPacket.js";
import { applyOffGridState, applyOffGridUpdate } from "../../render/OffGridClientSync.js";
import ItemEntity from "../../entity/ItemEntity.js";
import ItemStack from "../../item/ItemStack.js";
import Block from "../../world/block/Block.js";
import BlockRenderType from "../../../util/BlockRenderType.js";
import BlockRadio from "../../world/block/type/BlockRadio.js";
import { RADIO_SOURCE_BLOCK } from "../../../util/RadioConstants.js";

export default class NetworkPlayHandler extends PacketHandler {

    constructor(networkManager, profile) {
        super();

        this.minecraft = networkManager.minecraft;
        this.networkManager = networkManager;
        this.profile = profile;

        this.playerInfoMap = new Map();
        this.pendingBlockMoves = new Map();
    }

    handleKeepAlive(packet) {
        this.networkManager.sendPacket(new ClientKeepAlivePacket(packet.getId()));
    }

    handleJoinGame(packet) {
        this.minecraft.playerController = new PlayerControllerMultiplayer(this.minecraft, this, packet.entityId);
        this.minecraft.serverEntityId = packet.entityId;
        let world = new WorldClient(this.minecraft);
        world.setWorldType(packet.worldType);
        world.dimension = packet.dimension ?? 0;
        this.minecraft.worldLoadPromise = this.minecraft.loadWorld(world);
        this.minecraft.ingameOverlay.chatOverlay.clearChat();

        this.networkManager.sendPacket(new ClientOffGridRequestPacket());

        // The server keeps ragdoll and contraption poses and hands them out on
        // request, so ask once the world exists and this client can build the
        // bodies.
        Promise.resolve(this.minecraft.worldLoadPromise).then(() => {
            if (this.networkManager.isConnected()) {
                this.networkManager.sendJson({type: 'ragdoll:request'});
                this.networkManager.sendJson({type: 'contraption:request'});
                this.networkManager.sendJson({type: 'paint:request'});
                this.networkManager.sendJson({type: 'rope:request'});
                this.networkManager.sendJson({type: 'seat:request'});
                this.networkManager.sendJson({type: 'blocking:request'});
                this.networkManager.sendJson({type: 'cart:request'});
            }
        });

        this.minecraft.capeManager?.onJoin(this.networkManager);
        this.minecraft.cctvManager?.onJoin(this.networkManager);
    }

    handleServerChat(packet) {
        if (packet.getType() !== 2) {
            this.minecraft.ingameOverlay.chatOverlay.addMessage(packet.getMessage());
        }
    }

    handleServerSpawnPosition(packet) {
        const world = this.minecraft.world;
        world.spawnX = packet.getSpawnX();
        world.spawnY = packet.getSpawnY();
        world.spawnZ = packet.getSpawnZ();

        if (world.spawn) {
            world.spawn.x = world.spawnX;
            world.spawn.y = world.spawnY;
            world.spawn.z = world.spawnZ;
        }

        if (this.minecraft.player) {
            // Snap the previous position with it: ticks do not run while the
            // loading screen is up, so a plain setPosition would leave the
            // camera sweeping between the old spot and spawn until the first
            // tick after joining.
            const player = this.minecraft.player;
            player.setPositionAndRotation(
                world.spawnX, world.spawnY, world.spawnZ,
                player.rotationYaw, player.rotationPitch
            );
        }
    }

    handleServerPlayerListEntry(packet) {
        for (let entry of packet.getPlayers()) {
            if (!entry || !entry.profile) continue;
            
            let uuid = entry.profile.getId().toString();

            if (packet.getAction() === 4) { 
                this.playerInfoMap.delete(uuid);
            } else {
                if (packet.getAction() === 0) { 
                    this.playerInfoMap.set(uuid, entry);
                }

                let playerInfo = this.playerInfoMap.get(uuid);
                if (playerInfo !== null && typeof playerInfo !== "undefined") {
                    switch (packet.getAction()) {
                        case 0: 
                            playerInfo.gameType = entry.gameType;
                            playerInfo.ping = entry.ping;
                            break;
                        case 1: 
                            playerInfo.gameType = entry.gameType;
                            break;
                        case 2: 
                            playerInfo.ping = entry.ping;
                            break;
                        case 3: 
                            playerInfo.displayName = entry.displayName;
                            break;
                    }

                    if (packet.getAction() === 0 || packet.getAction() === 1) {
                        if (this.minecraft && this.minecraft.world) {
                            for (const e of this.minecraft.world.entities) {
                                if (e.uuid === uuid) {
                                    e.creative = (entry.gameType === 1);
                                    e.spectator = (entry.gameType === 3);
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }

        this.minecraft.ingameOverlay.playerListOverlay.setDirty();
    }

    handleServerPlayerListData(packet) {
        this.minecraft.ingameOverlay.playerListOverlay.setHeader(packet.getHeader());
        this.minecraft.ingameOverlay.playerListOverlay.setFooter(packet.getFooter());
    }

    handleResetWorld(packet) {
        this.minecraft.world.clearChunks();

        this.networkManager.sendPacket(new ClientOffGridRequestPacket());
    }

    handleTimeUpdate(packet) {
        this.minecraft.world.time = packet.getWorldTime();
    }

    handleWeatherUpdate(packet) {
        if (this.minecraft.world) {
            this.minecraft.world.setWeather(packet.getState());
        }
    }

    handleServerPlayerPositionRotation(packet) {
        let player = this.minecraft.player;
        if (!player) {
            return;
        }

        let x = packet.getX();
        let y = packet.getY();
        let z = packet.getZ();
        let yaw = packet.getYaw();
        let pitch = packet.getPitch();

        if (packet.hasFlag(0x01)) {
            x += player.x;
        } else {
            player.motionX = 0;
        }

        if (packet.hasFlag(0x02)) {
            y += player.y;
        } else {
            player.motionY = 0;
        }

        if (packet.hasFlag(0x04)) {
            z += player.z;
        } else {
            player.motionZ = 0;
        }

        if (packet.hasFlag(0x08)) {
            yaw += player.rotationYaw;
        }

        if (packet.hasFlag(0x10)) {
            pitch += player.rotationPitch;
        }

        player.setPositionAndRotation(x, y, z, yaw, pitch);
        this.networkManager.sendPacket(new ClientPlayerPositionRotationPacket(true, player.x, player.boundingBox.minY, player.z, player.rotationYaw, player.rotationPitch));
    }

    handleServerSpawnPlayer(packet) {
        let world = this.minecraft.world;
        let entity = new PlayerEntity(this.minecraft, world, packet.getEntityId());
        entity.inventory.setItemRenderer(this.minecraft.itemRenderer);

        entity.serverPositionX = packet.getX();
        entity.serverPositionY = packet.getY();
        entity.serverPositionZ = packet.getZ();

        let x = entity.serverPositionX / 32;
        let y = entity.serverPositionY / 32;
        let z = entity.serverPositionZ / 32;

        let yaw = packet.rotation ? packet.getYaw() * 360 / 256 : entity.rotationYaw;
        let pitch = packet.rotation ? packet.getPitch() * 360 / 256 : entity.rotationPitch;

        entity.setPosition(x, y, z);
        entity.setRotation(yaw, pitch);

        let uuid = packet.getUUID().toString();
        entity.uuid = uuid;

        let metaData = packet.getMetaData();
        if (metaData && metaData[2] && metaData[2].value) {
            entity.username = metaData[2].value;
        } else {
            let playerInfo = this.playerInfoMap.get(uuid);
            if (playerInfo && playerInfo.profile && playerInfo.profile.getUsername()) {
                entity.username = playerInfo.profile.getUsername();
            }
        }

        let playerInfo = this.playerInfoMap.get(uuid);
        if (playerInfo) {
            entity.creative = (playerInfo.gameType === 1);
            entity.spectator = (playerInfo.gameType === 3);
            if (entity.spectator) entity.flying = true;
        }

        world.addEntity(entity);
    }

    handleEntityMovement(packet) {
        let entity = this.minecraft.world.getEntityById(packet.getEntityId());
        if (entity !== null) {
            entity.serverPositionX += packet.getX();
            entity.serverPositionY += packet.getY();
            entity.serverPositionZ += packet.getZ();

            let x = entity.serverPositionX / 32;
            let y = entity.serverPositionY / 32;
            let z = entity.serverPositionZ / 32;

            let yaw = packet.rotation ? packet.getYaw() * 360 / 256 : entity.rotationYaw;
            let pitch = packet.rotation ? packet.getPitch() * 360 / 256 : entity.rotationPitch;

            entity.setTargetPositionAndRotation(x, y, z, yaw, pitch, 3);

            entity.onGround = packet.isOnGround();
        }
    }

    handleEntityTeleport(packet) {
        let entity = this.minecraft.world.getEntityById(packet.getEntityId());
        if (entity !== null) {
            entity.serverPositionX = packet.getX();
            entity.serverPositionY = packet.getY();
            entity.serverPositionZ = packet.getZ();

            let x = entity.serverPositionX / 32;
            let y = entity.serverPositionY / 32;
            let z = entity.serverPositionZ / 32;

            let yaw = packet.getYaw() * 360 / 256;
            let pitch = packet.getPitch() * 360 / 256;

            if (Math.abs(entity.x - x) < 0.03125 && Math.abs(entity.y - y) < 0.015625 && Math.abs(entity.z - z) < 0.03125) {
                entity.setTargetPositionAndRotation(entity.x, entity.y, entity.z, yaw, pitch, 3);
            } else {
                entity.setTargetPositionAndRotation(x, y, z, yaw, pitch, 3);
            }

            entity.onGround = packet.isOnGround();
        }
    }

    handleEntityMetadata(packet) {
        let entity = this.minecraft.world.getEntityById(packet.getEntityId());
        if (entity !== null) {
            entity.updateMetaData(packet.getMetaData());

            let metaData = packet.getMetaData();
            if (metaData && metaData[2] && metaData[2].value) {
                entity.username = metaData[2].value;
            }
        }
    }

    // Another player's held stack. Their remote entity keeps it in the slot it
    // is held in, so PlayerRenderer draws it like a local player's item.
    handleEntityEquipment(packet) {
        const entity = this.minecraft.world.getEntityById(packet.getEntityId());
        if (!entity || !entity.inventory || entity === this.minecraft.player) {
            return;
        }

        const slot = Math.max(0, Math.min(8, Math.floor(packet.getSlot())));
        const typeId = packet.getItemId() > 0 ? packet.getItemId() : 0;

        entity.inventory.selectedSlotIndex = slot;
        entity.inventory.items[slot] = new ItemStack(typeId, typeId ? Math.max(1, packet.getCount()) : 0);
    }

    handleEntityHeadLook(packet) {
        let entity = this.minecraft.world.getEntityById(packet.getEntityId());
        if (entity !== null) {
            entity.setRotationYawHead(packet.getHeadYaw() * 360 / 256);
        }
    }

    handleAnimation(packet) {
        let entity = this.minecraft.world.getEntityById(packet.getEntityId());
        if (entity !== null) {
            switch (packet.getAnimation()) {
                case ServerAnimationPacket.SWING_ARM:
                    entity.swingArm();
                    break;
            }
        }
    }

    // Another player broke or placed a block nearby: replay the local effects
    // (break particles / block sound) so their actions are visible to us.
    handleBlockEffect(packet) {
        const world = this.minecraft.world;
        const player = this.minecraft.player;
        if (!world || !player) return;

        const position = packet.getBlockPosition();
        const x = position.getX();
        const y = position.getY();
        const z = position.getZ();

        const dx = x + 0.5 - player.x;
        const dy = y + 0.5 - player.y;
        const dz = z + 0.5 - player.z;
        if (dx * dx + dy * dy + dz * dz > 64) return;

        const block = Block.getById(packet.getBlockId());
        if (!block || typeof block.getSound !== "function") return;

        const sound = block.getSound();
        const action = packet.getAction();
        if (action === ServerBlockEffectPacket.BREAK) {
            this.minecraft.soundManager.playSound(
                sound.getBreakSound(), x + 0.5, y + 0.5, z + 0.5, 1.0, sound.getPitch()
            );
            this.minecraft.particleRenderer.spawnBlockBreakParticle(world, x, y, z, null, block);
        } else if (action === ServerBlockEffectPacket.INTERACT) {
            // A door (or any block with a world sound) was used by someone
            // else. The block change already arrived, so the sound can be read
            // from the state the block ended up in.
            if (typeof block.getInteractSound === "function") {
                const interactSound = block.getInteractSound(world, x, y, z);
                if (interactSound) {
                    this.minecraft.soundManager.playSound(
                        interactSound, x + 0.5, y + 0.5, z + 0.5, 1.0, 1.0
                    );
                }
            }
        } else {
            this.minecraft.soundManager.playSound(
                sound.getStepSound(), x + 0.5, y + 0.5, z + 0.5, 1.0, sound.getPitch()
            );
        }
    }

    handleDestroyEntities(packet) {
        for (let entityId of packet.getEntityIds()) {
            this.minecraft.world.removeEntityById(entityId);
        }
    }

    handleServerSpawnObject(packet) {
        let world = this.minecraft.world;

        if (packet.getType() === 1) {
            let x = packet.getX() / 32;
            let y = packet.getY() / 32;
            let z = packet.getZ() / 32;
            let blockId = packet.getObjectData();

            let entity = new ItemEntity(this.minecraft, world, blockId, x, y, z);
            entity.id = packet.getEntityId();
            entity.hasPickupDelay = packet.getPickupDelay() === 1;
            world.addEntity(entity);
        }
    }

    handleConfirmTransaction(packet) {
        if (!packet.isAccepted()) {
            this.networkManager.sendPacket(new ClientConfirmTransactionPacket(packet.getWindowId(), packet.getActionId(), true));
        }
    }

    handleChunkData(packet) {
        let provider = this.minecraft.world.getChunkProvider();

        if (packet.isFullChunk()) {
            if (packet.getMask() === 0) {
                provider.unloadChunk(packet.getX(), packet.getZ());
                return;
            }

            if (typeof provider.fillChunkFromPacket === "function") {
                provider.fillChunkFromPacket(
                    packet.getX(), packet.getZ(), packet.getData(), packet.getMask()
                );
                return;
            }

            provider.loadChunk(packet.getX(), packet.getZ());
        }

        let chunk = this.minecraft.world.getChunkAt(packet.getX(), packet.getZ());
        chunk.fillChunk(packet.getData(), packet.getMask(), packet.isFullChunk());
    }

    handleMultiChunkData(packet) {
        for (let chunkData of packet.getChunkData()) {
            this.handleChunkData(chunkData);
        }
    }

    handleBlockChange(packet) {
        let position = packet.getBlockPosition();

        let blockState = packet.getBlockState();
        let typeId = blockState >> 4;
        let blockData = blockState & 0xF;

        // A tuned radio whose block was changed by something other than the
        // radio packet stops being a source.
        BlockRadio.blockSourceInvalidated(this.minecraft.world, position.getX(), position.getY(), position.getZ(), typeId);

        // A cell carried by an off-grid field owns that position; writing the
        // server's copy into the world would leave a hidden block behind that
        // still culls the faces of its neighbours.
        const world = this.minecraft.world;
        const field = world && typeof world.getOffGridFieldAt === "function"
            ? world.getOffGridFieldAt(position.getX(), position.getY(), position.getZ())
            : null;
        if (field) {
            // The field keeps the position either way: it is the owner of that
            // cell. Fields that simulate their own cells (contraptions) ignore
            // the server's stale copy instead of losing the cell.
            field.applyRemoteWrite(position.getX(), position.getY(), position.getZ(), typeId, blockData);
            return;
        }

        if (this.smoothBlockChange(position.getX(), position.getY(), position.getZ(), typeId)) {
            return;
        }

        let playerX = Math.floor(this.minecraft.player.x);
        let playerY = Math.floor(this.minecraft.player.y);
        let playerZ = Math.floor(this.minecraft.player.z);

        let dx = Math.abs(position.getX() - playerX);
        let dy = Math.abs(position.getY() - playerY);
        let dz = Math.abs(position.getZ() - playerZ);

        let withinRange = dx <= 4 && dy <= 4 && dz <= 4;

        const provider = this.minecraft.world.getChunkProvider();
        if (provider && typeof provider.deferBlockChange === "function"
            && provider.deferBlockChange(position.getX(), position.getY(), position.getZ(), typeId, blockData)) {
            return;
        }

        this.minecraft.world.setBlockAtNoEvents(position.getX(), position.getY(), position.getZ(), typeId, blockData);
    }

    // A server announces a block move as two block changes: the source turns
    // into air, then the block appears in the next cell. Pair them up and play
    // the same slide the local simulation uses, so falls and pushes are smooth
    // online as well.
    smoothBlockChange(x, y, z, typeId) {
        const world = this.minecraft ? this.minecraft.world : null;
        if (!world || typeof world.animateBlockMove !== "function") return false;
        if (world.isFieldLocalWorld === true) return false;

        const now = typeof performance !== "undefined" && typeof performance.now === "function"
            ? performance.now()
            : Date.now();

        for (const [key, entry] of this.pendingBlockMoves) {
            if (now - entry.time > 250) {
                this.pendingBlockMoves.delete(key);
            }
        }

        if (typeId === 0) {
            const currentId = world.getBlockAt(x, y, z);
            if (currentId === 0) return false;

            const block = Block.getById(currentId);
            if (block === null) return false;
            if (typeof block.startFall !== "function" && typeof block.onPushedByEntity !== "function") {
                return false;
            }

            this.pendingBlockMoves.set(x + "," + y + "," + z, {
                x: x,
                y: y,
                z: z,
                blockId: currentId,
                data: world.getBlockDataAt(x, y, z),
                time: now
            });

            // Keep the cell empty underneath; the animation draws the block.
            world.setBlockAtNoEvents(x, y, z, 0, 0);
            return true;
        }

        for (const [key, entry] of this.pendingBlockMoves) {
            if (entry.blockId !== typeId) continue;

            const dx = x - entry.x;
            const dy = y - entry.y;
            const dz = z - entry.z;

            const isFall = dx === 0 && dz === 0 && dy < 0;
            const isSlide = dy === 0 && Math.abs(dx) + Math.abs(dz) === 1;
            if (!isFall && !isSlide) continue;

            this.pendingBlockMoves.delete(key);

            const duration = isFall ? Math.min(700, 80 + Math.abs(dy) * 80) : 220;

            if (world.animateBlockMove(entry.x, entry.y, entry.z, x, y, z, duration, {
                fromServer: true,
                allowNonSolid: true,
                blockId: entry.blockId,
                data: entry.data
            })) {
                return true;
            }

            break;
        }

        return false;
    }

    handleSignTextUpdate(packet) {
        let position = packet.getBlockPosition();
        let text = packet.getText();
        const world = this.minecraft.world;

        if (world && world.blockInventories) {
            const key = `${position.getX()},${position.getY()},${position.getZ()}`;
            world.blockInventories.set(key, { text: text });

            const renderer = this.minecraft.worldRenderer?.signTextRenderer;
            if (renderer) {
                // Sticky notes receive their text through the sign packet too,
                // but draw it as a block label instead of a hanging sign board.
                const block = Block.getById(world.getBlockAt(
                    position.getX(),
                    position.getY(),
                    position.getZ()
                ));

                if (block && block.getRenderType() === BlockRenderType.SIGN) {
                    renderer.updateSign(
                        world,
                        position.getX(),
                        position.getY(),
                        position.getZ()
                    );
                } else {
                    renderer.updateBlockLabel(
                        world,
                        position.getX(),
                        position.getY(),
                        position.getZ()
                    );
                }
            }

            // Sticky notes pick their texture from their text, so the section
            // has to be meshed again for the written variant to show up.
            if (typeof world.onBlockChanged === "function") {
                world.onBlockChanged(position.getX(), position.getY(), position.getZ());
            }
        }
    }

    // Another player tuned a radio: play that station from the source until it
    // is turned off or, for a portable radio, the carrier leaves.
    handleRadioState(packet) {
        const world = this.minecraft.world;
        if (!world) {
            return;
        }

        if (packet.getKind() === RADIO_SOURCE_BLOCK) {
            const position = packet.getPosition();
            if (!position) {
                return;
            }

            BlockRadio.setRemoteBlock(world, position.x, position.y, position.z, packet.getStation());
            return;
        }

        const player = this.minecraft.player;
        if (!player) {
            return;
        }

        const entity = world.getEntityById(packet.getEntityId());
        if (!entity || entity === player) {
            return;
        }

        BlockRadio.setRemotePortable(world, entity, packet.getStation());
    }

    handleServerOffGridState(packet) {
        applyOffGridState(this.minecraft, packet.getState());
    }

    handleServerOffGridUpdate(packet) {
        applyOffGridUpdate(this.minecraft, packet.getUpdate());
    }

    handleDisconnect(packet) {
        this.disconnectReason = packet.getReason();
        this.showDisconnectScreen();
    }

    onDisconnect(reason) {
        if (this.networkManager && this.networkManager.closedIntentionally) {
            return;
        }
        this.showDisconnectScreen(reason);
    }

    
    showDisconnectScreen(reason) {
        const screen = new GuiDisconnected(this.disconnectReason || reason || "Disconnected from server");
        this.minecraft.displayScreen(screen);

        if (this.disconnectTeardownStarted) {
            return;
        }
        this.disconnectTeardownStarted = true;

        Promise.resolve(this.minecraft.loadWorld(null))
            .catch((error) => console.error("[Network] Disconnect teardown failed:", error))
            .finally(() => {
                const current = this.minecraft.currentScreen;
                const onMainMenu = current !== null && current.constructor && current.constructor.name === "GuiMainMenu";
                if (current === null || onMainMenu) {
                    this.minecraft.displayScreen(screen);
                }
            });
    }

    getNetworkManager() {
        return this.networkManager;
    }

    getPlayerInfoMap() {
        return this.playerInfoMap;
    }

    sendPacket(packet) {
        this.networkManager.sendPacket(packet);
    }

}