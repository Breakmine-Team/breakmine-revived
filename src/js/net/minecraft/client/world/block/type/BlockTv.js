import Block from "../Block.js";
import EnumBlockFace from "../../../../util/EnumBlockFace.js";
import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import GuiTv from "../../../gui/screens/GuiTv.js";
import { readBlockState, saveBlockStates } from "../../SignalNetwork.js";

const MAX_URL_LENGTH = 4000;
const MAX_ID_LENGTH = 64;

export default class BlockTv extends Block {

    static TEXTURE_SIDE = "tv_side";
    static TEXTURE_TOP = "tv_top";
    static TEXTURE_BACK = "tv_back";
    static TEXTURE_FRONT = "tv_front";

    constructor(id, textureSlotId) {
        super(id, textureSlotId);
        this.description = "TV";
        this.shiftDescription = "Right-click to set the stream URL and device ID";
        this.hardness = 0.8;
        this.sound = Block.sounds.stone;
        this.inventoryTab = EnumCreativeInventoryTab.DECORATION;
        this.rotationType = Block.ROTATION_HORIZONTAL;
        this.isTv = true;
        this.isSignalDevice = true;
    }

    static facingFromData(data) {
        const facing = typeof data === "number" ? (data & 7) : 2;
        return facing >= 2 && facing <= 5 ? facing : 2;
    }

    static getState(world, x, y, z) {
        return readBlockState(world, x, y, z);
    }

    static getUrl(world, x, y, z) {
        const raw = readBlockState(world, x, y, z).text.trim();
        if (!raw || !/^https?:\/\//i.test(raw)) {
            return "";
        }
        return raw.slice(0, MAX_URL_LENGTH);
    }

    static getId(world, x, y, z) {
        return readBlockState(world, x, y, z).id.trim().slice(0, MAX_ID_LENGTH);
    }

    static getSpeakerId(world, x, y, z) {
        return readBlockState(world, x, y, z).speaker.trim().slice(0, MAX_ID_LENGTH);
    }

    // Tiles next to each other with the same facing make one big screen.
    static connectedTiles(world, x, y, z) {
        const startBlock = Block.getById(world.getBlockAt(x, y, z));
        if (!(startBlock instanceof BlockTv)) {
            return [{ x, y, z }];
        }

        const data = world.getBlockDataAt ? world.getBlockDataAt(x, y, z) : 0;
        const facing = BlockTv.facingFromData(data);
        const horizontalIsZ = facing === 4 || facing === 5;
        const result = [];
        const seen = new Set([`${x},${y},${z}`]);
        const stack = [[x, y, z]];

        while (stack.length > 0) {
            const [cx, cy, cz] = stack.pop();
            result.push({ x: cx, y: cy, z: cz });

            const neighbors = horizontalIsZ
                ? [[cx, cy, cz + 1], [cx, cy, cz - 1], [cx, cy + 1, cz], [cx, cy - 1, cz]]
                : [[cx + 1, cy, cz], [cx - 1, cy, cz], [cx, cy + 1, cz], [cx, cy - 1, cz]];

            for (const [nx, ny, nz] of neighbors) {
                const key = `${nx},${ny},${nz}`;
                if (seen.has(key)) continue;
                const neighbor = Block.getById(world.getBlockAt(nx, ny, nz));
                if (!(neighbor instanceof BlockTv)) continue;
                const neighborData = world.getBlockDataAt ? world.getBlockDataAt(nx, ny, nz) : 0;
                if (BlockTv.facingFromData(neighborData) !== facing) continue;
                seen.add(key);
                stack.push([nx, ny, nz]);
            }
        }

        return result;
    }

    // Write the URL, ID and speaker ID to every tile in the connected TV group.
    static setData(world, x, y, z, url, id, speaker) {
        if (!world) {
            return;
        }
        const tiles = BlockTv.connectedTiles(world, x, y, z);
        const value = typeof url === "string" ? url.trim().slice(0, MAX_URL_LENGTH) : "";
        const idValue = typeof id === "string" ? id.trim().slice(0, MAX_ID_LENGTH) : "";
        const speakerValue = typeof speaker === "string" ? speaker.trim().slice(0, MAX_ID_LENGTH) : "";
        saveBlockStates(world, tiles, { text: value, id: idValue, speaker: speakerValue });
    }

    static setUrl(world, x, y, z, url) {
        const state = readBlockState(world, x, y, z);
        BlockTv.setData(world, x, y, z, url, state.id, state.speaker);
    }

    static setId(world, x, y, z, id) {
        const state = readBlockState(world, x, y, z);
        BlockTv.setData(world, x, y, z, state.text, id, state.speaker);
    }

    // When a new TV joins a group, copy the group data (URL and ID) to it.
    static copyGroupData(world, x, y, z) {
        if (!world) return;
        const tiles = BlockTv.connectedTiles(world, x, y, z);
        if (tiles.length <= 1) return;

        let source = null;
        for (const tile of tiles) {
            const state = readBlockState(world, tile.x, tile.y, tile.z);
            if (state.text || state.id || state.speaker) {
                source = state;
                break;
            }
        }
        if (!source) return;

        let needsCopy = false;
        for (const tile of tiles) {
            const state = readBlockState(world, tile.x, tile.y, tile.z);
            if (state.text !== source.text || state.id !== source.id || state.speaker !== source.speaker) {
                needsCopy = true;
                break;
            }
        }
        if (needsCopy) {
            saveBlockStates(world, tiles, { text: source.text, id: source.id, speaker: source.speaker });
        }
    }

    getTextureForFace(face, data, x, y, z, world) {
        if (face === EnumBlockFace.TOP) {
            return BlockTv.TEXTURE_TOP;
        }
        if (face === EnumBlockFace.BOTTOM) {
            return BlockTv.TEXTURE_SIDE;
        }

        const facing = BlockTv.facingFromData(data);

        if ((face === EnumBlockFace.NORTH && facing === 2)
            || (face === EnumBlockFace.SOUTH && facing === 3)
            || (face === EnumBlockFace.WEST && facing === 4)
            || (face === EnumBlockFace.EAST && facing === 5)) {
            return BlockTv.TEXTURE_FRONT;
        }

        if ((face === EnumBlockFace.SOUTH && facing === 2)
            || (face === EnumBlockFace.NORTH && facing === 3)
            || (face === EnumBlockFace.EAST && facing === 4)
            || (face === EnumBlockFace.WEST && facing === 5)) {
            return BlockTv.TEXTURE_BACK;
        }

        return BlockTv.TEXTURE_SIDE;
    }

    onRender(world, x, y, z, blockRenderer) {
        if (world) {
            blockRenderer?.worldRenderer?.tvRenderer?.attach(world, x, y, z);
        }
        return false;
    }

    onBlockPlaced(world, x, y, z, face) {
        super.onBlockPlaced(world, x, y, z, face);
        if (world) {
            world.minecraft?.worldRenderer?.tvRenderer?.attach(world, x, y, z);
            BlockTv.copyGroupData(world, x, y, z);
        }
    }

    onSignal(world, x, y, z, message) {
        world?.minecraft?.worldRenderer?.tvRenderer?.handleSignal(x, y, z, message);
    }

    onMouseButton(world, x, y, z, button) {
        if (button !== 2) {
            return false;
        }

        const minecraft = world ? world.minecraft : null;
        if (minecraft && minecraft.player && typeof minecraft.displayScreen === "function") {
            minecraft.displayScreen(new GuiTv(minecraft.player, { x, y, z }));
            return true;
        }
        return false;
    }

    onBlockRemoved(world, x, y, z) {
        world?.minecraft?.worldRenderer?.tvRenderer?.remove(x, y, z);
    }
}
