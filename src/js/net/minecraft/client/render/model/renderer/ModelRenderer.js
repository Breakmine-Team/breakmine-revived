import Polygon from "./Polygon.js";
import Vertex from "./Vertex.js";
import * as THREE from "../../../../../../../../libraries/three.module.js";

export default class ModelRenderer {

    constructor(name, textureWidth, textureHeight) {
        this.name = name;

        this.textureWidth = textureWidth;
        this.textureHeight = textureHeight;

        this.textureOffsetX = 0;
        this.textureOffsetY = 0;

        // Resolution multiplier for HD skins. Texture offsets are already
        // multiplied by this, so the box UV sizes must be too.
        this.textureScale = 1;

        this.rotateAngleX = 0;
        this.rotateAngleY = 0;
        this.rotateAngleZ = 0;

        this.rotationPointX = 0;
        this.rotationPointY = 0;
        this.rotationPointZ = 0;

        this.scaleX = 1;
        this.scaleY = 1;
        this.scaleZ = 1;

        this.cubes = [];
        this.overlayCubes = [];
        this.children = [];

        this.bone = new THREE.Object3D();
    }

    setTextureOffset(textureOffsetX, textureOffsetY) {
        this.textureOffsetX = textureOffsetX;
        this.textureOffsetY = textureOffsetY;
        return this;
    }

    setTextureSize(width, height) {
        this.textureWidth = width;
        this.textureHeight = height;
        return this;
    }

    setTextureScale(scale) {
        this.textureScale = Math.max(1, Math.trunc(Number(scale)) || 1);
        return this;
    }

    setRotationPoint(x, y, z) {
        this.rotationPointX = x;
        this.rotationPointY = y;
        this.rotationPointZ = z;
        return this;
    }

    setRotationAngle(x, y, z) {
        this.rotateAngleX = x;
        this.rotateAngleY = y;
        this.rotateAngleZ = z;
        return this;
    }

    setScale(x, y, z) {
        this.scaleX = x;
        this.scaleY = y;
        this.scaleZ = z;
        return this;
    }

    addBox(offsetX, offsetY, offsetZ, width, height, depth, inflate = 0, mirror = false) {
        this._addBoxTo(this.cubes, offsetX, offsetY, offsetZ, width, height, depth, inflate, mirror);
        return this;
    }

    addOverlayBox(offsetX, offsetY, offsetZ, width, height, depth, inflate = 0, mirror = false) {
        this._addBoxTo(this.overlayCubes, offsetX, offsetY, offsetZ, width, height, depth, inflate, mirror);
        return this;
    }

    _addBoxTo(target, offsetX, offsetY, offsetZ, width, height, depth, inflate = 0, mirror = false) {
        let polygons = [];

        // The inflate value grows the box for overlay layers but the texture
        // layout still uses the original box size.
        const grow = Number(inflate) || 0;
        const gx = offsetX - grow;
        const gy = offsetY - grow;
        const gz = offsetZ - grow;
        const gw = width + grow * 2;
        const gh = height + grow * 2;
        const gd = depth + grow * 2;

        let x = gx + gw;
        let y = gy + gh;
        let z = gz + gd;

        let vertexBottom1 = new Vertex(gx, gy, gz);
        let vertexBottom2 = new Vertex(x, gy, gz);
        let vertexBottom3 = new Vertex(gx, gy, z);
        let vertexBottom4 = new Vertex(x, gy, z);

        let vertexTop1 = new Vertex(x, y, z);
        let vertexTop2 = new Vertex(gx, y, z);
        let vertexTop3 = new Vertex(x, y, gz);
        let vertexTop4 = new Vertex(gx, y, gz);

        const createPolygon = (vertices, minU, minV, maxU, maxV) => {
            const uStart = mirror ? maxU : minU;
            const uEnd = mirror ? minU : maxU;
            return new Polygon(vertices, uStart, minV, uEnd, maxV, this.textureWidth, this.textureHeight);
        };

        const scale = this.textureScale;
        const depthU = depth * scale;
        const widthU = width * scale;
        const heightU = height * scale;

        const plusXMinU = mirror ? this.textureOffsetX : this.textureOffsetX + depthU + widthU;
        const minusXMinU = mirror ? this.textureOffsetX + depthU + widthU : this.textureOffsetX;

        polygons[0] = createPolygon(
            [vertexBottom4, vertexBottom2, vertexTop3, vertexTop1],
            plusXMinU,
            this.textureOffsetY + depthU,
            plusXMinU + depthU,
            this.textureOffsetY + depthU + heightU
        );

        polygons[1] = createPolygon(
            [vertexBottom1, vertexBottom3, vertexTop2, vertexTop4],
            minusXMinU,
            this.textureOffsetY + depthU,
            minusXMinU + depthU,
            this.textureOffsetY + depthU + heightU
        );

        polygons[2] = createPolygon(
            [vertexBottom4, vertexBottom3, vertexBottom1, vertexBottom2],
            this.textureOffsetX + depthU,
            this.textureOffsetY,
            this.textureOffsetX + depthU + widthU,
            this.textureOffsetY + depthU
        );

        polygons[3] = createPolygon(
            [vertexTop3, vertexTop4, vertexTop2, vertexTop1],
            this.textureOffsetX + depthU + widthU,
            this.textureOffsetY,
            this.textureOffsetX + depthU + widthU + widthU,
            this.textureOffsetY + depthU
        );

        polygons[4] = createPolygon(
            [vertexBottom2, vertexBottom1, vertexTop4, vertexTop3],
            this.textureOffsetX + depthU,
            this.textureOffsetY + depthU,
            this.textureOffsetX + depthU + widthU,
            this.textureOffsetY + depthU + heightU
        );

        polygons[5] = createPolygon(
            [vertexBottom3, vertexBottom4, vertexTop1, vertexTop2],
            this.textureOffsetX + depthU + widthU + depthU,
            this.textureOffsetY + depthU,
            this.textureOffsetX + depthU + widthU + depthU + widthU,
            this.textureOffsetY + depthU + heightU
        );

        polygons[0].shading = 0.6; 
        polygons[1].shading = 0.6; 
        polygons[2].shading = 1.0; 
        polygons[3].shading = 0.5; 
        polygons[4].shading = 0.8; 
        polygons[5].shading = 0.8; 

        target.push(polygons);
    }

    addChild(model) {
        this.children.push(model);
    }

    removeChild(model) {
        let index = this.children.indexOf(model);
        if (index !== -1) {
            this.children.splice(index, 1);
        }
    }

    getModelByName(name) {
        if (this.name === name) {
            return this;
        }

        for (const child of this.children) {
            let innerResult = child.getModelByName(name);
            if (innerResult != null) {
                return innerResult;
            }
        }

        return null;
    }

    rebuild(tessellator, group) {
        for (const child of this.bone.children) {
            child.traverse(node => {
                if (!node.isMesh) return;
                if (node.geometry) node.geometry.dispose();
                if (node.material) {
                    if (Array.isArray(node.material)) node.material.forEach(material => material.dispose());
                    else node.material.dispose();
                }
            });
        }
        this.bone.clear();

        tessellator.startDrawing();
        for (let i = 0; i < this.cubes.length; i++) {
            let polygons = this.cubes[i];

            for (let face = 0; face < 6; face++) {
                let polygon = polygons[face];
                polygon.render(tessellator);
            }
        }
        tessellator.draw(this.bone);

        if (this.overlayCubes.length > 0) {
            tessellator.startDrawing();
            for (let i = 0; i < this.overlayCubes.length; i++) {
                let polygons = this.overlayCubes[i];

                for (let face = 0; face < 6; face++) {
                    let polygon = polygons[face];
                    polygon.render(tessellator);
                }
            }
            let overlayMesh = tessellator.draw(this.bone);
            if (overlayMesh) {
                overlayMesh.userData.overlay = true;
                overlayMesh.renderOrder = 1;
                if (overlayMesh.material) {
                    // Skin layers need real blending so semi-transparent pixels
                    // stay semi-transparent. Only fully clear pixels are cut.
                    overlayMesh.material.alphaTest = 0.01;
                    overlayMesh.material.transparent = true;
                    overlayMesh.material.depthWrite = false;
                    overlayMesh.material.needsUpdate = true;
                }
            }
        }

        for (let i = 0; i < this.children.length; i++) {
            let child = this.children[i];
            child.rebuild(tessellator, this.bone);
        }

        group.add(this.bone);
    }

    render() {
        this.bone.position.setX(this.rotationPointX);
        this.bone.position.setY(this.rotationPointY);
        this.bone.position.setZ(this.rotationPointZ);

        this.bone.rotation.order = 'ZYX';
        this.bone.rotation.x = this.rotateAngleX;
        this.bone.rotation.y = this.rotateAngleY;
        this.bone.rotation.z = this.rotateAngleZ;

        this.bone.scale.setX(this.scaleX);
        this.bone.scale.setY(this.scaleY);
        this.bone.scale.setZ(this.scaleZ);

        for (let i = 0; i < this.children.length; i++) {
            let child = this.children[i];
            child.render();
        }

        this.bone.updateMatrix();
    }

    clone() {
        let modelRenderer = new ModelRenderer(this.name, this.textureWidth, this.textureHeight);
        modelRenderer.bone = this.bone.clone();
        modelRenderer.textureOffsetX = this.textureOffsetX;
        modelRenderer.textureOffsetY = this.textureOffsetY;
        modelRenderer.textureScale = this.textureScale;
        modelRenderer.cubes = this.cubes;
        modelRenderer.overlayCubes = this.overlayCubes;
        modelRenderer.copyTransformOf(this);

        for (let i = 0; i < this.children.length; i++) {
            let child = this.children[i];
            modelRenderer.addChild(child.clone());
        }

        return modelRenderer;
    }

    copyTransformOf(modelRenderer) {
        this.rotationPointX = modelRenderer.rotationPointX;
        this.rotationPointY = modelRenderer.rotationPointY;
        this.rotationPointZ = modelRenderer.rotationPointZ;
        this.scaleX = modelRenderer.scaleX;
        this.scaleY = modelRenderer.scaleY;
        this.scaleZ = modelRenderer.scaleZ;
        this.rotateAngleX = modelRenderer.rotateAngleX;
        this.rotateAngleY = modelRenderer.rotateAngleY;
        this.rotateAngleZ = modelRenderer.rotateAngleZ;
    }
}