export default class ItemStack {

    static MAX_STACK_SIZE_OVERRIDES = new Map();

    static setMaxStackSize(typeId, size) {
        if (Number.isInteger(typeId) && typeId > 0 && Number.isFinite(size) && size > 0) {
            ItemStack.MAX_STACK_SIZE_OVERRIDES.set(typeId, Math.floor(size));
        }
    }

    static cloneData(data) {
        if (data === null || data === undefined || typeof data !== "object") {
            return null;
        }
        try {
            return JSON.parse(JSON.stringify(data));
        } catch (e) {
            return null;
        }
    }

    constructor(typeId = 0, count = 1, color = null, data = null) {
        this.typeId = typeId === null ? 0 : typeId;
        this.count = count;
        this.color = color === undefined ? null : color;
        this.data = ItemStack.cloneData(data);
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

    getData() {
        return this.data;
    }

    setData(data) {
        this.data = ItemStack.cloneData(data);
    }

    isEmpty() {
        return this.typeId === 0 || this.count <= 0;
    }

    isStackable() {
        return this.typeId !== 0;
    }

    split(count) {
        if (count >= this.count) {
            let stack = new ItemStack(this.typeId, this.count, this.color, this.data);
            this.count = 0;
            this.typeId = 0;
            this.color = null;
            this.data = null;
            return stack;
        } else {
            let stack = new ItemStack(this.typeId, count, this.color, this.data);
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
            this.data = null;
        }
    }

    getMaxStackSize() {
        return ItemStack.MAX_STACK_SIZE_OVERRIDES.get(this.typeId) ?? 64;
    }

    isItemEqual(other) {
        if (other === null || other === undefined) {
            return this.typeId === 0;
        }
        return this.typeId === other.typeId && this.color === other.color;
    }

    copy() {
        return new ItemStack(this.typeId, this.count, this.color, this.data);
    }
}
