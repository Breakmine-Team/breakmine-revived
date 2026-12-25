export default class Biome {

    constructor(id, name, temperature, humidity, options = {}) {
        this.id = id;
        this.name = name;
        this.temperature = temperature;
        this.humidity = humidity;

        this.color = options.color ?? 0xffffff;
        this.topBlock = options.topBlock ?? 'GRASS';
        this.fillerBlock = options.fillerBlock ?? 'DIRT';
        this.enableSnow = options.enableSnow ?? false;
        this.enableRain = options.enableRain ?? true;
        this.minHeight = options.minHeight ?? 0.1;
        this.maxHeight = options.maxHeight ?? 0.3;

        this.mesa = options.mesa ?? false;
        this.tree = options.tree ?? null;
        this.trees = options.trees ?? 0;
        this.grassColor = options.grassColor ?? null;
        this.foliageColor = options.foliageColor ?? null;
    }

    getTemperature() {
        return this.temperature;
    }

    getHumidity() {
        return this.humidity;
    }

    getColor() {
        return this.color;
    }

    getGrassColor() {
        return this.grassColor;
    }

    getFoliageColor() {
        return this.foliageColor;
    }

    isMesa() {
        return this.mesa;
    }

    getTopBlock() {
        return this.topBlock;
    }

    getFillerBlock() {
        return this.fillerBlock;
    }

    isSnowyBiome() {
        return this.enableSnow;
    }

    isSnowy() {
        return this.enableSnow;
    }

    canRain() {
        return this.enableRain;
    }
}
