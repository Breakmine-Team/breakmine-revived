import { loadModelAsset, loadTextureAsset } from "./CustomModel.js";

const MODEL_ASSET = "model/tire/model.obj";
const TEXTURE_ASSET = "model/tire/texture.png";

// The tire was modelled as a wheel standing in the XY plane, a little over one
// block across and half a block thick, with its bottom just below y = 0 and its
// middle at z = -0.25. A block cell is one cube, so the model is shrunk to fit
// inside it and shifted so the wheel is centred on the cell across its axle.
//
// On its axle the wheel hangs low: it is dropped half a block (8 px) below the
// middle of the cell, so the tread reaches down past the bottom of the block
// while the shaft through the hub stays where it is, in the middle. Physics
// reads TIRE_DROP_Y as well, so a machine rolls on the tread that is drawn, and
// the spin turns about the dropped hub instead of orbiting the cell.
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

    // Centre the wheel on the cell, then hang it below the middle by the drop.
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
