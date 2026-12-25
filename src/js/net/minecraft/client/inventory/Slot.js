export default class Slot {

    constructor(inventory, index, x, y, accepts = null) {
        this.inventory = inventory;
        this.index = index;
        this.x = x;
        this.y = y;
        // Optional filter: the slot only takes item stacks it accepts.
        this.accepts = accepts;
    }

}