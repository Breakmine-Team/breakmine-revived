import PlayerRenderer from './PlayerRenderer.js';

// Zombies use the exact same renderer as players: same model, skin layout,
// animations and skin loading system.
export default class ZombieRenderer extends PlayerRenderer {
    constructor(worldRenderer) {
        super(worldRenderer);
    }
}
