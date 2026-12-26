import Entity from "./Entity.js";
import Block from "../world/block/Block.js";
import ClientPickupItemPacket from "../network/packet/play/client/ClientPickupItemPacket.js";

export default class ItemEntity extends Entity {

    static GRAVITY = 0.04;
    static DRAG = 0.98;

    constructor(minecraft, world, blockId, x, y, z, count = 1) {
        super(minecraft, world, -2); 

        this.width = 0.5;
        this.height = 0.5;

        this.blockId = blockId;
        this.count = Math.max(1, Math.floor(Number(count) || 1));
        this.block = Block.getById(blockId);

        this.x = x;
        this.y = y;
        this.z = z;

        this.setPositionAndRotation(x + 0.25, y, z + 0.25, 0, 0); 
        this.setPosition(this.x, this.y, this.z);
        
        this.motionY = 0.0;
        this.fallTime = 0;

        this.tickCount = 0;

        this.hasPickupDelay = false;

        this.initRenderer(); 
    }

    onEntityUpdate() {
        super.onEntityUpdate();

        if (this.isDead) return;

        this.tickCount += 1;

        if (!this.hasPickupDelay || this.tickCount >= 60) {
            let player = this.minecraft.player;
            let targetY = player.y + 1.2;
            let dx = player.x - this.x;
            let dy = targetY - this.y;
            let dz = player.z - this.z;
            let distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

            if (distance < 2.5) {
                let speed = 0.25;
                this.motionX += (dx / distance) * speed;
                this.motionY += (dy / distance) * speed;
                this.motionZ += (dz / distance) * speed;

                if (distance < 0.6) {
                    if (player.inventory.addItem(this.blockId, this.count)) {
                        this.minecraft.soundManager.playSound('random.pop', this.x, this.y, this.z, 1.0, 1.0);

                        if (!this.minecraft.isSingleplayer()) {
                            let networkHandler = this.minecraft.playerController?.getNetworkHandler?.();
                            if (networkHandler) {
                                networkHandler.sendPacket(new ClientPickupItemPacket(this.id));
                            }
                        }

                        this.isDead = true;
                        this.world.removeEntityById(this.id);
                        return;
                    }
                }
            }
        }

        if (this.floatOutOfBlock()) {
            this.setRotation(0, this.tickCount * 2);
            return;
        }

        this.motionY -= ItemEntity.GRAVITY;
        this.motionX *= ItemEntity.DRAG;
        this.motionZ *= ItemEntity.DRAG;

        this.setRotation(0, this.tickCount * 2);

        this.moveCollide(this.motionX, this.motionY, this.motionZ);

        if (this.onGround) {
            this.fallTime++;

            this.motionX *= 0.7;
            this.motionZ *= 0.7;
            this.motionY = 0;

            if (this.fallTime > 20) {
                this.motionX = 0;
                this.motionZ = 0;
            }
        } else {
            this.fallTime++;
        }
    }
    
    floatOutOfBlock() {
        if (!this.world || typeof this.world.getBlockAt !== "function") {
            return false;
        }

        const blockX = Math.floor(this.x);
        const blockZ = Math.floor(this.z);
        const blockY = Math.floor(this.y + 0.05);

        if (blockY < 0 || blockY >= 256) {
            return false;
        }

        const blockId = this.world.getBlockAt(blockX, blockY, blockZ);
        if (blockId === 0) {
            return false;
        }

        const block = Block.getById(blockId);
        if (!block || typeof block.isSolid !== "function" || !block.isSolid()) {
            return false;
        }

        this.motionX *= 0.5;
        this.motionY = 0;
        this.motionZ *= 0.5;
        this.setPosition(this.x, Math.min(255, this.y + 0.25), this.z);
        this.onGround = false;
        return true;
    }

    getBlockId() {
        return this.blockId;
    }
    
    getBlock() {
        return this.block;
    }
}