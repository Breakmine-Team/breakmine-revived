import Entity from "./Entity.js";
import EntityLiving from "./EntityLiving.js";
import HostileMobEntity from "./HostileMobEntity.js";
import Block from "../world/block/Block.js";
import MathHelper from "../../util/MathHelper.js";

export default class ArrowEntity extends Entity {

    static GRAVITY = 0.05;
    static DRAG = 0.99;
    static LIFETIME = 200;

    constructor(minecraft, world, x, y, z, motionX, motionY, motionZ, owner = null, damage = 4) {
        super(minecraft, world, -2);

        this.width = 0.25;
        this.height = 0.25;
        this.damage = damage;
        this.owner = owner;
        this.inGround = false;
        this.tickCount = 0;

        this.setPositionAndRotation(x, y, z, 0, 0);
        this.motionX = motionX;
        this.motionY = motionY;
        this.motionZ = motionZ;
        this.updateRotationFromMotion();
        this.prevRotationYaw = this.rotationYaw;
        this.prevRotationPitch = this.rotationPitch;
    }

    updateRotationFromMotion() {
        const horizontal = Math.sqrt(this.motionX * this.motionX + this.motionZ * this.motionZ);
        this.rotationYaw = MathHelper.toDegrees(Math.atan2(-this.motionX, this.motionZ));
        this.rotationPitch = -MathHelper.toDegrees(Math.atan2(this.motionY, horizontal || 1e-6));
    }

    removeSelf() {
        this.isDead = true;
        if (this.world && typeof this.world.removeEntityById === 'function') {
            this.world.removeEntityById(this.id);
        }
    }

    onEntityUpdate() {
        super.onEntityUpdate();

        if (this.isDead) {
            return;
        }

        this.tickCount++;
        if (this.tickCount > ArrowEntity.LIFETIME) {
            this.removeSelf();
            return;
        }

        if (this.inGround) {
            return;
        }

        this.motionY -= ArrowEntity.GRAVITY;
        this.motionX *= ArrowEntity.DRAG;
        this.motionY *= ArrowEntity.DRAG;
        this.motionZ *= ArrowEntity.DRAG;
        this.updateRotationFromMotion();

        for (let step = 0; step < 4; step++) {
            const nx = this.x + this.motionX * 0.25;
            const ny = this.y + this.motionY * 0.25;
            const nz = this.z + this.motionZ * 0.25;

            const blockId = this.world.getBlockAt(Math.floor(nx), Math.floor(ny), Math.floor(nz));
            if (blockId && blockId !== -1) {
                const block = Block.getById(blockId);
                if (block && block.isSolid()) {
                    this.inGround = true;
                    this.motionX = 0;
                    this.motionY = 0;
                    this.motionZ = 0;
                    return;
                }
            }

            const hit = this.findEntityHit(nx, ny, nz);
            if (hit !== null) {
                this.hitEntity(hit);
                return;
            }

            this.x = nx;
            this.y = ny;
            this.z = nz;
        }
    }

    findEntityHit(nx, ny, nz) {
        if (!Array.isArray(this.world.entities)) {
            return null;
        }

        for (const entity of this.world.entities) {
            if (!entity || entity === this || entity === this.owner || entity.isDead) {
                continue;
            }
            if (!(entity instanceof EntityLiving)) {
                continue;
            }
            if (this.owner instanceof HostileMobEntity && entity instanceof HostileMobEntity) {
                continue;
            }
            if (this.owner instanceof EntityLiving && entity.constructor === this.owner.constructor && entity !== this.minecraft.player) {
                continue;
            }

            const halfWidth = entity.width / 2 + 0.2;
            if (nx < entity.x - halfWidth || nx > entity.x + halfWidth) continue;
            if (nz < entity.z - halfWidth || nz > entity.z + halfWidth) continue;
            if (ny < entity.y - 0.1 || ny > entity.y + entity.height + 0.1) continue;
            return entity;
        }

        return null;
    }

    hitEntity(entity) {
        const isHostileArrow = this.owner instanceof HostileMobEntity;
        const attackerName = isHostileArrow ? this.owner.hostileName : (this.owner?.username || null);

        if (entity === this.minecraft.player) {
            if (!isHostileArrow || entity.creative || entity.spectator) {
                this.removeSelf();
                return;
            }
            const damage = this.damage;
            entity.typeOfDeath = attackerName ? `was shot by ${attackerName}` : 'was shot by an arrow';
            if (typeof entity.damageEntitySimple === 'function') {
                entity.damageEntitySimple(damage, false);
            } else {
                entity.damageEntity(damage, attackerName);
            }
        } else if (typeof entity.damageEntity === 'function') {
            entity.damageEntity(this.damage, attackerName);
        }

        if (typeof entity.applyKnockback === 'function') {
            entity.applyKnockback(this.x, this.z, 0.2);
        }

        this.removeSelf();
    }
}
