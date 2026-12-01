import { BlockRegistry } from "../world/block/BlockRegistry.js";

export default class FreezingRegistry {
    static recipes = new Map();
    static thawRecipes = new Map();
    static spoilRecipes = new Map();

    // Ticks one freezer slot needs before its contents freeze, ticks frozen
    // food survives somewhere warm before it thaws back, and ticks raw meat
    // survives somewhere warm before it spoils.
    static FREEZE_TICKS = 200;
    static THAW_TICKS = 600;
    static SPOIL_TICKS = 2400;

    static reset() {
        this.recipes = new Map();
        this.thawRecipes = new Map();
        this.spoilRecipes = new Map();
        this.registerAllRecipes();
    }

    static registerRecipe(inputTypeId, outputTypeId) {
        if (!inputTypeId || !outputTypeId) {
            return false;
        }
        this.recipes.set(inputTypeId, outputTypeId);
        this.thawRecipes.set(outputTypeId, inputTypeId);
        return true;
    }

    static unregisterRecipe(inputTypeId) {
        const outputTypeId = this.recipes.get(inputTypeId);
        this.thawRecipes.delete(outputTypeId);
        return this.recipes.delete(inputTypeId);
    }

    // Raw meat spoils in warm storage; the result cannot be frozen again.
    static registerSpoilRecipe(inputTypeId, outputTypeId) {
        if (!inputTypeId || !outputTypeId) {
            return false;
        }
        this.spoilRecipes.set(inputTypeId, outputTypeId);
        return true;
    }

    static registerAllRecipes() {
        this.registerRecipe(BlockRegistry.ITEM_BEEF.id, BlockRegistry.ITEM_FROZEN_BEEF.id);
        this.registerRecipe(BlockRegistry.ITEM_COOKED_BEEF.id, BlockRegistry.ITEM_FROZEN_COOKED_BEEF.id);
        this.registerRecipe(BlockRegistry.ITEM_PORKCHOP.id, BlockRegistry.ITEM_FROZEN_PORKCHOP.id);
        this.registerRecipe(BlockRegistry.ITEM_COOKED_PORKCHOP.id, BlockRegistry.ITEM_FROZEN_COOKED_PORKCHOP.id);
        this.registerRecipe(BlockRegistry.ITEM_BREAD.id, BlockRegistry.ITEM_FROZEN_BREAD.id);
        this.registerRecipe(BlockRegistry.ITEM_CHICKEN.id, BlockRegistry.ITEM_FROZEN_CHICKEN.id);
        this.registerRecipe(BlockRegistry.ITEM_COOKED_CHICKEN.id, BlockRegistry.ITEM_FROZEN_COOKED_CHICKEN.id);

        this.registerSpoilRecipe(BlockRegistry.ITEM_BEEF.id, BlockRegistry.ITEM_ROTTEN_FLESH.id);
        this.registerSpoilRecipe(BlockRegistry.ITEM_PORKCHOP.id, BlockRegistry.ITEM_ROTTEN_FLESH.id);
        this.registerSpoilRecipe(BlockRegistry.ITEM_CHICKEN.id, BlockRegistry.ITEM_ROTTEN_FLESH.id);
    }

    static getFrozenResult(inputTypeId) {
        return this.recipes.get(inputTypeId) || 0;
    }

    static getThawResult(frozenTypeId) {
        return this.thawRecipes.get(frozenTypeId) || 0;
    }

    static getSpoilResult(rawTypeId) {
        return this.spoilRecipes.get(rawTypeId) || 0;
    }

    static isFrozen(typeId) {
        return this.thawRecipes.has(typeId);
    }
}
