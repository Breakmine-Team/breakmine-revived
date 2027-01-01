import Entity from "./Entity.js";
import MathHelper from "../../util/MathHelper.js";
import { getEnchantmentLevel } from "../enchanting/EnchantmentRegistry.js";
import Block from "../world/block/Block.js";

export default class EntityLiving extends Entity {

    constructor(minecraft, world, id) {
        super(minecraft, world, id);

        this.jumpTicks = 0;

        this.jumping = false;

        this.moveForward = 0.0;
        this.moveStrafing = 0.0;

        this.swingProgress = 0;
        this.prevSwingProgress = 0;
        this.swingProgressInt = 0;
        this.isSwingInProgress = false;

        this.renderYawOffset = 0;
        this.rotationYawHead = 0;

        this.prevRotationYawHead = 0;
        this.prevRenderYawOffset = 0;

        this.limbSwingProgress = 0;
        this.limbSwingStrength = 0;
        this.prevLimbSwingStrength = 0;

        this.health = 20.0;

        this.hurtTime = 0;
        this.attackCooldown = 0;
    }

    onUpdate() {
        super.onUpdate();
        if (this.hurtTime > 0) {
            this.hurtTime--;
        }
        if (this.attackCooldown > 0) {
            this.attackCooldown--;
        }
        this.onLivingUpdate();
        this.updateBodyRotation();

        let yawDiff = this.rotationYaw - this.prevRotationYaw;
        if (yawDiff < -180.0) {
            this.prevRotationYaw -= 360.0 * Math.ceil(Math.abs(yawDiff) / 360.0);
        } else if (yawDiff >= 180.0) {
            this.prevRotationYaw += 360.0 * Math.ceil(yawDiff / 360.0);
        }

        let renderYawDiff = this.renderYawOffset - this.prevRenderYawOffset;
        if (renderYawDiff < -180.0) {
            this.prevRenderYawOffset -= 360.0 * Math.ceil(Math.abs(renderYawDiff) / 360.0);
        } else if (renderYawDiff >= 180.0) {
            this.prevRenderYawOffset += 360.0 * Math.ceil(renderYawDiff / 360.0);
        }

        let pitchDiff = this.rotationPitch - this.prevRotationPitch;
        if (pitchDiff < -180.0) {
            this.prevRotationPitch -= 360.0 * Math.ceil(Math.abs(pitchDiff) / 360.0);
        } else if (pitchDiff >= 180.0) {
            this.prevRotationPitch += 360.0 * Math.ceil(pitchDiff / 360.0);
        }

        let headYawDiff = this.rotationYawHead - this.prevRotationYawHead;
        if (headYawDiff < -180.0) {
            this.prevRotationYawHead -= 360.0 * Math.ceil(Math.abs(headYawDiff) / 360.0);
        } else if (headYawDiff >= 180.0) {
            this.prevRotationYawHead += 360.0 * Math.ceil(headYawDiff / 360.0);
        }
    }

    onLivingUpdate() {
        if (this.jumpTicks > 0) {
            --this.jumpTicks;
        }

        if (this.rotationPositionIncrements > 0) {
            let x = this.x + (this.targetX - this.x) / this.rotationPositionIncrements;
            let y = this.y + (this.targetY - this.y) / this.rotationPositionIncrements;
            let z = this.z + (this.targetZ - this.z) / this.rotationPositionIncrements;

            let yaw = MathHelper.wrapAngleTo180(this.targetYaw - this.rotationYaw);
            this.rotationYaw = this.rotationYaw + yaw / this.rotationPositionIncrements;
            this.rotationPitch = (this.rotationPitch + (this.targetPitch - this.rotationPitch) / this.rotationPositionIncrements);

            this.rotationPositionIncrements--;

            this.setPosition(x, y, z);
            this.setRotation(this.rotationYaw, this.rotationPitch);
        }

        this.rotationYawHead = this.rotationYaw;

        if (Math.abs(this.motionX) < 0.003) {
            this.motionX = 0.0;
        }
        if (Math.abs(this.motionY) < 0.003) {
            this.motionY = 0.0;
        }
        if (Math.abs(this.motionZ) < 0.003) {
            this.motionZ = 0.0;
        }

        if (this.jumping) {
            if (this.isInLava && this.isInLava()) {
                this.motionY += 0.06;
            } else if (this.isInWater()) {
                this.motionY += 0.04;
            } else if (this.onGround && this.jumpTicks === 0) {
                this.jump();
                this.jumpTicks = 10;
            }
        } else {
            this.jumpTicks = 0;
        }

        this.moveForward *= 0.98;
        this.moveStrafing *= 0.98;

        this.moveEntityWithHeading(this.moveForward, this.moveStrafing);
    }

    moveEntityWithHeading(moveForward, moveStrafing) {
        if (this.flying) {
            this.travelFlying(moveForward, 0, moveStrafing);
        } else if (this.isInLava && this.isInLava() && !this.spectator
            && typeof this.travelInLava === "function") {
            this.travelInLava(moveForward, 0, moveStrafing);
        } else if (this.isInWater()) {
            this.travelInWater(moveForward, 0, moveStrafing);
        } else {
            this.travel(moveForward, 0, moveStrafing);
        }

        this.prevLimbSwingStrength = this.limbSwingStrength;

        let motionX = this.x - this.prevX;
        let motionZ = this.z - this.prevZ;

        let distance = Math.sqrt(motionX * motionX + motionZ * motionZ) * 4.0;
        if (distance > 1.0) {
            distance = 1.0;
        }
        this.limbSwingStrength += (distance - this.limbSwingStrength) * 0.4;
        this.limbSwingProgress += this.limbSwingStrength;
    }

    onEntityUpdate() {
        this.prevRenderYawOffset = this.renderYawOffset;
        this.prevRotationYawHead = this.rotationYawHead;
        this.prevSwingProgress = this.swingProgress;

        this.prevRenderArmYaw = this.renderArmYaw;
        this.prevRenderArmPitch = this.renderArmPitch;
        this.renderArmPitch = (this.renderArmPitch + (this.rotationPitch - this.renderArmPitch) * 0.5);
        this.renderArmYaw = (this.renderArmYaw + (this.rotationYaw - this.renderArmYaw) * 0.5);

        this.updateArmSwingProgress();

        super.onEntityUpdate();
    }

    updateBodyRotation() {
        let motionX = this.x - this.prevX;
        let motionZ = this.z - this.prevZ;

        let bodyRotation = this.renderYawOffset;

        let distanceTravelled = motionX * motionX + motionZ * motionZ;
        if (distanceTravelled > 0.0025000002) {
            bodyRotation = Math.atan2(motionZ, motionX) * 180.0 / Math.PI - 90.0;
        }

        if (this.swingProgress > 0.0) {
            bodyRotation = this.rotationYaw;
        }

        let bodyRotationDifference = MathHelper.wrapAngleTo180(bodyRotation - this.renderYawOffset);
        this.renderYawOffset += bodyRotationDifference * 0.3;

        let yaw = MathHelper.wrapAngleTo180(this.rotationYaw - this.renderYawOffset);
        if (yaw < -75.0) {
            yaw = -75.0;
        }
        if (yaw >= 75.0) {
            yaw = 75.0;
        }
        this.renderYawOffset = this.rotationYaw - yaw;

        if (yaw * yaw > 2500.0) {
            this.renderYawOffset += yaw * 0.2;
        }
    }

    setTargetPositionAndRotation(x, y, z, yaw, pitch, increments) {
        this.targetX = x;
        this.targetY = y;
        this.targetZ = z;
        this.targetYaw = yaw;
        this.targetPitch = pitch;
        this.rotationPositionIncrements = increments;
    }

    swingArm() {
        let swingAnimationEnd = 6;
        if (!this.isSwingInProgress || this.swingProgressInt >= swingAnimationEnd / 2 || this.swingProgressInt < 0) {
            this.swingProgressInt = -1;
            this.isSwingInProgress = true;
        }
    }

    updateArmSwingProgress() {
        let swingAnimationEnd = 6;
        if (this.isSwingInProgress) {
            ++this.swingProgressInt;

            if (this.swingProgressInt >= swingAnimationEnd) {
                this.swingProgressInt = 0;
                this.isSwingInProgress = false;
            }
        } else {
            this.swingProgressInt = 0;
        }

        this.swingProgress = this.swingProgressInt / swingAnimationEnd;
    }

    getSwingProgress(partialTicks) {
        let swingProgressDiff = this.swingProgress - this.prevSwingProgress;
        if (swingProgressDiff < 0.0) {
            swingProgressDiff++;
        }
        return this.prevSwingProgress + swingProgressDiff * partialTicks;
    }

    computeAngleWithBound(value, subtract, limit) {
        let wrapped = MathHelper.wrapAngleTo180(value - subtract);
        if (wrapped < -limit) {
            wrapped = -limit;
        }
        if (wrapped >= limit) {
            wrapped = limit;
        }
        return value - wrapped;
    }

    setRotationYawHead(yaw) {
        this.targetYaw = yaw; 
    }

    isBlocking() {
        return false;
    }

    applyArmorReduction(amount, blockable = true) {
        if (blockable && this.isBlocking()) {
            amount *= 0.5;
        }
        if (typeof this.getArmorPoints !== 'function') {
            return amount;
        }
        const points = Math.min(20, this.getArmorPoints() || 0);
        if (points > 0) {
            amount *= (1 - points / 25);
        }
        const inventory = this.inventory;
        if (inventory && typeof inventory.getItemInSlot === 'function') {
            let protection = 0;
            for (let slot = 36; slot <= 39; slot++) {
                const stack = inventory.getItemInSlot(slot);
                if (!stack || stack.isEmpty()) continue;
                protection += getEnchantmentLevel(stack, 'protection');
            }
            if (protection > 0) {
                amount *= Math.max(0.2, 1 - protection * 0.08);
            }
            this.damageArmor(inventory, amount);
        }
        return amount;
    }

    damageArmor(inventory, amount) {
        const player = this.minecraft?.player;
        if (this === player && (player.creative || player.spectator)) {
            return;
        }
        if (!(amount > 0)) {
            return;
        }
        const world = this.minecraft?.world || this.world;
        const loss = Math.max(1, Math.floor(amount / 4));
        for (let slot = 36; slot <= 39; slot++) {
            const stack = inventory.getItemInSlot(slot);
            if (!stack || stack.isEmpty()) continue;
            const item = Block.getById(stack.getType());
            if (!item || typeof item.damageInWorld !== 'function') continue;
            if (typeof item.getMaxDurability === 'function' && item.getMaxDurability() <= 0) continue;
            item.damageInWorld(world, stack, loss);
        }
    }

    applyKnockback(fromX, fromZ, strength = 0.4) {
        if (!Number.isFinite(fromX) || !Number.isFinite(fromZ)) {
            return;
        }
        const dx = this.x - fromX;
        const dz = this.z - fromZ;
        const distance = Math.sqrt(dx * dx + dz * dz);
        if (distance < 1e-4) {
            return;
        }
        const push = Math.max(0, Number(strength) || 0);
        if (push <= 0) {
            return;
        }
        this.motionX -= (dx / distance) * push;
        this.motionZ -= (dz / distance) * push;
        this.motionY = Math.max(this.motionY, 0.36 * Math.min(1, push / 0.4));
    }

    playHurtSound(damage) {
        if (!(damage > 0) || this === this.minecraft?.player) {
            return;
        }
        const soundManager = this.minecraft?.soundManager;
        if (soundManager && typeof soundManager.playSound === 'function') {
            soundManager.playSound('random.classic_hurt', this.x, this.y + 0.5, this.z, 1.0, 1.0);
        }
    }

    damageEntitySimple(amount, blockable = true) {
        if (this.isDead) {
            return;
        }
        if (this === this.minecraft?.player && this.hurtTime > 0) {
            return;
        }
        const damage = this.applyArmorReduction(amount, blockable);
        this.health -= damage;
        this.playHurtSound(damage);
        this.hurtTime = 10;
        if (this.renderer) {
            this.renderer.hurtTimestamp = performance.now();
        }
        if (this.health <= 0) {
            this.health = 0;
            this.isDead = true;
            if (typeof this.die === 'function') {
                this.die();
            }
        }
        if (this === this.minecraft.player && typeof this.sendHealthUpdate === 'function') {
            this.sendHealthUpdate();
        }
    }

    damageEntity(amount, attackerName, blockable = true) {
        if (this.isDead) {
            return;
        }
        if (this === this.minecraft?.player && this.hurtTime > 0) {
            return;
        }
        const damage = this.applyArmorReduction(amount, blockable);
        this.health -= damage;
        this.playHurtSound(damage);
        this.hurtTime = 10;
        if (this.renderer) {
            this.renderer.hurtTimestamp = performance.now();
        }
        if (this.health <= 0) {
            this.health = 0;
            this.isDead = true;
            this.typeOfDeath = attackerName ? `was slain by ${attackerName}` : 'died';
            if (typeof this.die === 'function') {
                this.die();
            }
        }
        if (this === this.minecraft.player && typeof this.sendHealthUpdate === 'function') {
            this.sendHealthUpdate();
        }
    }

}