import BoundingBox from "../../util/BoundingBox.js";
import MathHelper from "../../util/MathHelper.js";
import Random from "../../util/Random.js";
import Block from "../world/block/Block.js";
import { VOID_FLOOR_Y } from "../../util/VoidConstants.js";

export default class Entity {

    constructor(minecraft, world, id) {
        this.minecraft = minecraft;
        this.world = world;
        this.id = id;

        this.random = new Random();
        this.renderer = null;

        this.x = 0;
        this.y = 0;
        this.z = 0;

        this.width = 0.0;
        this.height = 0.0;

        this.motionX = 0;
        this.motionY = 0;
        this.motionZ = 0;

        this.collidesWithOffGridField = true;

        this.stepHeight = 0.0;

        this.onGround = false;

        this.rotationYaw = 0;
        this.rotationPitch = 0;

        this.prevX = 0;
        this.prevY = 0;
        this.prevZ = 0;

        this.prevRotationYaw = 0;
        this.prevRotationPitch = 0;

        this.prevDistanceWalked = 0;
        this.distanceWalked = 0;
        this.nextStepDistance = 1;

        this.ticksExisted = 0;
        this.isDead = false;

        this.serverPositionX = 0;
        this.serverPositionY = 0;
        this.serverPositionZ = 0;

        this.metaData = {};

        this.boundingBox = new BoundingBox();
        this.prevBoundingBox = new BoundingBox();
        this.setPosition(this.x, this.y, this.z);
    }

    initRenderer() {
        this.renderer = this.minecraft.worldRenderer.entityRenderManager.createEntityRendererByEntity(this);
        if (this.renderer === null) {
            throw new Error("No entity renderer for entity " + this.constructor.name + " found!");
        }
    }

    setPosition(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;

        let width = this.width / 2;
        this.boundingBox = new BoundingBox(
            x - width,
            y,
            z - width,
            x + width,
            y + this.height,
            z + width
        );
    }

    setRotation(yaw, pitch) {
        this.rotationYaw = yaw % 360;
        this.rotationPitch = pitch % 360;
    }

    setTargetPositionAndRotation(x, y, z, yaw, pitch, increments) {
        this.setPosition(x, y, z);
        this.setRotation(yaw, pitch);
    }

    setPositionAndRotation(x, y, z, yaw, pitch) {
        this.prevX = this.x = x;
        this.prevY = this.y = y;
        this.prevZ = this.z = z;

        this.prevRotationYaw = this.rotationYaw = yaw;
        this.prevRotationPitch = this.rotationPitch = pitch;

        let diffYaw = (this.prevRotationYaw - yaw);
        if (diffYaw < -180) {
            this.prevRotationYaw += 360;
        }
        if (diffYaw >= 180) {
            this.prevRotationYaw -= 360;
        }

        this.setPosition(this.x, this.y, this.z);
        this.setRotation(yaw, pitch);
    }

    onUpdate() {
        this.onEntityUpdate();
    }

    onEntityUpdate() {
        this.prevX = this.x;
        this.prevY = this.y;
        this.prevZ = this.z;

        this.prevDistanceWalked = this.distanceWalked;

        this.prevRotationPitch = this.rotationPitch;
        this.prevRotationYaw = this.rotationYaw;

        this.prevBoundingBox = this.boundingBox.clone();

        this.ticksExisted++;
    }

    getEntityBrightness() {
        let x = MathHelper.floor(this.x);
        let y = MathHelper.floor(this.y + this.getEyeHeight());
        let z = MathHelper.floor(this.z);
        return this.world.getLightBrightness(x, y, z);
    }

    getEyeHeight() {
        return this.boundingBox.height() * 0.8;
    }

    pushBlocksInPath(targetX, targetZ) {
        if (Math.abs(targetX) < 0.001 && Math.abs(targetZ) < 0.001) return;

        const world = this.world;
        if (!world || typeof world.getBlockAt !== "function") return;
        if (world.isFieldLocalWorld === true) return;
        if (!world.minecraft || world.minecraft.player !== this) return;

        let dirX = 0;
        let dirZ = 0;
        if (Math.abs(targetX) >= Math.abs(targetZ)) {
            dirX = targetX > 0 ? 1 : -1;
        } else {
            dirZ = targetZ > 0 ? 1 : -1;
        }

        const probe = this.boundingBox.expand(targetX, 0.0, targetZ).offset(dirX * 0.02, 0.0, dirZ * 0.02);

        const minX = MathHelper.floor(probe.minX + 0.001);
        const maxX = MathHelper.floor(probe.maxX - 0.001);
        const minY = MathHelper.floor(probe.minY + 0.001);
        const maxY = MathHelper.floor(probe.maxY - 0.001);
        const minZ = MathHelper.floor(probe.minZ + 0.001);
        const maxZ = MathHelper.floor(probe.maxZ - 0.001);

        for (let x = minX; x <= maxX; x++) {
            for (let y = minY; y <= maxY; y++) {
                for (let z = minZ; z <= maxZ; z++) {
                    const block = Block.getById(world.getBlockAt(x, y, z));
                    if (block === null || typeof block.onPushedByEntity !== "function") continue;
                    block.onPushedByEntity(world, x, y, z, dirX, dirZ);
                }
            }
        }
    }

    moveCollide(targetX, targetY, targetZ) {
        const wasOnGround = this.onGround;
        this.pushBlocksInPath(targetX, targetZ);

        // The collision floor only catches a fall that crosses it. An entity
        // that is already under the world (a position saved before the floor
        // existed, or a teleport) has nothing to catch it, so it is put back on
        // the floor here instead of falling for ever.
        const belowFloor = VOID_FLOOR_Y - this.boundingBox.minY;
        if (belowFloor > 0.0) {
            this.boundingBox.move(0.0, belowFloor, 0.0);
            this.motionY = 0.0;
            this.fallDistance = 0.0;
        }

        let originalTargetX = targetX;
        let originalTargetY = targetY;
        let originalTargetZ = targetZ;

        const includeOffGrid = this.collidesWithOffGridField;

        if (this.onGround && this.isSneaking()) {
            for (; targetX !== 0.0 && this.world.getCollisionBoxes(this.boundingBox.offset(targetX, -this.stepHeight, 0.0), includeOffGrid).length === 0; originalTargetX = targetX) {
                if (targetX < 0.05 && targetX >= -0.05) {
                    targetX = 0.0;
                } else if (targetX > 0.0) {
                    targetX -= 0.05;
                } else {
                    targetX += 0.05;
                }
            }

            for (; targetZ !== 0.0 && this.world.getCollisionBoxes(this.boundingBox.offset(0.0, -this.stepHeight, targetZ), includeOffGrid).length === 0; originalTargetZ = targetZ) {
                if (targetZ < 0.05 && targetZ >= -0.05) {
                    targetZ = 0.0;
                } else if (targetZ > 0.0) {
                    targetZ -= 0.05;
                } else {
                    targetZ += 0.05;
                }
            }

            for (; targetX !== 0.0 && targetZ !== 0.0 && this.world.getCollisionBoxes(this.boundingBox.offset(targetX, -this.stepHeight, targetZ), includeOffGrid).length === 0; originalTargetZ = targetZ) {
                if (targetX < 0.05 && targetX >= -0.05) {
                    targetX = 0.0;
                } else if (targetX > 0.0) {
                    targetX -= 0.05;
                } else {
                    targetX += 0.05;
                }

                originalTargetX = targetX;

                if (targetZ < 0.05 && targetZ >= -0.05) {
                    targetZ = 0.0;
                } else if (targetZ > 0.0) {
                    targetZ -= 0.05;
                } else {
                    targetZ += 0.05;
                }
            }
        }

        let collisionBoxes = [];
        let movingBox = this.boundingBox.clone();
        let isClimbable = false;

        let boundingBoxList = this.world.getCollisionBoxes(
            movingBox.expand(0.0, targetY, 0.0),
            includeOffGrid,
            { downward: targetY < 0.0, sneaking: this.isSneaking() }
        );
        collisionBoxes.push(...boundingBoxList);
        for (let aABB of boundingBoxList) {
            targetY = aABB.clipYCollide(movingBox, targetY);
        }

        this.onGround = originalTargetY !== targetY && originalTargetY < 0.0;

        movingBox.move(0.0, targetY, 0.0);

        let slimeBounce = 0;
        if (!wasOnGround && this.onGround) {
            const blockX = MathHelper.floor((movingBox.minX + movingBox.maxX) / 2);
            const blockY = MathHelper.floor(movingBox.minY - 0.01);
            const blockZ = MathHelper.floor((movingBox.minZ + movingBox.maxZ) / 2);
            const landedBlock = Block.getById(this.world.getBlockAt(blockX, blockY, blockZ));
            if (landedBlock && landedBlock.isSlimeBlock) {
                this.fallDistance = 0;
                const impactSpeed = -originalTargetY;
                if (impactSpeed > 0.15) {
                    slimeBounce = Math.min(1.0, impactSpeed * 0.8);
                }
            }
        }

        boundingBoxList = this.world.getCollisionBoxes(movingBox.expand(targetX, 0.0, 0.0), includeOffGrid);
        collisionBoxes.push(...boundingBoxList);
        for (let aABB of boundingBoxList) {
            if ((aABB.maxY - movingBox.minY) <= 0.5 && (aABB.maxY - movingBox.minY) > 0 && this.onGround) {
                if (targetX === originalTargetX && aABB.clipXCollide(movingBox, targetX) !== originalTargetX) {
                    isClimbable = true;
                }
                continue;
            }
            targetX = aABB.clipXCollide(movingBox, targetX);
        }
        movingBox.move(targetX, 0.0, 0.0);

        boundingBoxList = this.world.getCollisionBoxes(movingBox.expand(0.0, 0.0, targetZ), includeOffGrid);
        collisionBoxes.push(...boundingBoxList);
        for (let aABB of boundingBoxList) {
            if ((aABB.maxY - movingBox.minY) <= 0.5 && (aABB.maxY - movingBox.minY) > 0 && this.onGround) {
                if (targetZ === originalTargetZ && aABB.clipZCollide(movingBox, targetZ) !== originalTargetZ) {
                    isClimbable = true;
                }
                continue;
            }
            targetZ = aABB.clipZCollide(movingBox, targetZ);
        }
        movingBox.move(0.0, 0.0, targetZ);

        if (isClimbable && this.onGround && (targetX === originalTargetX || targetZ === originalTargetZ)) {
            let stepX = targetX;
            let stepZ = targetZ;

            movingBox.move(0.0, 0.5, 0.0);

            let isColliding = false;

            if (targetX === originalTargetX) {
                for (let aABB of collisionBoxes) {
                    targetX = aABB.clipXCollide(movingBox, targetX);
                }
                if (targetX !== originalTargetX) {
                    isColliding = true;
                }
            }

            if (targetZ === originalTargetZ) {
                for (let aABB of collisionBoxes) {
                    targetZ = aABB.clipZCollide(movingBox, targetZ);
                }
                if (targetZ !== originalTargetZ) {
                    isColliding = true;
                }
            }

            if (!isColliding) {
                for (let aABB of collisionBoxes) {
                    targetY = aABB.clipYCollide(movingBox, targetY);
                }

                // The box was raised by the whole step height instead of the
                // height of the step itself. Drop it back down onto the surface
                // it stepped onto, otherwise the entity is left floating and
                // gravity pulls it down again on the following ticks, which
                // made walking up slopes (and other small steps) look like a
                // bounce.
                let stepDown = -this.stepHeight;
                for (let aABB of this.world.getCollisionBoxes(
                    movingBox.expand(0.0, -this.stepHeight, 0.0),
                    includeOffGrid,
                    { downward: true }
                )) {
                    stepDown = aABB.clipYCollide(movingBox, stepDown);
                }

                if (stepDown < 0.0) {
                    movingBox.move(0.0, stepDown, 0.0);
                    targetY += stepDown;
                }
            }
            else {
                movingBox.move(0.0, -0.5, 0.0);
                targetX = stepX;
                targetZ = stepZ;
            }
        }

        this.boundingBox = movingBox;

        if (originalTargetX !== targetX) {
            this.motionX = 0.0;
        }
        if (originalTargetY !== targetY) {
            this.motionY = slimeBounce;
        }
        if (originalTargetZ !== targetZ) {
            this.motionZ = 0.0;
        }

        this.x = (this.boundingBox.minX + this.boundingBox.maxX) / 2.0;
        this.y = this.boundingBox.minY;
        this.z = (this.boundingBox.minZ + this.boundingBox.maxZ) / 2.0;

        return originalTargetX !== targetX || originalTargetZ !== targetZ;
    }

    kill() {
        this.isDead = true;
    }

    isMoving() {
        return this.motionX !== 0.0
            || this.motionY !== 0.0 && !this.onGround
            || this.motionZ !== 0.0
            || this.rotationYaw !== this.prevRotationYaw
            || this.rotationPitch !== this.prevRotationPitch;
    }

    isSneaking() {
        return this.getFlag(1);
    }

    setSneaking(sneaking) {
        this.setFlag(1, sneaking);
    }

    updateMetaData(metaData) {
        for (const [id, value] of Object.entries(metaData)) {
            this.metaData[value.id] = value;
        }
    }

    getFlag(flag) {
        return typeof this.metaData[0] !== "undefined" && (this.metaData[0].value & 1 << flag) !== 0;
    }

    setFlag(flag, value) {
        if (typeof this.metaData[0] === "undefined") {
            this.metaData[0] = {id: 0, type: 0, value: 0};
        }

        if (value) {
            this.metaData[0].value |= 1 << flag;
        } else {
            this.metaData[0].value &= ~(1 << flag);
        }
    }

}