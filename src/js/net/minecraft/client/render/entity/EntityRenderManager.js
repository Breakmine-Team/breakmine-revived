import PlayerRenderer from "./entity/PlayerRenderer.js";
import PlayerEntity from "../../entity/PlayerEntity.js";
import PlayerEntityMultiplayer from "../../entity/PlayerEntityMultiplayer.js";
import ItemEntity from "../../entity/ItemEntity.js";
import ItemRenderer from "./entity/ItemRenderer.js";
import CreeperEntity from "../../entity/CreeperEntity.js";
import CreeperRenderer from "./entity/CreeperRenderer.js";
import ZombieEntity from "../../entity/ZombieEntity.js";
import ZombieRenderer from "./entity/ZombieRenderer.js";
import SkeletonEntity from "../../entity/SkeletonEntity.js";
import SkeletonRenderer from "./entity/SkeletonRenderer.js";
import ArrowEntity from "../../entity/ArrowEntity.js";
import ArrowRenderer from "./entity/ArrowRenderer.js";
import PigEntity from "../../entity/PigEntity.js";
import PigRenderer from "./entity/PigRenderer.js";
import CowEntity from "../../entity/CowEntity.js";
import CowRenderer from "./entity/CowRenderer.js";
import ChickenEntity from "../../entity/ChickenEntity.js";
import ChickenRenderer from "./entity/ChickenRenderer.js";
import RagdollEntity from "../../entity/RagdollEntity.js";
import RagdollRenderer from "./entity/RagdollRenderer.js";
import ContraptionEntity from "../../entity/ContraptionEntity.js";
import ContraptionRenderer from "./entity/ContraptionRenderer.js";
import MinecartEntity from "../../entity/MinecartEntity.js";
import MinecartRenderer from "./entity/MinecartRenderer.js";
import CustomEntityRenderer from "./entity/CustomEntityRenderer.js";
import MuttMuttEntity from "../../entity/MuttMuttEntity.js";
import MuttMuttRenderer from "./entity/MuttMuttRenderer.js";
import MoverMuttMuttEntity from "../../entity/MoverMuttMuttEntity.js";
import MoverMuttMuttRenderer from "./entity/MoverMuttMuttRenderer.js";

export default class EntityRenderManager {

    constructor(worldRenderer) {
        this.worldRenderer = worldRenderer;

        this.renderers = new Map();
        this.push(PlayerEntity, PlayerRenderer);
        this.push(PlayerEntityMultiplayer, PlayerRenderer);
        this.push(ItemEntity, ItemRenderer);
        this.push(CreeperEntity, CreeperRenderer);
        this.push(ZombieEntity, ZombieRenderer);
        this.push(SkeletonEntity, SkeletonRenderer);
        this.push(ArrowEntity, ArrowRenderer);
        this.push(PigEntity, PigRenderer);
        this.push(CowEntity, CowRenderer);
        this.push(ChickenEntity, ChickenRenderer);
        this.push(RagdollEntity, RagdollRenderer);
        this.push(ContraptionEntity, ContraptionRenderer);
        this.push(MinecartEntity, MinecartRenderer);
        this.push(MuttMuttEntity, MuttMuttRenderer);
        this.push(MoverMuttMuttEntity, MoverMuttMuttRenderer);
    }

    push(entityType, entityRenderer) {
        this.renderers.set(entityType, entityRenderer);
    }

    remove(entityType, entityRenderer = null) {
        if (!this.renderers.has(entityType)) return false;
        if (entityRenderer !== null && this.renderers.get(entityType) !== entityRenderer) return false;
        return this.renderers.delete(entityType);
    }

    createEntityRendererByEntity(entity) {
        let entityType = entity.constructor;
        while (typeof entityType === "function") {
            const renderer = this.renderers.get(entityType);
            if (renderer) {
                return new renderer.prototype.constructor(this.worldRenderer);
            }
            entityType = Object.getPrototypeOf(entityType);
        }
        return new CustomEntityRenderer(this.worldRenderer);
    }
}
