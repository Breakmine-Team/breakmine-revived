export default class Slot {

    constructor(inventory, index, x, y, accepts = null) {
        this.inventory = inventory;
        this.index = index;
        this.x = x;
        this.y = y;
        this.accepts = accepts;
    }

}