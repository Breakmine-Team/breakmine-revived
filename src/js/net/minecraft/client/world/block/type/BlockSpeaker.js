import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";

// The same power flip can reach a client twice: once from the local block tick
// and once from the server's block update. Only one of them may beep.
const BEEP_THROTTLE_MS = 250;
const lastBeep = new Map();

// A motherboard speaker beeps at about 1 kHz for three tenths of a second.
// A weaker signal drives the cone less hard, so the beep gets lower as the
// power level falls instead of staying at one fixed note.
const BEEP_DURATION_MS = 300;
const BEEP_FREQUENCY_MAX = 1000;
const BEEP_FREQUENCY_MIN = 350;
const MAX_POWER = 15;
const BEEP_VOLUME = 0.35;
const HEARING_RANGE = 32;

function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
    }
    return Date.now();
}

export default class BlockSpeaker extends Block {

    static TEXTURE_TOP = 'radio_top';
    // Same two-frame strip the radio uses, so a powered speaker blinks its top
    // between radio_top and radio_top_2 while it beeps.
    static TEXTURE_TOP_ON = 'radio_top_anim';
    static TEXTURE_BOTTOM = 'radio_bottom';
    static TEXTURE_SIDE_ON = 'speaker_side_on';
    static TEXTURE_SIDE_OFF = 'speaker_side_off';

    // The beep's pitch follows the strongest signal touching the speaker: full
    // power gives the 1 kHz BIOS note, and it slides down to a low growl as the
    // feed weakens.
    static frequencyForPower(power) {
        const level = Math.max(1, Math.min(MAX_POWER, power));
        return BEEP_FREQUENCY_MIN + (BEEP_FREQUENCY_MAX - BEEP_FREQUENCY_MIN) * (level / MAX_POWER);
    }

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "Speaker";
        this.shiftDescription = "Beeps while powered";
        this.hardness = 0.8;
        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.BLUESTONE;
        this.isBluestoneConsumer = true;
    }

    getPowerLevel(world, x, y, z) {
        const neighbors = [
            [x + 1, y, z, EnumBlockFace.WEST],
            [x - 1, y, z, EnumBlockFace.EAST],
            [x, y, z + 1, EnumBlockFace.NORTH],
            [x, y, z - 1, EnumBlockFace.SOUTH],
            [x, y - 1, z, EnumBlockFace.TOP],
            [x, y + 1, z, EnumBlockFace.BOTTOM],
        ];

        let best = 0;

        for (const [nx, ny, nz, neighborFace] of neighbors) {
            const blockId = world.getBlockAt(nx, ny, nz);
            if (blockId === undefined || blockId === null || blockId === -1) continue;

            const block = Block.getById(blockId);
            if (!block) continue;

            if (typeof block.getPower === 'function') {
                const power = block.getPower(world, nx, ny, nz, neighborFace);
                if (power > best) best = power;
            } else if (block.isPowerSource) {
                best = MAX_POWER;
            }
        }

        return Math.max(0, Math.min(MAX_POWER, best));
    }

    getState(world, x, y, z) {
        return (world.getBlockDataAt(x, y, z) || 0) & MAX_POWER;
    }

    // A powered speaker beeps; the power level is stored so the top can animate
    // while it sounds and the pitch can follow how strong the signal is.
    updateState(world, x, y, z) {
        if (world.getBlockAt(x, y, z) !== this.id) return;

        const power = this.getPowerLevel(world, x, y, z);
        const current = this.getState(world, x, y, z);

        if (power !== current) {
            world.setBlockDataAt(x, y, z, power);
            world.onBlockChanged(x, y, z);
            if (power > 0) {
                this.beep(world, x, y, z, power);
            }
        }
    }

    beep(world, x, y, z, power) {
        const minecraft = world?.minecraft;
        const soundManager = minecraft?.soundManager;
        if (!soundManager || typeof soundManager.playBeep !== 'function') {
            // Dedicated server / headless world: nothing to play.
            return;
        }

        const now = nowMs();
        const key = `${x},${y},${z}`;
        const last = lastBeep.get(key);
        if (last !== undefined && now - last < BEEP_THROTTLE_MS) {
            return;
        }
        lastBeep.set(key, now);

        // Fade with distance like any other block sound, so a speaker across the
        // map is not as loud as one next to the player.
        let volume = BEEP_VOLUME;
        const player = minecraft.player;
        if (player) {
            const dx = player.x - (x + 0.5);
            const dy = player.y - (y + 0.5);
            const dz = player.z - (z + 0.5);
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const falloff = Math.max(0, 1 - distance / HEARING_RANGE);
            volume *= falloff * falloff;
        }

        soundManager.playBeep(BEEP_DURATION_MS, BlockSpeaker.frequencyForPower(power), volume);
    }

    getTextureForFace(face, data, x, y, z, world) {
        if (face === EnumBlockFace.TOP) {
            if (!world || typeof x !== 'number') {
                return BlockSpeaker.TEXTURE_TOP;
            }
            return this.getState(world, x, y, z) > 0
                ? BlockSpeaker.TEXTURE_TOP_ON
                : BlockSpeaker.TEXTURE_TOP;
        }
        if (face === EnumBlockFace.BOTTOM) {
            return BlockSpeaker.TEXTURE_BOTTOM;
        }

        if (!world || typeof x !== 'number') {
            return BlockSpeaker.TEXTURE_SIDE_OFF;
        }

        return this.getState(world, x, y, z) > 0
            ? BlockSpeaker.TEXTURE_SIDE_ON
            : BlockSpeaker.TEXTURE_SIDE_OFF;
    }

    onBlockAdded(world, x, y, z) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onNeighborBlockChange(world, x, y, z) {
        world.scheduleBlockTick(x, y, z, 1);
    }

    onBlockTick(world, x, y, z) {
        this.updateState(world, x, y, z);
    }

    // Online, block ticks stay on the server, so the client learns about the
    // power flip from the block update instead and beeps from here.
    onBlockDataChanged(world, x, y, z, data) {
        const power = data & MAX_POWER;
        if (power > 0) {
            this.beep(world, x, y, z, power);
        }
    }
}
