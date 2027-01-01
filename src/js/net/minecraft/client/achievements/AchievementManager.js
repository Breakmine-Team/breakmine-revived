import { BlockRegistry } from "../world/block/BlockRegistry.js";

const STORAGE_PREFIX = "bm_achievements_";

function hasAnyItem(player, ids) {
    const inventory = player?.inventory;
    if (!inventory || !Array.isArray(inventory.items)) return false;
    for (const stack of inventory.items) {
        if (!stack || typeof stack.isEmpty !== "function" || stack.isEmpty()) continue;
        if (ids.includes(stack.getType())) return true;
    }
    return false;
}

export default class AchievementManager {

    static _definitions = null;

    static get definitions() {
        if (!this._definitions) this._definitions = this.buildDefinitions();
        return this._definitions;
    }

    static buildDefinitions() {
        return [
        {
            id: "first_steps",
            name: "First Steps",
            description: "Play Breakmine",
            icon: BlockRegistry.GRASS.id,
            check: () => true
        },
        {
            id: "getting_wood",
            name: "Getting Wood",
            description: "Get a log",
            icon: BlockRegistry.LOG.id,
            check: (player) => hasAnyItem(player, [
                BlockRegistry.LOG.id, BlockRegistry.SPRUCE_LOG.id, BlockRegistry.BIRCH_LOG.id,
                BlockRegistry.JUNGLE_LOG.id, BlockRegistry.ACACIA_LOG.id, BlockRegistry.DARK_OAK_LOG.id,
                BlockRegistry.LOG_BARK.id, BlockRegistry.SPRUCE_LOG_BARK.id, BlockRegistry.BIRCH_LOG_BARK.id,
                BlockRegistry.JUNGLE_LOG_BARK.id, BlockRegistry.ACACIA_LOG_BARK.id, BlockRegistry.DARK_OAK_LOG_BARK.id
            ])
        },
        {
            id: "stone_age",
            name: "Stone Age",
            description: "Get cobblestone",
            icon: BlockRegistry.COBBLE_STONE.id,
            check: (player) => hasAnyItem(player, [BlockRegistry.COBBLE_STONE.id])
        },
        {
            id: "diamonds",
            name: "Diamonds!",
            description: "Get a diamond",
            icon: BlockRegistry.ITEM_DIAMOND.id,
            check: (player) => hasAnyItem(player, [BlockRegistry.ITEM_DIAMOND.id])
        },
        {
            id: "hot_topic",
            name: "Hot Topic",
            description: "Enter the Hell dimension",
            icon: BlockRegistry.HELLSTONE.id,
            check: (player, world) => (world.dimension ?? 0) === 1 || world.worldType === "hellish"
        },
        {
            id: "floating_isles",
            name: "Floating Isles",
            description: "Enter the Floating Island dimension",
            icon: BlockRegistry.ISLAND_PORTAL.id,
            check: (player, world) => (world.dimension ?? 0) === 3 || world.worldType === "islands"
        },
        {
            id: "orb_stage_1",
            name: "Stage 1 Orb",
            description: "Find a Stage 1 Orb in a dungeon chest",
            icon: BlockRegistry.ITEM_STAGE1_ORB.id,
            check: (player) => hasAnyItem(player, [BlockRegistry.ITEM_STAGE1_ORB.id])
        },
        {
            id: "orb_stage_2",
            name: "Stage 2 Orb",
            description: "Get a Stage 2 Orb",
            icon: BlockRegistry.ITEM_STAGE2_ORB.id,
            check: (player) => hasAnyItem(player, [BlockRegistry.ITEM_STAGE2_ORB.id])
        },
        {
            id: "the_end_orb",
            name: "The End Orb",
            description: "Craft The End Orb",
            icon: BlockRegistry.ITEM_END_ORB.id,
            check: (player) => hasAnyItem(player, [BlockRegistry.ITEM_END_ORB.id])
        },
        {
            id: "librarian",
            name: "Librarian",
            description: "Find an enchanted book in a dungeon chest",
            icon: BlockRegistry.ITEM_ENCHANTED_BOOK.id,
            check: (player) => hasAnyItem(player, [BlockRegistry.ITEM_ENCHANTED_BOOK.id])
        },
        {
            id: "sticky",
            name: "Sticky Situation",
            description: "Get a cobweb or string",
            icon: BlockRegistry.COBWEB.id,
            check: (player) => hasAnyItem(player, [BlockRegistry.COBWEB.id, BlockRegistry.ITEM_STRING.id])
        }
        ];
    }

    static unlocked = new Set();
    static toasts = [];
    static activeToast = null;
    static worldKey = null;

    static load(worldKey) {
        this.unlocked = new Set();
        try {
            if (typeof localStorage !== "undefined") {
                const raw = localStorage.getItem(STORAGE_PREFIX + worldKey);
                if (raw) {
                    const list = JSON.parse(raw);
                    if (Array.isArray(list)) {
                        for (const id of list) this.unlocked.add(id);
                    }
                }
            }
        } catch (e) {
        }
    }

    static save() {
        try {
            if (typeof localStorage !== "undefined" && this.worldKey) {
                localStorage.setItem(STORAGE_PREFIX + this.worldKey, JSON.stringify(Array.from(this.unlocked)));
            }
        } catch (e) {
        }
    }

    static isUnlocked(id) {
        return this.unlocked.has(id);
    }

    static unlock(id) {
        if (this.unlocked.has(id)) return;
        const def = this.definitions.find(entry => entry.id === id);
        if (!def) return;
        this.unlocked.add(id);
        this.toasts.push(def);
        this.save();
    }

    static tick(minecraft) {
        if (!minecraft || typeof minecraft.isInGame !== "function" || !minecraft.isInGame()) return;
        const player = minecraft.player;
        const world = minecraft.world;
        if (!player || !world) return;

        const key = minecraft.currentWorldKey || "multiplayer";
        if (this.worldKey !== key) {
            this.worldKey = key;
            this.toasts = [];
            this.activeToast = null;
            this.load(key);
        }

        for (const def of this.definitions) {
            if (this.unlocked.has(def.id)) continue;
            let unlocked = false;
            try {
                unlocked = def.check(player, world, minecraft) === true;
            } catch (e) {
                unlocked = false;
            }
            if (unlocked) this.unlock(def.id);
        }

        const now = performance.now();
        if (this.activeToast && now > this.activeToast.until) {
            this.activeToast = null;
        }
        if (!this.activeToast && this.toasts.length > 0) {
            const def = this.toasts.shift();
            this.activeToast = { ...def, until: now + 4000 };
        }
    }
}
