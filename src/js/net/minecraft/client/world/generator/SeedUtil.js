import Random from "../../../util/Random.js";
import Long from "../../../../../../../libraries/long.js";

export function seedTextToLong(seedText) {
    const seed = String(seedText ?? "");
    if (seed.length === 0) {
        return new Random().nextLong();
    }
    if (isNaN(seed)) {
        let h = 0;
        for (let i = 0; i < seed.length; i++) {
            h = 31 * h + seed.charCodeAt(i);
        }
        return Long.fromNumber(h);
    }
    return Long.fromString(seed);
}
