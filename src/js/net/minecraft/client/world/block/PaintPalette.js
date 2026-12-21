const HUE_NAMES = [
    "Red", "Vermilion", "Orange", "Amber",
    "Yellow", "Chartreuse", "Green", "Emerald",
    "Teal", "Cyan", "Azure", "Blue",
    "Indigo", "Violet", "Magenta", "Rose"
];

function hsvToRgb(hue, saturation, value) {
    const chroma = value * saturation;
    const h = (((hue % 360) + 360) % 360) / 60;
    const second = chroma * (1 - Math.abs((h % 2) - 1));
    const match = value - chroma;

    let red = 0;
    let green = 0;
    let blue = 0;
    if (h < 1) {
        [red, green, blue] = [chroma, second, 0];
    } else if (h < 2) {
        [red, green, blue] = [second, chroma, 0];
    } else if (h < 3) {
        [red, green, blue] = [0, chroma, second];
    } else if (h < 4) {
        [red, green, blue] = [0, second, chroma];
    } else if (h < 5) {
        [red, green, blue] = [second, 0, chroma];
    } else {
        [red, green, blue] = [chroma, 0, second];
    }

    return (Math.round((red + match) * 255) << 16)
        | (Math.round((green + match) * 255) << 8)
        | Math.round((blue + match) * 255);
}

// Colors a painted block is multiplied by when it is drawn. White is the
// undyed swatch: painting with it strips a color back off.
export default class PaintPalette {

    static COLORS = [
        { name: "White", color: 0xffffff, undyed: true },
        ...HUE_NAMES.map((name, index) => ({
            name: name,
            color: hsvToRgb(index * 360 / HUE_NAMES.length, 0.75, 1.0)
        })),
        { name: "Black", color: 0x1d1d21 },
        { name: "Grey", color: 0x808080 }
    ];

    static get size() {
        return PaintPalette.COLORS.length;
    }

    static normalize(index) {
        const value = Math.trunc(Number(index) || 0);
        return ((value % PaintPalette.size) + PaintPalette.size) % PaintPalette.size;
    }

    static get(index) {
        return PaintPalette.COLORS[PaintPalette.normalize(index)];
    }

    static getName(index) {
        return PaintPalette.get(index).name;
    }

    static getColor(index) {
        return PaintPalette.get(index).color;
    }

    static isUndyed(index) {
        return PaintPalette.get(index).undyed === true;
    }

    static next(index, step) {
        return PaintPalette.normalize(PaintPalette.normalize(index) + Math.sign(step || 0));
    }
}
