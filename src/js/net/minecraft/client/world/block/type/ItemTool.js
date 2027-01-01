import EnumCreativeInventoryTab from "../../../gui/EnumCreativeInventoryTab.js";
import { ICON_FOOD_FULL, ICON_FOOD_HALF } from "../../../render/gui/FontIcons.js";
import Item from "../Item.js";
import ItemStack from "../../../item/ItemStack.js";

export default class ItemTool extends Item {
    static materials = [null, 'wood', 'stone', 'iron', 'diamond', 'gold']

    static materialEfficiency = {
        'wood': 1,
        'stone': 2,
        'iron': 3,
        'diamond': 4,
        'gold': 5
    }

    constructor(id, textureName, name, material, toolType) {
        super(id, 0);
        this.tex = textureName;
        this.description = name;
        this.material = material;
        this.toolType = toolType;
        const materialIndex = ItemTool.materials.indexOf(material);
        this.durability = (materialIndex > 0 ? materialIndex : 1) * 64;
        this.isTool = true;
        this.inventoryTab = EnumCreativeInventoryTab.TOOLS;
        ItemStack.setMaxStackSize(id, 1);
    }

    efficiency() {
        return ItemTool.materialEfficiency[this.material] || 0;
    }

    getTextureForFace(face) {
        return this.tex;
    }

    getAttackDamage() {
        let materialLevel = ItemTool.materials.indexOf(this.material);
        if (this.toolType === 'sword') {
            return 1 + materialLevel;
        }
        if (this.toolType === 'axe') {
            return 0.5 + materialLevel;
        }
        return 1;
    }

    getDescription() {
        let damage = this.getAttackDamage();
        let hearts = ICON_FOOD_FULL.repeat(Math.floor(damage / 2))
            + (damage % 2 > 0 ? ICON_FOOD_HALF : "");
        return `${this.description}\n§7${hearts} ${damage} HP§r`;
    }
}
