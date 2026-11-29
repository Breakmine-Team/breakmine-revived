import GuiScreen from "../GuiScreen.js";
import GuiButton from "../widgets/GuiButton.js";
import BlockRadio from "../../world/block/type/BlockRadio.js";

const PAGE_SIZE = 5;

// Station picker for a radio. Tuning is a client-local action, so the screen
// talks straight to the radio instead of sending a packet. Pass a controller
// (getStation/setStation/turnOff) for radios that do not live at a block.
export default class GuiRadio extends GuiScreen {

    constructor(player, blockPosition = null, controller = null) {
        super();
        this.player = player;
        this.blockPosition = blockPosition;
        this.controller = controller;
        this.page = 0;
        this.stations = BlockRadio.getStations();
        this.loading = !BlockRadio.areStationsLoaded();
        this.message = "";
    }

    init() {
        super.init();

        this.rebuild();

        // Refresh on every open so newly added stations show up; the first
        // load is the only one that shows the loading message.
        BlockRadio.loadStations().then((stations) => {
            this.stations = stations;
            this.loading = false;
            this.rebuild();
        });
    }

    currentStation() {
        if (this.controller) {
            return this.controller.getStation();
        }

        const world = this.player ? this.player.world : null;
        return BlockRadio.getStation(world, this.blockPosition.x, this.blockPosition.y, this.blockPosition.z);
    }

    tuneTo(station) {
        if (this.controller) {
            this.controller.setStation(station);
            return;
        }

        const world = this.player ? this.player.world : null;
        const position = this.blockPosition;
        BlockRadio.setStation(world, position.x, position.y, position.z, station);
    }

    switchOff() {
        if (this.controller) {
            this.controller.turnOff();
            return;
        }

        const world = this.player ? this.player.world : null;
        const position = this.blockPosition;
        BlockRadio.turnOff(world, position.x, position.y, position.z);
    }

    rebuild() {
        this.buttonList = [];

        if (!this.minecraft) {
            return;
        }

        const centerX = this.width / 2;

        const pageCount = Math.max(1, Math.ceil(this.stations.length / PAGE_SIZE));
        if (this.page >= pageCount) {
            this.page = pageCount - 1;
        }

        let buttonY = this.height / 2 - 52;
        const start = this.page * PAGE_SIZE;
        const visible = this.stations.slice(start, start + PAGE_SIZE);
        const current = this.currentStation();

        for (const station of visible) {
            const marker = station.id === current ? "§a" : "";
            const count = station.tracks ? ` (${station.tracks})` : "";
            const label = `${marker}${station.name}${count}`;

            this.buttonList.push(new GuiButton(
                this.minecraft,
                label,
                centerX - 110,
                buttonY,
                220,
                20,
                () => {
                    this.tuneTo(station.id);
                    this.rebuild();
                }
            ));
            buttonY += 24;
        }

        if (!visible.length) {
            this.message = this.loading
                ? "Loading stations..."
                : "No stations. Add one in the station admin page.";
        } else if (this.loading) {
            this.message = "Loading stations...";
        } else {
            this.message = "";
        }

        buttonY += 8;

        if (pageCount > 1) {
            const previous = new GuiButton(this.minecraft, "<", centerX - 110, buttonY, 32, 20, () => {
                this.page = (this.page + pageCount - 1) % pageCount;
                this.rebuild();
            });
            previous.enabled = this.page > 0;
            this.buttonList.push(previous);

            const pageLabel = new GuiButton(
                this.minecraft,
                `${this.page + 1} / ${pageCount}`,
                centerX - 40,
                buttonY,
                80,
                20,
                () => {
                    this.page = (this.page + 1) % pageCount;
                    this.rebuild();
                }
            );
            this.buttonList.push(pageLabel);

            const next = new GuiButton(this.minecraft, ">", centerX + 78, buttonY, 32, 20, () => {
                this.page = (this.page + 1) % pageCount;
                this.rebuild();
            });
            next.enabled = this.page < pageCount - 1;
            this.buttonList.push(next);

            buttonY += 24;
        }

        const turnOff = new GuiButton(this.minecraft, "Turn off", centerX - 110, buttonY, 220, 20, () => {
            this.switchOff();
            this.rebuild();
        });
        turnOff.enabled = current !== null;
        this.buttonList.push(turnOff);
        buttonY += 24;

        this.buttonList.push(new GuiButton(this.minecraft, "Done", centerX - 110, buttonY, 220, 20, () => {
            this.minecraft.displayScreen(null);
        }));

        this.selectFirstEnabledButton();
    }

    drawScreen(stack, mouseX, mouseY, partialTicks) {
        this.drawDefaultBackground(stack);

        const centerX = this.width / 2;
        const title = this.controller && this.controller.title ? this.controller.title : "Radio";
        this.drawCenteredString(stack, title, centerX, this.height / 2 - 84);

        const current = this.currentStation();
        const status = current === null
            ? "Off"
            : `Tuned to ${BlockRadio.stationName(current)}`;
        this.drawCenteredString(stack, status, centerX, this.height / 2 - 70);

        if (this.message) {
            this.drawCenteredString(stack, this.message, centerX, this.height / 2 + 60);
        }

        super.drawScreen(stack, mouseX, mouseY, partialTicks);
    }
}
