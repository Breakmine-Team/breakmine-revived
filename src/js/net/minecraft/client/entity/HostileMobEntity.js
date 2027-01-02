import WanderingAnimalEntity from "./WanderingAnimalEntity.js";
import MathHelper from "../../util/MathHelper.js";
import Vector3 from "../../util/Vector3.js";
import ArrowEntity from "./ArrowEntity.js";

export default class HostileMobEntity extends WanderingAnimalEntity {

    static IS_ANIMAL = false;

    constructor(minecraft, world, id, x, y, z, width, height, health, options = {}) {
        super(minecraft, world, id, x, y, z, width, height, health);

        this.hostileName = options.name || "Monster";
        this.attackDamage = options.attackDamage ?? 2;
        this.shootDamage = options.shootDamage ?? 2;
        this.followRange = options.followRange ?? 16;
        this.ranged = options.ranged === true;
        this.attackCooldownTicks = 0;
        this.shootCooldown = 50 + Math.floor(Math.random() * 50);
        this.sunBurnTicks = 0;
    }

    getEyeHeight() {
        return 1.62;
    }

    getAIMoveSpeed() {
        return this.ranged ? 0.085 : 0.09;
    }

    damageEntity(amount, attackerName, blockable = true, fromX = null, fromZ = null) {
        if (this.isDead) {
            return;
        }
        super.damageEntity(amount, attackerName, blockable, fromX, fromZ);
        this.fleeTicks = 0;
    }

    getPositionEyes(partialTicks) {
        const y = this.y + this.getEyeHeight();
        return { x: this.x, y, z: this.z };
    }

    canTarget(player) {
        return player && !player.creative && !player.spectator && !player.isDead;
    }

    updateAI() {
        if (this.isDead) {
            return;
        }

        this.fleeTicks = 0;

        this.burnInDaylight();
        if (this.isDead) {
            return;
        }

        if (this.attackCooldownTicks > 0) {
            this.attackCooldownTicks--;
        }

        const player = this.minecraft ? this.minecraft.player : null;
        if (!this.canTarget(player)) {
            this.moveForward = 0.0;
            this.jumping = false;
            return;
        }

        const dx = player.x - this.x;
        const dy = (player.y + 1.4) - (this.y + this.getEyeHeight());
        const dz = player.z - this.z;
        const horizontalSq = dx * dx + dz * dz;
        const distSq = horizontalSq + dy * dy;

        if (distSq > this.followRange * this.followRange) {
            this.moveForward = 0.0;
            this.jumping = false;
            return;
        }

        const horizontal = Math.sqrt(horizontalSq) || 1e-6;
        this.rotationYaw = MathHelper.toDegrees(Math.atan2(-dx, dz));
        this.rotationPitch = -MathHelper.toDegrees(Math.atan2(dy, horizontal));
        this.rotationYawHead = this.rotationYaw;

        if (this.ranged) {
            if (horizontal > 10) {
                this.moveForward = 0.6;
            } else if (horizontal < 5.5) {
                this.moveForward = -0.4;
            } else {
                this.moveForward = 0.0;
            }

            this.shootCooldown--;
            if (this.shootCooldown <= 0 && horizontalSq < 14 * 14 && horizontal > 2.0) {
                this.shootAt(player);
                this.shootCooldown = 60 + Math.floor(Math.random() * 40);
            }
        } else {
            this.moveForward = distSq > 2.0 ? 0.9 : 0.0;

            if (distSq <= 2.8 && this.attackCooldownTicks <= 0 && this.hasLineOfSight(player)) {
                this.attackPlayer(player);
                this.attackCooldownTicks = 30;
            }
        }

        const groundY = Math.floor(this.y + 0.05);
        this.jumping = false;
        if (this.onGround && this.collision) {
            this.jumping = true;
        }
        if (this.onGround && this.ranged && this.moveForward > 0 && Math.random() < 0.05) {
            this.jumping = true;
        }
    }

    burnInDaylight() {
        if (!this.world || typeof this.world.time !== 'number') {
            return;
        }
        const time = ((this.world.time % 24000) + 24000) % 24000;
        if (time >= 12000 || this.isInWater() || this.getEntityBrightness() < 0.7) {
            this.sunBurnTicks = 0;
            return;
        }
        this.sunBurnTicks++;
        if (this.sunBurnTicks >= 20) {
            this.sunBurnTicks = 0;
            this.damageEntity(1, null, true);
        }
    }

    hasLineOfSight(player) {
        const world = this.world;
        if (!world || typeof world.rayTraceBlocks !== "function") {
            return true;
        }

        const from = new Vector3(this.x, this.y + this.getEyeHeight(), this.z);
        const to = new Vector3(player.x, player.y + 1.4, player.z);
        const hit = world.rayTraceBlocks(from, to);
        if (!hit || !hit.vector) {
            return true;
        }

        return from.squareDistanceTo(hit.vector) >= from.squareDistanceTo(to) - 1.0E-4;
    }

    attackPlayer(player) {
        if (!this.canTarget(player)) {
            return;
        }
        if (!this.hasLineOfSight(player)) {
            return;
        }

        player.typeOfDeath = `was slain by ${this.hostileName}`;
        if (typeof player.damageEntitySimple === 'function') {
            player.damageEntitySimple(this.attackDamage, false);
        } else if (typeof player.damageEntity === 'function') {
            player.damageEntity(this.attackDamage, this.hostileName);
        }
        if (typeof player.applyKnockback === 'function') {
            player.applyKnockback(this.x, this.z, 0.25);
        }
    }

    shootAt(player) {
        const eyeY = this.y + this.getEyeHeight();
        let dx = player.x - this.x;
        let dy = (player.y + 1.1) - eyeY;
        let dz = player.z - this.z;
        const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const speed = 1.25;
        // Small random spread so a skeleton does not hit every single shot.
        dx = dx / length * speed + (Math.random() - 0.5) * 0.14;
        dy = dy / length * speed + (Math.random() - 0.5) * 0.08;
        dz = dz / length * speed + (Math.random() - 0.5) * 0.14;

        const arrow = new ArrowEntity(
            this.minecraft,
            this.world,
            this.x + dx * 0.4,
            eyeY + dy * 0.4,
            this.z + dz * 0.4,
            dx,
            dy,
            dz,
            this,
            this.shootDamage
        );
        this.world.addEntity(arrow);
    }
}
