
const BUILD_IS_BETA = typeof __BETA_BUILD__ !== "undefined" && __BETA_BUILD__ === true;
const BUILD_PRERELEASE = typeof __BETA_PRERELEASE__ !== "undefined" ? Number(__BETA_PRERELEASE__) : 0;

const PAGE_HOST = typeof window !== "undefined" && window.location ? window.location.hostname : "";

export function isBetaHost(hostname = PAGE_HOST) {
    const host = String(hostname || "").toLowerCase();
    return host === "beta.breakmine.com" || host.startsWith("beta.");
}

export const IS_BETA_CHANNEL = BUILD_IS_BETA || isBetaHost();

export const PRERELEASE = BUILD_PRERELEASE > 0 ? BUILD_PRERELEASE : 1;

export function getDisplayVersion(version) {
    const current = String(version || "");
    if (!IS_BETA_CHANNEL) return current;
    if (/-p\d+$/i.test(current)) return current;

    const release = current.replace(/\s*\(beta\)$/i, "");
    return `${release}-p${PRERELEASE}`;
}
