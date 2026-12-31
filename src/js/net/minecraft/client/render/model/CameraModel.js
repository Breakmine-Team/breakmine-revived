import { loadModelAsset, loadTextureAsset } from "./CustomModel.js";

const MODEL_ASSET = "model/camera/model.obj";
const TEXTURE_ASSET = "model/camera/texture.png";

let fittedCameraModel = null;

export default function getCameraModel() {
    if (fittedCameraModel !== null) {
        return fittedCameraModel;
    }

    const model = loadModelAsset(MODEL_ASSET);
    if (model === null) {
        return null;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const face of model.faces) {
        for (const vertex of face.vertices) {
            minX = Math.min(minX, vertex.position[0]);
            maxX = Math.max(maxX, vertex.position[0]);
            minZ = Math.min(minZ, vertex.position[2]);
            maxZ = Math.max(maxZ, vertex.position[2]);
        }
    }

    const shiftX = -(minX + maxX) * 0.5;
    const shiftZ = -(minZ + maxZ) * 0.5;

    const BACK_SHIFT = 3 / 16;
    const UP_SHIFT = 6 / 16;

    for (const face of model.faces) {
        for (const vertex of face.vertices) {
            vertex.position[0] += shiftX;
            vertex.position[2] += shiftZ;

            vertex.position[0] = -vertex.position[0];
            vertex.position[2] = -vertex.position[2];

            vertex.position[0] += BACK_SHIFT;
            vertex.position[1] += UP_SHIFT;
        }
    }

    fittedCameraModel = model;
    return fittedCameraModel;
}

export function getCameraTexture() {
    return loadTextureAsset(TEXTURE_ASSET);
}
