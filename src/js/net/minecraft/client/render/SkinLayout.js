// Skin layout helpers. Supports legacy 64x32 skins, modern 64x64 skins
// (separate left/right limbs and skin layers) and HD skins that are a whole
// multiple of either layout (128x64, 128x128, 256x256, ...).

export function getSkinLayout(width, height) {
    if (!width || !height) return null;

    const scale = width / 64;
    if (!Number.isInteger(scale) || scale < 1) return null;

    if (height === 32 * scale) return { scale, modern: false };
    if (height === 64 * scale) return { scale, modern: true };
    return null;
}

export function isSlimSkinImage(image, scale = null) {
    if (!image || !image.width || !image.height) return false;

    if (scale === null) {
        const layout = getSkinLayout(image.width, image.height);
        if (!layout || !layout.modern) return false;
        scale = layout.scale;
    }

    try {
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;

        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0);

        // Slim skins leave the extra arm column at (54, 20) transparent.
        const pixel = context.getImageData(54 * scale, 20 * scale, 1, 1).data;
        return pixel[3] === 0;
    } catch (error) {
        return false;
    }
}

export function getSkinMeta(image) {
    const layout = image ? getSkinLayout(image.width, image.height) : null;
    if (!layout) return { modern: false, slim: false, scale: 1 };

    return {
        modern: layout.modern,
        slim: layout.modern && isSlimSkinImage(image, layout.scale),
        scale: layout.scale
    };
}
