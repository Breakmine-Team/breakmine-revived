import * as THREE from "../../../../../../libraries/three.module.js";
import { getCapeTextureRect, getCapeTextureRegion } from "./CapeTextureLayout.js";

const HALF_WIDTH_TOP = 5;
const HALF_WIDTH_BOTTOM = 5;
const TOP_Y = 16;
const BOTTOM_Y = 0;
const Z_FRONT = 0;
const Z_BACK = 1;

const SHADE_INNER = 0.65;
const SHADE_EDGE = 0.85;

export function createCapeGeometry(textureWidth = 64, textureHeight = 32) {
    const rect = getCapeTextureRect(textureWidth, textureHeight);
    const { u0, u1, vTop, vBottom } = getCapeTextureRegion(textureWidth, textureHeight);

    const colU = (px) => (rect.x + px + 0.5) / textureWidth;
    const rowV = (py) => 1 - (rect.y + py + 0.5) / textureHeight;
    const uLeft = colU(0);
    const uRight = colU(rect.width - 1);
    const vRowTop = rowV(0);
    const vRowBottom = rowV(rect.height - 1);

    const positions = [];
    const uvs = [];
    const colors = [];

    // Each vertex: [x, y, z, u, v]
    const pushQuad = (v1, v2, v3, v4, shade) => {
        const tri = [v1, v2, v3, v1, v3, v4];
        for (const v of tri) {
            positions.push(v[0], v[1], v[2]);
            uvs.push(v[3], v[4]);
            colors.push(shade, shade, shade);
        }
    };

    // Back face (outer side, visible from behind)
    pushQuad(
        [-HALF_WIDTH_TOP, TOP_Y, Z_BACK, u1, vBottom],
        [HALF_WIDTH_TOP, TOP_Y, Z_BACK, u0, vBottom],
        [HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_BACK, u0, vTop],
        [-HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_BACK, u1, vTop],
        1
    );

    // Front face (inner side, visible from the front)
    pushQuad(
        [-HALF_WIDTH_TOP, TOP_Y, Z_FRONT, u1, vBottom],
        [HALF_WIDTH_TOP, TOP_Y, Z_FRONT, u0, vBottom],
        [HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_FRONT, u0, vTop],
        [-HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_FRONT, u1, vTop],
        SHADE_INNER
    );

    // Left side edge
    pushQuad(
        [-HALF_WIDTH_TOP, TOP_Y, Z_FRONT, uLeft, vRowTop],
        [-HALF_WIDTH_TOP, TOP_Y, Z_BACK, uLeft, vRowTop],
        [-HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_BACK, uLeft, vRowBottom],
        [-HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_FRONT, uLeft, vRowBottom],
        SHADE_EDGE
    );

    // Right side edge
    pushQuad(
        [HALF_WIDTH_TOP, TOP_Y, Z_FRONT, uRight, vRowTop],
        [HALF_WIDTH_TOP, TOP_Y, Z_BACK, uRight, vRowTop],
        [HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_BACK, uRight, vRowBottom],
        [HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_FRONT, uRight, vRowBottom],
        SHADE_EDGE
    );

    // Bottom edge
    pushQuad(
        [-HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_FRONT, u0, vRowBottom],
        [HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_FRONT, u1, vRowBottom],
        [HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_BACK, u1, vRowBottom],
        [-HALF_WIDTH_BOTTOM, BOTTOM_Y, Z_BACK, u0, vRowBottom],
        SHADE_EDGE
    );

    // Top edge
    pushQuad(
        [-HALF_WIDTH_TOP, TOP_Y, Z_BACK, u1, vRowTop],
        [HALF_WIDTH_TOP, TOP_Y, Z_BACK, u0, vRowTop],
        [HALF_WIDTH_TOP, TOP_Y, Z_FRONT, u0, vRowTop],
        [-HALF_WIDTH_TOP, TOP_Y, Z_FRONT, u1, vRowTop],
        SHADE_EDGE
    );

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    return geometry;
}
