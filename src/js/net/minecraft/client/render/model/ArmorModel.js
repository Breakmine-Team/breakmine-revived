import * as THREE from "../../../../../../../libraries/three.module.js";
import Block from "../../world/block/Block.js";

export const ARMOR_COLORS = {
    leather: 0xa06540,
    chainmail: 0x9a9aa2,
    iron: 0xd8d8d8,
    gold: 0xf2cf4a,
    diamond: 0x4fe0d0,
    turtle: 0x2e7d3c
};

const TEXTURE_BASE = "terrain/pack/minecraft/textures/models/armor/";
const textureCache = new Map();
const ARMOR_SLOTS = [36, 37, 38, 39];

function getArmorTexture(minecraft, material, layer) {
    const key = `${material}_layer_${layer}`;
    let texture = textureCache.get(key);
    if (texture) return texture;
    if (!minecraft || typeof minecraft.getThreeTexture !== "function") return null;

    texture = minecraft.getThreeTexture(`${TEXTURE_BASE}${key}.png`);
    if (!texture) return null;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    textureCache.set(key, texture);
    return texture;
}

export function getArmorSignature(inventory) {
    if (!inventory) return "0,0,0,0";
    return ARMOR_SLOTS
        .map(slot => {
            const stack = inventory.getItemInSlot(slot);
            if (!stack || stack.isEmpty()) return 0;
            const color = typeof stack.getColor === 'function' && stack.hasColor?.() ? stack.getColor() : 'none';
            return `${stack.getType()}@${color}`;
        })
        .join(",");
}

export function clearArmor(meshes) {
    for (const mesh of meshes) {
        if (mesh.parent) mesh.parent.remove(mesh);
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) mesh.material.dispose();
    }
    meshes.length = 0;
}

function createMaterial(item, layer, minecraft, stack) {
    const material = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: false,
        alphaTest: 0.5,
        side: THREE.FrontSide
    });

    const texture = getArmorTexture(minecraft, item.material, layer);
    if (texture) {
        material.map = texture;
    }

    let baseColor = 0xffffff;
    if (item.material === "leather") {
        const stackColor = stack && typeof stack.getColor === 'function' ? stack.getColor() : null;
        baseColor = stackColor !== null && stackColor !== undefined ? stackColor : ARMOR_COLORS.leather;
    }
    material.color.setHex(baseColor);
    material.userData.baseColor = baseColor;

    return material;
}

function addBox(bone, x, y, z, width, height, depth, inflate, u, v, mirror, material, brightness, meshes) {
    const geometry = new THREE.BoxGeometry(
        width + inflate * 2,
        height + inflate * 2,
        depth + inflate * 2
    );

    const rects = [
        [u + depth + width, v + depth, depth, height],                 
        [u, v + depth, depth, height],                                 
        [u + depth + width, v, width, depth],                          
        [u + depth, v, width, depth],                                  
        [u + depth + width + depth, v + depth, width, height],         
        [u + depth, v + depth, width, height]                          
    ];

    if (mirror) {
        const plusX = rects[0];
        rects[0] = rects[1];
        rects[1] = plusX;
    }

    const uv = geometry.getAttribute("uv");
    for (let face = 0; face < 6; face++) {
        const [x0, y0, rw, rh] = rects[face];
        const isSide = face !== 2 && face !== 3;
        for (let corner = 0; corner < 4; corner++) {
            const index = face * 4 + corner;
            const localU = uv.getX(index);
            const localV = uv.getY(index);
            if (isSide) {
                const fx = mirror ? localU : 1 - localU;
                const px = x0 + fx * rw;
                const py = y0 + localV * rh;
                uv.setXY(index, px / 64, 1 - py / 32);
            } else {
                const fx = mirror ? 1 - localU : localU;
                const px = x0 + fx * rw;
                const py = y0 + (1 - localV) * rh;
                uv.setXY(index, px / 64, 1 - py / 32);
            }
        }
    }
    uv.needsUpdate = true;

    const count = geometry.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    colors.fill(brightness);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x + width / 2, y + height / 2, z + depth / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    bone.add(mesh);
    meshes.push(mesh);
}

export function attachArmor(model, inventory, brightness, meshes, minecraft) {
    clearArmor(meshes);
    if (!model || !inventory) return;

    const pieces = {};
    for (const slot of ARMOR_SLOTS) {
        const stack = inventory.getItemInSlot(slot);
        if (!stack || stack.isEmpty()) continue;
        const item = Block.getById(stack.getType());
        if (item && item.armorSlot) {
            pieces[item.armorSlot] = { item, stack };
        }
    }

    const lit = typeof brightness === "number" && Number.isFinite(brightness) ? brightness : 1;

    if (pieces.helmet) {
        const material = createMaterial(pieces.helmet.item, 1, minecraft, pieces.helmet.stack);
        addBox(model.head.bone, -4, -8, -4, 8, 8, 8, 0.75, 0, 0, false,
            material, lit, meshes);
    }

    if (pieces.chestplate) {
        const material = createMaterial(pieces.chestplate.item, 1, minecraft, pieces.chestplate.stack);
        addBox(model.body.bone, -4, 0, -2, 8, 12, 4, 0.6, 16, 16, false,
            material, lit, meshes);
        addBox(model.rightArm.bone, -3, -2, -2, 4, 12, 4, 0.5, 40, 16, true,
            material, lit, meshes);
        addBox(model.leftArm.bone, -1, -2, -2, 4, 12, 4, 0.5, 40, 16, false,
            material, lit, meshes);
    }

    if (pieces.leggings) {
        const material = createMaterial(pieces.leggings.item, 2, minecraft, pieces.leggings.stack);
        addBox(model.body.bone, -4, 0, -2, 8, 12, 4, 0.5, 16, 16, false,
            material, lit, meshes);
        addBox(model.rightLeg.bone, -2, 0, -2, 4, 12, 4, 0.5, 0, 16, false,
            material, lit, meshes);
        addBox(model.leftLeg.bone, -2, 0, -2, 4, 12, 4, 0.5, 0, 16, true,
            material, lit, meshes);
    }

    if (pieces.boots) {
        const material = createMaterial(pieces.boots.item, 1, minecraft, pieces.boots.stack);
        addBox(model.rightLeg.bone, -2, 0, -2, 4, 12, 4, 0.75, 0, 16, false,
            material, lit, meshes);
        addBox(model.leftLeg.bone, -2, 0, -2, 4, 12, 4, 0.75, 0, 16, true,
            material, lit, meshes);
    }
}
