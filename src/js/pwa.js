
const SERVICE_WORKER_URL = "./sw.js";

function isDevServer() {
    return Boolean(import.meta.env?.DEV);
}

function unregisterServiceWorkers() {
    navigator.serviceWorker.getRegistrations()
        .then(registrations => Promise.all(registrations.map(registration => registration.unregister())))
        .then(removed => {
            if (removed.some(Boolean)) {
                console.info("[pwa] service worker removed: it is not used on the dev server");
            }
        })
        .catch(error => {
            console.warn("[pwa] service worker removal failed:", error);
        });
}

function setupServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;

    if (isDevServer()) {
        unregisterServiceWorkers();
        return;
    }

    navigator.serviceWorker.register(SERVICE_WORKER_URL).catch(error => {
        console.warn("[pwa] service worker registration failed:", error);
    });
}

if (document.readyState === "complete") {
    setupServiceWorker();
} else {
    window.addEventListener("load", setupServiceWorker, { once: true });
}
