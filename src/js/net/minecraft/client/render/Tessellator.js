import * as THREE from "../../../../../../libraries/three.module.js";
import EnumBlockFace from "../../util/EnumBlockFace.js";
import { getLiquidBlockCornerHeights } from "./LiquidMeshHelper.js";

// Shared by every compiled material, so one write per frame updates all of the
// water shaders (chunk batches, off-grid fields and item previews alike).
export const waterUniforms = {
    uWaterTime: { value: 0 },
    uWaterReflectivity: { value: 0 },
    uWaterWaviness: { value: 0 },
    uWaterSkyColor: { value: new THREE.Color(0x000000) },
    // Direction from the world towards the sun, written each frame while the
    // sky is drawn. The sun glint needs it to know where to sparkle.
    uWaterSunDir: { value: new THREE.Vector3(0, 1, 0) },
    // three only uploads its own cameraPosition for phong/standard/shader
    // materials, so Lambert water would otherwise read it as (0,0,0) and get a
    // meaningless view direction.
    uWaterCameraPos: { value: new THREE.Vector3() },
    // 1 while the camera is inside a liquid block. The inner faces of liquids
    // only draw at that time, and they draw with more solid alpha.
    uWaterInside: { value: 0 }
};

export function applyTileWrapToShader(shader) {
    shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
    shader.uniforms.uWaterReflectivity = waterUniforms.uWaterReflectivity;
    shader.uniforms.uWaterWaviness = waterUniforms.uWaterWaviness;
    shader.uniforms.uWaterSkyColor = waterUniforms.uWaterSkyColor;
    shader.uniforms.uWaterSunDir = waterUniforms.uWaterSunDir;
    shader.uniforms.uWaterCameraPos = waterUniforms.uWaterCameraPos;
    shader.uniforms.uWaterInside = waterUniforms.uWaterInside;

    shader.vertexShader = shader.vertexShader
        .replace(
            '#include <uv_pars_vertex>',
            '#include <uv_pars_vertex>\nuniform vec3 uWaterCameraPos;\nattribute vec4 aTileRect;\nattribute float aWrap;\nattribute float aBlockLight;\nattribute float aWater;\nattribute float aLiquid;\nattribute vec3 aExcludeTint;\nattribute float aTintExclude;\nvarying vec4 vTileRect;\nvarying float vWrap;\nvarying float vBlockLight;\nvarying float vWater;\nvarying float vLiquid;\nvarying vec3 vWaterPos;\nvarying vec3 vWaterView;\nvarying vec3 vWaterNormal;\nvarying vec3 vExcludeTint;\nvarying float vTintExclude;'
        )
        .replace(
            '#include <uv_vertex>',
            '#include <uv_vertex>\n\tvTileRect = aTileRect;\n\tvWrap = aWrap;\n\tvBlockLight = aBlockLight;\n\tvWater = aWater;\n\tvLiquid = aLiquid;\n\tvWaterPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;\n\tvWaterView = normalize( uWaterCameraPos - vWaterPos );\n\tvec3 waterNormalWorld = mat3( modelMatrix ) * normal;\n\tfloat waterNormalLength = length( waterNormalWorld );\n\tvWaterNormal = waterNormalLength > 0.0001 ? waterNormalWorld / waterNormalLength : vec3( 0.0, 1.0, 0.0 );\n\tvExcludeTint = aExcludeTint;\n\tvTintExclude = aTintExclude;'
        );

    shader.fragmentShader = shader.fragmentShader.replace(
        '#include <uv_pars_fragment>',
        '#include <uv_pars_fragment>\nuniform float uWaterTime;\nuniform float uWaterReflectivity;\nuniform float uWaterWaviness;\nuniform float uWaterInside;\nuniform vec3 uWaterSkyColor;\nuniform vec3 uWaterSunDir;\nvarying vec4 vTileRect;\nvarying float vWrap;\nvarying float vBlockLight;\nvarying float vWater;\nvarying float vLiquid;\nvarying vec3 vWaterPos;\nvarying vec3 vWaterView;\nvarying vec3 vWaterNormal;\nvarying vec3 vExcludeTint;\nvarying float vTintExclude;'
    );

    // Only shaded (lambert) materials have a direct light term to restore, so
    // the emitter lift is skipped for the unlit material.
    if (shader.fragmentShader.indexOf('vLightFront') !== -1) {
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <output_fragment>',
            `// Light from torches, glowstone and lava is already baked into the vertex
	// colours, but the sun's shadow map only removes the direct sunlight, so a
	// lit-up area in shade would fall back to ambient alone. vLightFront is
	// exactly the direct term that getShadowMask() takes away, so adding the
	// removed share back for emitters keeps torch-lit ground bright in shadow
	// without making it brighter than it is in the sun.
	outgoingLight += BRDF_Lambert( diffuseColor.rgb ) * vBlockLight * ( 1.0 - getShadowMask() ) * vLightFront;
#include <output_fragment>`
        );
    }

    shader.fragmentShader = shader.fragmentShader
        .replace(
            '#include <map_fragment>',
            `#ifdef USE_MAP
	vec2 wrappedUv = vUv;
	// vWrap is a mask: 1 wraps U, 2 wraps V, 3 wraps both. Either way the
	// sample is folded back into the face's own tile.
	// A tile holds 16 texels. Stop half a texel short of the tile's far edge:
	// a sample sitting exactly on the boundary lands in the first texel of the
	// neighbouring tile, which is what made large boxes leak across tiles.
	if ( mod( vWrap, 2.0 ) > 0.5 && vTileRect.z > 0.0 ) {
		wrappedUv.x = vTileRect.x + fract( ( vUv.x - vTileRect.x ) / vTileRect.z ) * vTileRect.z;
		wrappedUv.x = min( wrappedUv.x, vTileRect.x + vTileRect.z * ( 31.0 / 32.0 ) );
	}
	if ( vWrap > 1.5 && vTileRect.w > 0.0 ) {
		wrappedUv.y = vTileRect.y + fract( ( vUv.y - vTileRect.y ) / vTileRect.w ) * vTileRect.w;
		wrappedUv.y = min( wrappedUv.y, vTileRect.y + vTileRect.w * ( 31.0 / 32.0 ) );
	}
	// Water drifts: slide the sampled spot around inside the block's own tile
	// with a pair of travelling waves, so the surface ripples instead of sitting
	// still. The offset is computed per fragment from the world position, which
	// keeps neighbouring blocks in phase and hides the quad seams.
	if ( vWater > 0.5 && uWaterWaviness > 0.0 && vTileRect.z > 0.0 && vTileRect.w > 0.0 ) {
		vec2 ripple = vec2(
			sin( vWaterPos.x * 0.9 + vWaterPos.z * 0.5 + uWaterTime * 1.7 ),
			cos( vWaterPos.x * 0.7 - vWaterPos.z * 1.1 + uWaterTime * 1.3 )
		);
		vec2 shift = ripple * ( uWaterWaviness * vTileRect.zw * ( 1.0 / 16.0 ) );
		wrappedUv = vTileRect.xy + fract( ( wrappedUv - vTileRect.xy + shift ) / vTileRect.zw ) * vTileRect.zw;
	}
	vec4 sampledDiffuseColor = texture2D( map, wrappedUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = vec4( mix( pow( sampledDiffuseColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), sampledDiffuseColor.rgb * 0.0773993808, vec3( lessThanEqual( sampledDiffuseColor.rgb, vec3( 0.04045 ) ) ) ), sampledDiffuseColor.w );
	#endif
	diffuseColor *= sampledDiffuseColor;
	if ( vTintExclude > 0.5 ) {
		vec3 texel = sampledDiffuseColor.rgb;
		float maxChannel = max( max( texel.r, texel.g ), texel.b );
		float minChannel = min( min( texel.r, texel.g ), texel.b );
		float chroma = maxChannel - minChannel;
		float gray = 1.0 - smoothstep( 0.04, 0.12, chroma );
		diffuseColor.rgb *= mix( vec3( 1.0 ), vExcludeTint, gray );
	}
#endif`
        );

    // Sky reflection. There is no reflection pass to sample, so water mirrors the
    // current sky colour and fades between the plain shaded surface and that
    // colour with a fresnel term: almost a mirror at grazing angles, barely
    // reflective when looked at straight down.
    shader.fragmentShader = shader.fragmentShader.replace(
        '#include <output_fragment>',
        `if ( vWater > 0.5 && uWaterReflectivity > 0.0 ) {
	float fresnel = pow( 1.0 - abs( vWaterView.y ), 5.0 );
	float reflection = clamp( uWaterReflectivity, 0.0, 1.0 ) * ( 0.15 + 0.85 * fresnel );
	outgoingLight = mix( outgoingLight, uWaterSkyColor, reflection );

	// Sun glint: the water brightens where the mirrored view direction lines up
	// with the sun, which is what puts the bright streak on the reflection.
	// uWaterSunDir points from the world to the sun, so after sunset it faces
	// down and the glint switches itself off.
	if ( uWaterSunDir.y > 0.0 && vWaterNormal.y > 0.35 ) {
		vec3 sunDir = normalize( uWaterSunDir );
		vec3 viewDir = normalize( vWaterView );
		// The ripples above are only a UV slide, so tilt the surface normal with
		// the same waves and the highlight drifts and breaks up on the water.
		vec3 waveNormal = normalize( vec3(
			cos( vWaterPos.x * 0.9 + vWaterPos.z * 0.5 + uWaterTime * 1.7 ) * 0.9 * uWaterWaviness,
			1.0,
			-sin( vWaterPos.x * 0.7 - vWaterPos.z * 1.1 + uWaterTime * 1.3 ) * 1.1 * uWaterWaviness
		) );
		float sunDot = max( dot( reflect( -viewDir, waveNormal ), sunDir ), 0.0 );
		float glint = pow( sunDot, 180.0 ) * 1.6 + pow( sunDot, 24.0 ) * 0.18;
		glint *= smoothstep( 0.0, 0.15, uWaterSunDir.y ) * clamp( uWaterReflectivity, 0.0, 1.0 );
		outgoingLight += vec3( 1.0, 0.97, 0.88 ) * glint;
	}
}
#include <output_fragment>`
    );

    // Liquid faces come in two copies: the outer face (aLiquid 1) and a
    // reversed inner face (aLiquid 2). The inner face only shows while the
    // camera is inside the liquid, and then it blends more solid than the
    // outer face so the liquid wall ahead reads clearly.
    shader.fragmentShader = shader.fragmentShader.replace(
        '#include <output_fragment>',
        `if ( vLiquid > 0.5 ) {
	if ( vLiquid > 1.5 ) {
		if ( uWaterInside < 0.5 ) discard;
		diffuseColor.a = mix( diffuseColor.a, 1.0, 0.8 );
	}
}
#include <output_fragment>`
    );
}




function rotatePoint(x, y, z, pivot, angles) {
    const radians = Math.PI / 180;
    let dx = x - pivot[0];
    let dy = y - pivot[1];
    let dz = z - pivot[2];

    const [angleX, angleY, angleZ] = angles;

    if (angleX !== 0) {
        const cos = Math.cos(angleX * radians);
        const sin = Math.sin(angleX * radians);
        const y2 = dy * cos - dz * sin;
        dz = dy * sin + dz * cos;
        dy = y2;
    }
    if (angleY !== 0) {
        const cos = Math.cos(angleY * radians);
        const sin = Math.sin(angleY * radians);
        const x2 = dx * cos + dz * sin;
        dz = -dx * sin + dz * cos;
        dx = x2;
    }
    if (angleZ !== 0) {
        const cos = Math.cos(angleZ * radians);
        const sin = Math.sin(angleZ * radians);
        const x2 = dx * cos - dy * sin;
        dy = dx * sin + dy * cos;
        dx = x2;
    }

    return [dx + pivot[0], dy + pivot[1], dz + pivot[2]];
}

const NO_PIVOT = [0, 0, 0];

export default class Tessellator {

    static shadows = true;
    static dynamicLights = false;

    // Set by the shader pipeline while a pack is active. It returns the pack
    // material for this mesh, or null to keep the normal one.
    static materialProvider = null;

    constructor() {
        this.litMaterial = new THREE.MeshLambertMaterial({
            side: THREE.FrontSide,
            transparent: true,
            depthTest: true,
            depthWrite: true,
            vertexColors: true
        });

        this.unlitMaterial = new THREE.MeshBasicMaterial({
            side: THREE.FrontSide,
            transparent: true,
            depthTest: true,
            depthWrite: true,
            vertexColors: true
        });

        this.litMaterial.onBeforeCompile = applyTileWrapToShader;
        this.unlitMaterial.onBeforeCompile = applyTileWrapToShader;

        this.shadows = null;

        this.red = 0;
        this.green = 0;
        this.blue = 0;
        this.alpha = 0;

        this.baseRed = 0;
        this.baseGreen = 0;
        this.baseBlue = 0;
        this.baseAlpha = 1;

        this.rotationPivot = null;
        this.rotationFace = null;
        this.rotationAngles = null;

        this.partRotationPivot = null;
        this.partRotationAngles = null;

        this.vertices = [];
        this.uv = [];
        this.colors = [];
        this.tileRects = [];
        this.wraps = [];
        this.tileWrap = null;
        this.tileWrapFlags = 0;
        this.usesTileWrap = false;

        this.isTranslucentPass = false;

        this.blockLight = 0;
        this.blockLights = [];

        this.water = 0;
        this.waters = [];

        // 0 = not a liquid face, 1 = outer liquid face, 2 = inner liquid face.
        this.liquid = 0;
        this.liquids = [];

        // Values the shaderpack programs read: block and sky light, the block
        // id (mc_Entity) and the unlit tint.
        this.light = [0, 15];
        this.blockId = 0;
        this.tint = [1, 1, 1, 1];
        this.lights = [];
        this.blockIds = [];
        this.tints = [];
        // Tint exclusion: tint color and flag stored for each vertex so the
        // shader can tint only the grayscale pixels of a texture.
        this.excludeTint = [1, 1, 1];
        this.excludeFlag = 0;
        this.excludeTints = [];
        this.excludeFlags = [];
        // aLight, aBlockId and aTint are only read by a shaderpack's block
        // material, so the normal chunk mesh does not build them.
        this.packAttributes = false;
        this.hasWater = false;

        // Only the chunk meshes use a shaderpack's materials; entities, items
        // and the sky keep the normal renderer.
        this.useShaderPack = false;
    }

    get material() {
        return this.getLit() ? this.litMaterial : this.unlitMaterial;
    }

    setShadows(enabled) {
        this.shadows = enabled === null ? null : !!enabled;
    }

    static setShadowsEnabled(enabled) {
        Tessellator.shadows = !!enabled;
    }

    static setDynamicLightsEnabled(enabled) {
        Tessellator.dynamicLights = !!enabled;
    }

    getShadows() {
        return this.shadows === null ? Tessellator.shadows : this.shadows;
    }

    getLit() {
        return this.getShadows() || Tessellator.dynamicLights;
    }

    
    static applyTileWrap(material) {
        if (!material) return material;
        material.onBeforeCompile = applyTileWrapToShader;
        material.needsUpdate = true;
        return material;
    }

    bindTexture(texture) {
        this.litMaterial.map = texture;
        this.unlitMaterial.map = texture;
    }

    startDrawing() {
        this.addedVertices = 0;
        this.vertices.length = 0;
        this.uv.length = 0;
        this.colors.length = 0;
        this.tileRects.length = 0;
        this.wraps.length = 0;
        this.tileWrap = null;
        this.tileWrapFlags = 0;
        this.usesTileWrap = false;
        this.isTranslucentPass = false;
        this.blockLights.length = 0;
        this.blockLight = 0;
        this.waters.length = 0;
        this.water = 0;
        this.liquids.length = 0;
        this.liquid = 0;
        this.lights.length = 0;
        this.blockIds.length = 0;
        this.tints.length = 0;
        this.excludeTints.length = 0;
        this.excludeFlags.length = 0;
        this.excludeTint = [1, 1, 1];
        this.excludeFlag = 0;
        this.light = [0, 15];
        this.blockId = 0;
        this.tint = [1, 1, 1, 1];
        this.packAttributes = this.useShaderPack && typeof Tessellator.materialProvider === 'function';
        this.hasWater = false;
        this.clearRotation();
    }

    // Block and sky light in 0..15, as the pack's lightmap coordinates.
    setLight(blockLight, skyLight) {
        const block = Number(blockLight);
        const sky = Number(skyLight);
        this.light = [
            Number.isFinite(block) ? Math.max(0, Math.min(15, block)) : 0,
            Number.isFinite(sky) ? Math.max(0, Math.min(15, sky)) : 15
        ];
    }

    // The id the pack's block.properties gives this block, read as mc_Entity.x.
    setBlockId(id) {
        const value = Number(id);
        this.blockId = Number.isFinite(value) ? value : 0;
    }

    // The block colour and ambient occlusion without any light baked in.
    setTint(red, green, blue, alpha = 1) {
        this.tint = [red, green, blue, alpha];
    }

    // Enable tint exclusion for the next faces: the shader applies this tint
    // to grayscale texels only, so colored pixels keep their own color.
    setTintExclude(enabled, red = 1, green = 1, blue = 1) {
        this.excludeFlag = enabled ? 1 : 0;
        this.excludeTint = enabled ? [red, green, blue] : [1, 1, 1];
    }

    setTileWrap(rect) {
        if (rect !== null && !this.usesTileWrap) {
            const missing = this.addedVertices * 4 - this.tileRects.length;
            for (let i = 0; i < missing; i += 4) {
                this.tileRects.push(0, 0, 1, 1);
                this.wraps.push(0);
            }
            this.usesTileWrap = true;
        }

        this.tileWrap = rect;
        this.tileWrapFlags = rect === null ? 0 : (rect[4] === undefined ? 1 : rect[4]);
    }

    setDepthWrite(value) {
    }

    // Normalised light emitted by nearby blocks (torches, glowstone, lava),
    // stored per vertex so the shader can restore it inside sun shadows.
    setBlockLight(light) {
        let value = Number(light);
        this.blockLight = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    }

    // Marks the following vertices as a liquid surface, which opts them into the
    // rippling and reflective water shading.
    setWaterSurface(isWater) {
        this.water = isWater ? 1 : 0;
    }

    setRenderingPass(isTransparent) {
        this.isTranslucentPass = isTransparent === true;
        this.material.transparent = isTransparent;
        this.material.depthWrite = !isTransparent;
        // Opaque leaves use a cutout texture, so the depth-writing pass still
        // needs alpha testing to discard their transparent pixels.
        this.material.alphaTest = isTransparent ? 0 : 0.5;
    }

    setColorRGB(red, green, blue) {
        this.red = red;
        this.green = green;
        this.blue = blue;
    }

    setColor(red, green, blue, alpha = 1) {
        this.baseRed = red;
        this.baseGreen = green;
        this.baseBlue = blue;
        this.baseAlpha = alpha;
        this.setColorRGB(red, green, blue);
        this.setAlpha(alpha);
    }

    setColorShaded(shading) {
        this.setColorRGB(
            this.baseRed * shading,
            this.baseGreen * shading,
            this.baseBlue * shading
        );
        this.setAlpha(this.baseAlpha);
    }

    multiplyColor(red, green, blue, alpha = 1) {
        this.red *= red;
        this.green *= green;
        this.blue *= blue;
        this.alpha *= alpha;
    }

    setAlpha(alpha) {
        this.alpha = alpha;
    }

    addVertex(x, y, z) {
        this.addedVertices++;

        if (this.partRotationPivot !== null) {
            let turned = rotatePoint(x, y, z, this.partRotationPivot, this.partRotationAngles);
            x = turned[0];
            y = turned[1];
            z = turned[2];
        }

        if (this.rotationPivot !== null) {
            let rotated = this.rotate(x, y, z);
            x = rotated[0];
            y = rotated[1];
            z = rotated[2];
        }

        this.vertices.push(x);
        this.vertices.push(y);
        this.vertices.push(z);

        this.colors.push(this.red);
        this.colors.push(this.green);
        this.colors.push(this.blue);
        this.colors.push(this.alpha);
        this.blockLights.push(this.blockLight);
        this.waters.push(this.water);
        this.liquids.push(this.liquid);
        if (this.packAttributes) {
            this.lights.push(this.light[0] / 15, this.light[1] / 15);
            this.blockIds.push(this.blockId);
            this.tints.push(this.tint[0], this.tint[1], this.tint[2], this.tint[3]);
        }
        this.excludeTints.push(this.excludeTint[0], this.excludeTint[1], this.excludeTint[2]);
        this.excludeFlags.push(this.excludeFlag);

        if (this.water === 1) {
            this.hasWater = true;
        }

        if (this.usesTileWrap) {
            if (this.tileWrap !== null) {
                this.tileRects.push(this.tileWrap[0], this.tileWrap[1], this.tileWrap[2], this.tileWrap[3]);
                this.wraps.push(this.tileWrapFlags);
            } else {
                this.tileRects.push(0, 0, 1, 1);
                this.wraps.push(0);
            }
        }
    }

    setRotation(pivotX, pivotY, pivotZ, faceIndex) {
        this.rotationPivot = [pivotX, pivotY, pivotZ];
        this.rotationFace = faceIndex;
    }

    setBlockRotation(pivotX, pivotY, pivotZ, angleX, angleY, angleZ) {
        this.rotationPivot = [pivotX, pivotY, pivotZ];
        this.rotationFace = 0;
        this.rotationAngles = [angleX, angleY, angleZ];
    }

    clearRotation() {
        this.rotationPivot = null;
        this.rotationFace = null;
        this.rotationAngles = null;
    }

    setPartRotation(pivotX, pivotY, pivotZ, angleX, angleY, angleZ) {
        this.partRotationPivot = [pivotX, pivotY, pivotZ];
        this.partRotationAngles = [angleX, angleY, angleZ];
    }

    clearPartRotation() {
        this.partRotationPivot = null;
        this.partRotationAngles = null;
    }

    rotate(x, y, z) {
        let dx = x - this.rotationPivot[0];
        let dy = y - this.rotationPivot[1];
        let dz = z - this.rotationPivot[2];

        let rx, ry, rz;
        switch (this.rotationFace) {
            case 1:
                rx = dx; ry = -dy; rz = -dz;
                break;
            case 2:
                rx = dx; ry = -dz; rz = dy;
                break;
            case 3:
                rx = dx; ry = dz; rz = -dy;
                break;
            case 4:
                rx = dy; ry = -dx; rz = dz;
                break;
            case 5:
                rx = -dy; ry = dx; rz = dz;
                break;
            default:
                rx = dx; ry = dy; rz = dz;
                break;
        }

        if (this.rotationAngles !== null) {
            const spun = rotatePoint(rx, ry, rz, NO_PIVOT, this.rotationAngles);
            rx = spun[0];
            ry = spun[1];
            rz = spun[2];
        }

        return [rx + this.rotationPivot[0], ry + this.rotationPivot[1], rz + this.rotationPivot[2]];
    }

    addVertexWithUV(x, y, z, u, v) {
        this.addVertex(x, y, z);

        this.uv.push(u);
        this.uv.push(v);
    }

    
    addLiquidFace(world, liquidId, face, chunkX, chunkY, chunkZ, x, y, z, minU, minV, maxU, maxV) {
        const cx = chunkX << 4;
        const cy = chunkY << 4;
        const cz = chunkZ << 4;

        const heights = getLiquidBlockCornerHeights(world, x, y, z, liquidId);
        const h00 = heights.h00;
        const h01 = heights.h01;
        const h10 = heights.h10;
        const h11 = heights.h11;

        let corners;
        switch (face) {
            case EnumBlockFace.TOP:
                corners = [
                    [x, y + h01, z + 1, minU, maxV],
                    [x, y + h00, z, minU, minV],
                    [x + 1, y + h10, z, maxU, minV],
                    [x + 1, y + h11, z + 1, maxU, maxV]
                ];
                break;
            case EnumBlockFace.BOTTOM:
                corners = [
                    [x + 1, y, z + 1, maxU, maxV],
                    [x + 1, y, z, maxU, minV],
                    [x, y, z, minU, minV],
                    [x, y, z + 1, minU, maxV]
                ];
                break;
            case EnumBlockFace.NORTH:
                corners = [
                    [x, y + h00, z, maxU, minV],
                    [x, y, z, maxU, maxV],
                    [x + 1, y, z, minU, maxV],
                    [x + 1, y + h10, z, minU, minV]
                ];
                break;
            case EnumBlockFace.SOUTH:
                corners = [
                    [x, y + h01, z + 1, minU, minV],
                    [x + 1, y + h11, z + 1, maxU, minV],
                    [x + 1, y, z + 1, maxU, maxV],
                    [x, y, z + 1, minU, maxV]
                ];
                break;
            case EnumBlockFace.WEST:
                corners = [
                    [x, y, z, minU, maxV],
                    [x, y + h00, z, minU, minV],
                    [x, y + h01, z + 1, maxU, minV],
                    [x, y, z + 1, maxU, maxV]
                ];
                break;
            case EnumBlockFace.EAST:
                corners = [
                    [x + 1, y + h11, z + 1, minU, minV],
                    [x + 1, y + h10, z, maxU, minV],
                    [x + 1, y, z, maxU, maxV],
                    [x + 1, y, z + 1, minU, maxV]
                ];
                break;
            default:
                return;
        }

        // The front and the back of the quad are both built. The back copy is
        // marked as an inner face, and the shader draws it only while the
        // camera is inside the liquid.
        const previousLiquid = this.liquid;
        const v = (wx, wy, wz, u, vt) => this.addVertexWithUV(wx - cx, wy - cy, wz - cz, u, vt);
        this.liquid = 1;
        for (const corner of corners) v(corner[0], corner[1], corner[2], corner[3], corner[4]);
        this.liquid = 2;
        for (let i = corners.length - 1; i >= 0; i--) {
            const corner = corners[i];
            v(corner[0], corner[1], corner[2], corner[3], corner[4]);
        }
        this.liquid = previousLiquid;
    }

    transformBrightness(brightness) {
        for (let i = 0; i < this.colors.length / 4; i++) {
            this.colors[i * 4 + 0] *= brightness;
            this.colors[i * 4 + 1] *= brightness;
            this.colors[i * 4 + 2] *= brightness;
        }
    }

    draw(group, inThing = false) {
        let badCoordinates = 0;
        for (let i = 0; i < this.vertices.length; i++) {
            if (!Number.isFinite(this.vertices[i])) {
                this.vertices[i] = 0;
                badCoordinates++;
            }
        }
        if (badCoordinates > 0) {
            console.warn(`[Tessellator] ${badCoordinates} non-finite vertex coordinate(s) in ${this.addedVertices} vertices were clamped to 0`);
        }

        let geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.vertices), 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.colors), 4));
        if (this.uv.length > 0) {
            geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
        }
        if (this.usesTileWrap && this.tileRects.length === this.addedVertices * 4) {
            geometry.setAttribute('aTileRect', new THREE.BufferAttribute(new Float32Array(this.tileRects), 4));
            geometry.setAttribute('aWrap', new THREE.BufferAttribute(new Float32Array(this.wraps), 1));
        }
        if (this.getShadows() && this.blockLights.length === this.addedVertices) {
            geometry.setAttribute('aBlockLight', new THREE.BufferAttribute(new Float32Array(this.blockLights), 1));
        }
        if (this.waters.length === this.addedVertices) {
            geometry.setAttribute('aWater', new THREE.BufferAttribute(new Float32Array(this.waters), 1));
        }
        if (this.liquids.length === this.addedVertices) {
            geometry.setAttribute('aLiquid', new THREE.BufferAttribute(new Float32Array(this.liquids), 1));
        }
        if (this.packAttributes) {
            if (this.lights.length === this.addedVertices * 2) {
                geometry.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(this.lights), 2));
            }
            if (this.blockIds.length === this.addedVertices) {
                geometry.setAttribute('aBlockId', new THREE.BufferAttribute(new Float32Array(this.blockIds), 1));
            }
            if (this.tints.length === this.addedVertices * 4) {
                geometry.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(this.tints), 4));
            }
        }
        if (this.excludeTints.length === this.addedVertices * 3) {
            geometry.setAttribute('aExcludeTint', new THREE.BufferAttribute(new Float32Array(this.excludeTints), 3));
        }
        if (this.excludeFlags.length === this.addedVertices) {
            geometry.setAttribute('aTintExclude', new THREE.BufferAttribute(new Float32Array(this.excludeFlags), 1));
        }

        const faces = this.addedVertices / 4;
        const IndexArray = this.addedVertices <= 65535 ? Uint16Array : Uint32Array;
        const index = new IndexArray(faces * 6);
        for (let i = 0, j = 0; i < faces; i++) {
            const vertex = i * 4;
            index[j++] = vertex;
            index[j++] = vertex + 2;
            index[j++] = vertex + 1;
            index[j++] = vertex;
            index[j++] = vertex + 3;
            index[j++] = vertex + 2;
        }
        geometry.setIndex(new THREE.BufferAttribute(index, 1));

        geometry.computeBoundingSphere();

        const packMaterial = this.useShaderPack && typeof Tessellator.materialProvider === 'function'
            ? Tessellator.materialProvider(this)
            : null;

        if (this.getLit() || packMaterial) {
            geometry.computeVertexNormals();
        }

        // A shaderpack reads the normal from aNormal, while the geometry stores
        // it as normal. Both names point at the same buffer.
        if (packMaterial && geometry.attributes.normal && !geometry.attributes.aNormal) {
            geometry.attributes.aNormal = geometry.attributes.normal;
        }

        let material = packMaterial || Tessellator.applyTileWrap(this.material.clone());

        // Blended geometry is drawn without depth writes, so it has to stay out
        // of the shadow map entirely: cutout quads (flowers, doors, rails) would
        // cast solid square shadows over everything, and sampling the shadow map
        // on a transparent surface renders it black.
        let translucent = this.isTranslucentPass;
        let shadows = this.getShadows() && !translucent;

        let mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = shadows;
        mesh.receiveShadow = shadows;
        if (translucent) {
            mesh.userData.isTranslucent = true;
        }
        if (!inThing) group.matrixAutoUpdate = false;
        group.add(mesh);
        return mesh;
    }

    finishDrawing() {
        return this.draw();
    }

}