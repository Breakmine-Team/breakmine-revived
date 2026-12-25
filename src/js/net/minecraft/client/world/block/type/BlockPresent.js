import Block from "../Block.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import { BlockRegistry } from "../BlockRegistry.js";
import BlockDecorCube from "./BlockDecorCube.js";

// Right clicking the present opens it and reveals a random ore block.
export default class BlockPresent extends BlockDecorCube {

    static ORES = [
        "GOLD_ORE",
        "DIAMOND_ORE",
        "COAL_ORE",
        "IRON_ORE",
        "EMERALD_ORE",
        "SAPPHIRE_ORE",
        "BLUESTONE_ORE",
        "URANIUM_ORE"
    ];

    constructor(id, textureSlotId) {
        super(id, textureSlotId, {
            description: "Present",
            sideTexture: "present_side",
            topTexture: "present_top",
            bottomTexture: "present_bottom",
            sound: Block.sounds.cloth,
            inventoryTab: EnumCreativeInventoryTab.DECORATION
        });
    }

    // Each present gets a fixed random color from its block position. Only
    // the grayscale parts of the present texture take this tint, so the
    // colored ribbon stays its own color.
    getColor(world, x, y, z, face) {
        if (x === undefined || y === undefined || z === undefined) {
            return 0xffffff;
        }

        let hash = Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791);
        hash = Math.imul(hash ^ (hash >>> 15), 2246822519);
        hash = Math.imul(hash ^ (hash >>> 13), 3266489917);
        hash = (hash ^ (hash >>> 16)) >>> 0;

        const hue = (hash % 360) / 360;
        const saturation = 0.65;
        const value = 0.95;
        const hueSection = hue * 6;
        const i = Math.floor(hueSection);
        const f = hueSection - i;
        const p = value * (1 - saturation);
        const q = value * (1 - saturation * f);
        const t = value * (1 - saturation * (1 - f));

        let r, g, b;
        switch (i % 6) {
            case 0: r = value; g = t; b = p; break;
            case 1: r = q; g = value; b = p; break;
            case 2: r = p; g = value; b = t; break;
            case 3: r = p; g = q; b = value; break;
            case 4: r = t; g = p; b = value; break;
            default: r = value; g = p; b = q; break;
        }

        return (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
    }

    tintExcludesColor() {
        return true;
    }

    static pickOre() {
        const key = BlockPresent.ORES[Math.floor(Math.random() * BlockPresent.ORES.length)];
        return BlockRegistry[key] || BlockRegistry.DIAMOND_ORE;
    }

    onMouseButton(world, x, y, z, button) {
        if (button !== 2) {
            return false;
        }

        const ore = BlockPresent.pickOre();
        if (!ore) {
            return false;
        }

        world.setBlockAt(x, y, z, ore.id, 0);

        const minecraft = world.minecraft;
        if (minecraft?.player) {
            minecraft.player.swingArm();
        }
        if (minecraft?.soundManager) {
            minecraft.soundManager.playSound('random.pop', x + 0.5, y + 0.5, z + 0.5, 1.0, 1.0);
        }

        return true;
    }
}
