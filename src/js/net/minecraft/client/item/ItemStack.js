export default class ItemStack {

    constructor(typeId = 0, count = 1, color = null) {
        this.typeId = typeId === null ? 0 : typeId;
        this.count = count;
        // Per-stack tint, used by dyed leather armor. Null means the item's
        // own default color.
        this.color = color === undefined ? null : color;
    }

    getType() {
        return this.typeId;
    }

    getCount() {
        return this.count;
    }

    setCount(count) {
        this.count = count;
    }

    getColor() {
        return this.color;
    }

    setColor(color) {
        this.color = color === undefined ? null : color;
    }

    hasColor() {
        return this.color !== null && this.color !== undefined;
    }

    isEmpty() {
        return this.typeId === 0 || this.count <= 0;
    }

    isStackable() {
        return this.typeId !== 0;
    }

    split(count) {
        if (count >= this.count) {
            let stack = new ItemStack(this.typeId, this.count, this.color);
            this.count = 0;
            this.typeId = 0;
            this.color = null;
            return stack;
        } else {
            let stack = new ItemStack(this.typeId, count, this.color);
            this.count -= count;
            return stack;
        }
    }

    grow(count) {
        this.count += count;
    }

    shrink(count) {
        this.count -= count;
        if (this.count <= 0) {
            this.count = 0;
            this.typeId = 0;
            this.color = null;
        }
    }

    getMaxStackSize() {
        return 64;
    }

    isItemEqual(other) {
        if (other === null || other === undefined) {
            return this.typeId === 0;
        }
        return this.typeId === other.typeId && this.color === other.color;
    }

    copy() {
        return new ItemStack(this.typeId, this.count, this.color);
    }
}
