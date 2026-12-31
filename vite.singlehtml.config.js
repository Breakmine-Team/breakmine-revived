import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import fs from "fs";
import path from "path";
import { betaVersionDefines, betaVersionPlugin } from "./scripts/beta-version.js";

function copyResourcesPlugin() {
    return {
        name: "copy-resources",
        closeBundle() {
            const src = path.resolve(__dirname, "src/resources");
            const dest = path.resolve(__dirname, "dist-single/src/resources");
            if (fs.existsSync(src)) {
                fs.cpSync(src, dest, { recursive: true });
            }
        },
    };
}

function forceBrowserFsPlugin() {
    return {
        name: "force-browser-fs",
        transform(code, id) {
            if (id.includes('IsomorphicFilesystem.js')) {
                console.log('[force-browser-fs] Transforming IsomorphicFilesystem.js');
                // Force isNode to false for singlefile builds
                // Replace the entire isNode detection and nodeFs initialization
                const transformed = code.replace(
                    /\/\/ Node\.js detection[\s\S]*?nodePath = null;/,
                    '// Node.js detection - forced to false for singlefile build\nconst isNode = false;\nlet nodeFs = null;\nlet nodeFsSync = null;\nlet nodePath = null;'
                );
                console.log('[force-browser-fs] Transformation applied');
                return transformed;
            }
            return null;
        },
    };
}

/**
 * The single-file build is published as just index.html (see
 * scripts/publish-single.js), so nothing in src/resources travels with it. The
 * easter egg's encrypted clip is embedded as base64 instead of being fetched;
 * index.html reads window.__mysteryClip when it exists.
 */
function inlineMysteryClipPlugin() {
    return {
        name: "inline-mystery-clip",
        transformIndexHtml(html) {
            const clipPath = path.resolve(__dirname, "src/resources/mystery.enc");
            if (!fs.existsSync(clipPath)) return html;

            const base64 = fs.readFileSync(clipPath).toString("base64");
            return {
                html,
                tags: [
                    {
                        tag: "script",
                        injectTo: "head-prepend",
                        children: `window.__mysteryClip = "${base64}";`,
                    },
                ],
            };
        },
    };
}

/**
 * The title-screen panorama video is fetched from src/resources/safe.mp4 in the
 * normal build, but a single-file page ships on its own with no resources
 * folder. Embed the clip as base64 and let GuiMainMenu read it from
 * window.__panoramaVideo when it exists.
 */
function inlinePanoramaVideoPlugin() {
    return {
        name: "inline-panorama-video",
        transformIndexHtml(html) {
            const videoPath = path.resolve(__dirname, "src/resources/safe.mp4");
            if (!fs.existsSync(videoPath)) return html;

            const base64 = fs.readFileSync(videoPath).toString("base64");
            return {
                html,
                tags: [
                    {
                        tag: "script",
                        injectTo: "head-prepend",
                        children: `window.__panoramaVideo = "${base64}";`,
                    },
                ],
            };
        },
    };
}

/**
 * A single-file page is opened from disk or served on its own, so the icon
 * links that point at src/resources (or at breakmine.com) have nothing to load.
 * Embed the .ico as a data URI instead, and rewrite every <link rel="icon"> /
 * "shortcut icon" / "apple-touch-icon" tag to it.
 */
function inlineFaviconPlugin() {
    const iconPath = path.resolve(__dirname, "src/resources/favicon.ico");

    return {
        name: "inline-favicon",
        transformIndexHtml(html) {
            if (!fs.existsSync(iconPath)) return html;
            const dataUri = "data:image/x-icon;base64," + fs.readFileSync(iconPath).toString("base64");

            return html.replace(/<link\b[^>]*>/gi, (tag) => {
                const rel = /rel=["'](shortcut icon|icon|apple-touch-icon)["']/i.exec(tag);
                if (!rel) return tag;
                return `<link rel="${rel[1]}" type="image/x-icon" href="${dataUri}">`;
            });
        },
        closeBundle() {
            // Delete the favicon file that was generated
            const faviconPath = path.resolve(__dirname, "dist-single/favicon-*.ico");
            try {
                const files = fs.readdirSync(path.resolve(__dirname, "dist-single"));
                for (const file of files) {
                    if (file.startsWith('favicon-') && file.endsWith('.ico')) {
                        fs.unlinkSync(path.resolve(__dirname, "dist-single", file));
                    }
                }
            } catch (e) {
                // Ignore if file doesn't exist
            }
        },
    };
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Inline the built Web Worker bundles into the HTML.
 *
 * A single-file build has nowhere to put `integrated.worker-<hash>.js`, so each
 * worker becomes a Blob URL created by a small classic script injected into
 * <head>, and every reference to the worker file in the bundle is pointed at
 * that global. Three things matter here, two of them learned the hard way:
 *
 *  - The reference has to be replaced *with its quotes*. Vite emits
 *    `new URL("integrated.worker-<hash>.js", import.meta.url)`, so replacing
 *    only the file name left the quotes in place and the bundle handed the
 *    literal string "__inlineWorkerUrl" to `new Worker`, which resolved to
 *    `<page>/__inlineWorkerUrl` and 404'd.
 *  - The payload is embedded as base64, not pasted into a template literal.
 *    Escaping a bundle into a template string means every backtick, backslash
 *    and `${` has to survive, and the whole file travels through a JS string
 *    literal; base64 is byte-exact and needs no escaping.
 *  - Workers Vite inlined by itself (it does that for a worker referenced
 *    through a variable) arrive as `data:text/javascript;base64,...`. A data:
 *    URL is not same-origin, so module workers are rejected there; they are
 *    re-registered as Blob URLs so both workers load the same way.
 *
 * Workers are also forced to the *classic* type. A single-file build is usually
 * opened straight from disk (`file://`), where the document origin is opaque
 * and a module worker - fetched in same-origin mode - cannot be loaded at all:
 * the constructor succeeds and the worker then fires `error` with an empty
 * message. Classic workers are not fetched under that restriction, which is
 * what makes a Blob URL work on `file://`. `worker.format: 'iife'` below keeps
 * the bundles valid classic scripts, and the wrapper below drops the
 * `{ type: 'module' }` the sources ask for.
 */
function inlineWorkerPlugin({ shrinkImages }) {
    const GLOBAL = '__breakmineWorkerBlobs';

    return {
        name: "inline-worker",
        async closeBundle() {
            const distDir = path.resolve(__dirname, "dist-single");
            const htmlPath = path.join(distDir, "index.html");
            if (!fs.existsSync(htmlPath)) return;

            try {
                let html = fs.readFileSync(htmlPath, "utf-8");
                const blobs = [];
                const usedNames = new Set();

                const uniqueName = (candidate) => {
                    const base = candidate.replace(/[^A-Za-z0-9_$]/g, '_') || 'worker';
                    let name = base;
                    let suffix = 1;
                    while (usedNames.has(name)) name = `${base}_${suffix++}`;
                    usedNames.add(name);
                    return name;
                };

                // 1. Worker chunks Vite emitted as separate files.
                for (const file of fs.readdirSync(distDir)) {
                    if (!file.endsWith('.js') || !/worker/i.test(file)) continue;

                    const name = uniqueName(file.replace(/\.worker.*\.js$/i, ''));
                    // A worker bundle reaches the resource map through the block
                    // registry, so it carries its own copy of every texture.
                    // Shrink that copy before it is base64'd: three workers at
                    // 25 MB each is what pushed the page past GitHub's hard
                    // 100 MB file limit (see createImageShrinker).
                    const source = await shrinkImages(
                        fs.readFileSync(path.join(distDir, file), 'utf8'),
                        file
                    );
                    const base64 = Buffer.from(source, 'utf8').toString('base64');
                    blobs.push({ name, base64 });

                    // Quote classes on both sides: Vite emits a plain string,
                    // rolldown emits a template literal.
                    const reference = new RegExp(`(["'\`])${escapeRegExp(file)}(["'\`])`, 'g');
                    html = html.replace(reference, `${GLOBAL}.${name}`);

                    fs.unlinkSync(path.join(distDir, file));
                }

                // 2. Workers Vite already inlined as data: URLs.
                const dataUrls = new Map();
                html = html.replace(
                    /(["'`])data:text\/javascript;base64,([A-Za-z0-9+/=]+)\1/g,
                    (match, quote, base64) => {
                        let name = dataUrls.get(base64);
                        if (!name) {
                            name = uniqueName('worker');
                            dataUrls.set(base64, name);
                            blobs.push({ name, base64 });
                        }
                        return `${GLOBAL}.${name}`;
                    }
                );

                if (blobs.length === 0) return;

                const registrations = blobs
                    .map((entry) => `    register(${JSON.stringify(entry.name)}, '${entry.base64}');`)
                    .join('\n');

                const injectedScript = `
<script>
(function () {
    const workers = {};
    window.${GLOBAL} = workers;

    function register(name, base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        workers[name] = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    }

${registrations}

    // The workers in this bundle are classic scripts (worker.format: 'iife'),
    // and classic is the only type a file:// page can load.
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
        constructor(url, options) {
            super(url, Object.assign({}, options, { type: 'classic' }));
        }
    };
})();
</script>`;

                // Not the first </head>: the whole bundle is inlined above it,
                // and bundle strings can carry markup of their own (a game file's
                // HTML template, for one). Injecting at the first match spliced
                // this script into the middle of a JS string, which breaks the
                // bundle into "Unexpected token '<'" / "Unexpected end of input".
                // The document's own head end is the last one.
                const headEnd = html.lastIndexOf("</head>");
                const withWorkers = headEnd === -1
                    ? html
                    : html.slice(0, headEnd) + injectedScript + html.slice(headEnd);
                fs.writeFileSync(htmlPath, withWorkers);
                console.log(`[inline-worker] Inlined ${blobs.length} worker bundle(s): ${blobs.map((entry) => entry.name).join(', ')}`);
            } catch (e) {
                console.error('[inline-worker] Failed to inline worker:', e);
            }
        },
    };
}

/**
 * Single-file size is dominated by inlined images: the title-screen panorama
 * faces alone are ~16 MB of PNG, which base64 turns into ~21.8 MB of text.
 * Those are photographs, so WebP compresses them ~10x; the pixel-art textures
 * stay PNG because they gain almost nothing and would lose sharpness.
 *
 * The worker bundles carry the same texture map as the page (they reach it
 * through the block registry), so their sources are converted too - otherwise
 * each worker ships ~23 MB of PNG and the page lands past GitHub's hard 100 MB
 * file limit, where the data-store push is refused. The converter is shared by
 * the workers and the page, so an image repeated across them is decoded and
 * re-encoded once; the rest are cache hits.
 *
 * Only the built single-file output is rewritten - src/resources keeps its PNGs
 * for the normal build and for the files served over HTTP.
 */
function createImageShrinker({ minBytes = 200 * 1024, maxRatio = 0.5, quality = 85 } = {}) {
    const pattern = /data:image\/png;base64,([A-Za-z0-9+/=]+)/g;
    // png base64 -> webp base64, or null when converting is not worth it.
    const cache = new Map();
    let sharp = undefined;

    async function loadSharp() {
        if (sharp !== undefined) return sharp;
        try {
            sharp = (await import("sharp")).default;
        } catch (e) {
            sharp = null;
            console.warn(`[shrink-inlined-images] sharp unavailable, keeping PNGs: ${e.message}`);
        }
        return sharp;
    }

    async function convert(base64, lib) {
        const png = Buffer.from(base64, "base64");
        if (png.length < minBytes) return null;
        try {
            const webp = await lib(png).webp({ quality, effort: 6 }).toBuffer();
            // Only swap when the win is worth a format change.
            return webp.length > png.length * maxRatio ? null : webp.toString("base64");
        } catch (e) {
            console.warn(`[shrink-inlined-images] left one image as PNG: ${e.message}`);
            return null;
        }
    }

    return async function shrinkImagesInText(text, label) {
        const lib = await loadSharp();
        if (!lib) return text;

        // Identical payloads can appear more than once; convert each once.
        const unique = new Set();
        for (const match of text.matchAll(pattern)) unique.add(match[1]);

        let converted = 0;
        let savedChars = 0;
        for (const base64 of unique) {
            if (!cache.has(base64)) cache.set(base64, await convert(base64, lib));
            const encoded = cache.get(base64);
            if (!encoded) continue;
            converted++;
            savedChars += base64.length - encoded.length;
        }

        if (converted === 0) return text;

        const shrunk = text.replace(pattern, (match, base64) => {
            const encoded = cache.get(base64);
            return encoded ? `data:image/webp;base64,${encoded}` : match;
        });
        console.log(
            `[shrink-inlined-images] ${label}: re-encoded ${converted} image(s) as WebP: ` +
            `${(text.length / 1048576).toFixed(1)} MB -> ${(shrunk.length / 1048576).toFixed(1)} MB ` +
            `(saved ${(savedChars / 1048576).toFixed(1)} MB)`
        );
        return shrunk;
    };
}

const shrinkImagesInText = createImageShrinker();

/**
 * Runs last so it sees the finished HTML.
 */
function shrinkInlinedImagesPlugin() {
    return {
        name: "shrink-inlined-images",
        async closeBundle() {
            const htmlPath = path.resolve(__dirname, "dist-single/index.html");
            if (!fs.existsSync(htmlPath)) return;

            const html = fs.readFileSync(htmlPath, "utf-8");
            const shrunk = await shrinkImagesInText(html, "index.html");
            if (shrunk !== html) fs.writeFileSync(htmlPath, shrunk);
        },
    };
}

/**
 * Everything ends up inside one <script type="module">, and the HTML parser ends
 * that tag at the first literal `</script` - even when the characters sit inside
 * a JS string. Any raw source file or HTML template carrying that sequence then
 * closes the tag early and the remainder of the bundle is parsed as markup
 * ("Unexpected token '<'", "Unexpected end of input"). Escaping the slash is
 * transparent for strings and regex literals, so do it on the way out.
 */
function escapeInlineScriptPlugin() {
    return {
        name: "escape-inline-script",
        renderChunk(code) {
            if (!/<\/script/i.test(code)) {
                return null;
            }
            return { code: code.replace(/<\/script/gi, "<\\/script"), map: null };
        },
    };
}

export default defineConfig({
    plugins: [
        betaVersionPlugin(__dirname),
        copyResourcesPlugin(),
        forceBrowserFsPlugin(),
        escapeInlineScriptPlugin(),
        viteSingleFile({
            removeOptionalTags: false,
            useRecommendedBuildConfig: true,
        }),
        inlineFaviconPlugin(),
        inlineMysteryClipPlugin(),
        inlinePanoramaVideoPlugin(),
        inlineWorkerPlugin({ shrinkImages: shrinkImagesInText }),
        shrinkInlinedImagesPlugin(),
    ],
    build: {
        outDir: "dist-single",
        assetsInlineLimit: Infinity,
        target: "esnext",
        rollupOptions: {
            input: {
                main: path.resolve(__dirname, 'index.html'),
            },
            output: {
                inlineDynamicImports: true,
            },
        },
        chunkSizeWarningLimit: 100000,
    },
    worker: {
        // Classic (non-module) worker bundles: see inlineWorkerPlugin above -
        // a module worker cannot be loaded from a file:// page.
        format: 'iife',
        rollupOptions: {
            output: {
                inlineDynamicImports: true,
            },
        },
    },
    define: {
        'process.env.SINGLEFILE_BUILD': 'true',
        // Beta builds show "1.7.1b-fe11d7c-p3" (vite.config.js applies the same).
        ...betaVersionDefines(__dirname),
    },
    optimizeDeps: {
        exclude: [
            "libraries/aes.js",
            "libraries/asn1.js",
            "libraries/bigint-mod-arith.js",
            "libraries/sha1.min.js",
            "libraries/pako.es5.min.js",
            "libraries/peerjs.js",
        ],
    },
});
