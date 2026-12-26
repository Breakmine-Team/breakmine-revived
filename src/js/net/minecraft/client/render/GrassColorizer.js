export default class GrassColorizer {

    constructor(minecraft) {
        this.texture = minecraft.resources["misc/grasscolor.png"];

        this.bitMap = this.createBitMap(this.texture);
    }

    getColor(temperature, humidity) {
        // Biome temperatures run from -0.5 (cold taiga) to 2.0 (desert/mesa).
        // The color map covers 0 to 1, so clamp before sampling it.
        temperature = Math.max(0.0, Math.min(1.0, temperature));
        humidity = Math.max(0.0, Math.min(1.0, humidity));
        humidity *= temperature;

        let x = Math.floor((1.0 - temperature) * 255);
        let y = Math.floor((1.0 - humidity) * 255);

        let index = (x + y * this.texture.width) * 4
        if (index >= this.bitMap.length) {
            return -65281;
        }

        let red = this.bitMap[index];
        let green = this.bitMap[index + 1];
        let blue = this.bitMap[index + 2];

        return red << 16 | green << 8 | blue;
    }

    createBitMap(img) {
        let canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        canvas.getContext('2d').drawImage(img, 0, 0, img.width, img.height);
        return canvas.getContext('2d').getImageData(0, 0, img.width, img.height).data;
    }

}