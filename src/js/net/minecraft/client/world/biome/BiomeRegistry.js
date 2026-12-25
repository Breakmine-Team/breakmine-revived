import Biome from "./Biome.js";
import { BIOME_DEFINITIONS } from "./BiomeList.js";

const INSTANCES = [];

export class BiomeRegistry {

    static biomes = new Map();

    static init = false;

    static register(biome) {
        this.biomes.set(biome.id, biome);
        this.biomes.set(biome.name.toLowerCase(), biome);
        return biome;
    }

    static getById(id) {
        return this.biomes.get(id);
    }

    static getByName(name) {
        return this.biomes.get(name.toLowerCase());
    }

    static getAll() {
        return Array.from(new Set(this.biomes.values()))
            .filter(b => typeof b === 'object' && b.id !== undefined);
    }

    static create() {
        if (BiomeRegistry.init) {
            return;
        }
        for (const biome of INSTANCES) {
            BiomeRegistry.register(biome);
        }

        BiomeRegistry.init = true;
    }
}

for (const definition of BIOME_DEFINITIONS) {
    const biome = new Biome(
        definition.id,
        definition.name,
        definition.temperature,
        definition.humidity,
        definition
    );
    INSTANCES.push(biome);
    BiomeRegistry[definition.key] = biome;
}

// Old names kept as aliases so existing code keeps working.
BiomeRegistry.SNOWY = BiomeRegistry.ICE_PLAINS;
