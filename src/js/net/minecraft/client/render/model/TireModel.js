import { loadModelAsset, loadTextureAsset } from "./CustomModel.js";

const MODEL_ASSET = "model/tire/model.obj";
const TEXTURE_ASSET = "model/tire/texture.png";

export const TIRE_DROP_Y = 0.5;

const MODEL_SCALE = 0.78;
const MODEL_BOTTOM_Y = -0.0063164127594282915;
const MODEL_CENTER_Z = -0.25;

let fittedTireModel = null;

export default function getTireModel() {
    if (fittedTireModel !== null) {
        return fittedTireModel;
    }

    const model = loadModelAsset(MODEL_ASSET);
    if (model === null) {
        return null;
    }

    let minY = Infinity;
    let maxY = -Infinity;

    for (const face of model.faces) {
        for (const vertex of face.vertices) {
            vertex.position[0] *= MODEL_SCALE;
            vertex.position[1] = (vertex.position[1] - MODEL_BOTTOM_Y) * MODEL_SCALE;
            vertex.position[2] = (vertex.position[2] - MODEL_CENTER_Z) * MODEL_SCALE;

            minY = Math.min(minY, vertex.position[1]);
            maxY = Math.max(maxY, vertex.position[1]);
        }
    }

    const shiftY = 0.5 - (minY + maxY) * 0.5 - TIRE_DROP_Y;
    for (const face of model.faces) {
        for (const vertex of face.vertices) {
            vertex.position[1] += shiftY;
        }
    }

    fittedTireModel = model;
    return fittedTireModel;
}

export function getTireTexture() {
    return loadTextureAsset(TEXTURE_ASSET);
}
