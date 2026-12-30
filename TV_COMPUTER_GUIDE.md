# TV, Computers, Data Wires and Peripherals

This guide explains how the TV, Data Wire, JavaScript Computer, Speaker, and Keyboard + Mouse Peripheral work together. All examples use the JavaScript Computer.

## 1. Blocks and IDs

| Block | What it does | ID field |
| --- | --- | --- |
| TV | Shows a video stream or a program screen. TVs next to each other make one big screen. | `id` (optional) |
| Speaker | Plays TV audio. Data wires connect to it. | `id` (speaker ID) |
| JavaScript Computer | Runs JavaScript code from the data wire bus. | `id` (sender address) |
| Keyboard + Mouse Peripheral | Lets a program capture keyboard and mouse input. | `id` (peripheral address) |
| Data Wire | Connects devices into one bus. | none |

IDs are text, up to 64 characters. Right-click a block with the right mouse button to open its settings and set the ID.

A TV also has two fields in its settings:
- **Stream URL**: an `https://` video URL. It plays through the proxy.
- **Speaker ID**: optional. When set, TV audio plays from speakers with this ID that connect to the TV with data wires.

## 2. Data Wires and Messages

Data Wires connect signal devices: TVs, Speakers, JavaScript Computers, Keyboard + Mouse Peripherals, and Bluestone Data Converters.

A message has this shape:

```js
{ from, to, type, data }
```

- `from`: sender address (set by the sending device).
- `to`: the receiver ID, or `"*"` to send to every device on the bus.
- `type`: message name.
- `data`: message payload (object, array, number, or text).

The computer sends messages with `send(to, type, data)`.
A device only gets a message if `to` matches its ID or is `"*"`.

## 3. JavaScript Computer API

Right-click a JavaScript Computer to open the code editor.

```js
send(to, type, data)   // send a message on the data wire bus
onSignal((msg) => {})  // receive messages: { from, to, type, data }
onTick((dt) => {})     // runs about every 50 ms, dt is milliseconds
log(...args)           // print to the browser console
api                    // { id, x, y, z, send, tv3d }
tv3d(target)           // helper for 3D WebGL scenes on a TV (see section 5)
```

The computer address (`from`) is its ID. Without an ID, it uses `computer@x,y,z`.

## 4. TV Screen Messages

A TV screen has a 64 x 64 pixel grid for drawing messages. Colors can be a number like `0xFF0000` or a CSS text like `"#ff0000"`.

| Message | Data | Result |
| --- | --- | --- |
| `tv:clear` | `{ color }` optional | Fill the screen. Without `color`, it is black. |
| `tv:fill` | `{ color }` | Fill the screen with a color. |
| `tv:pixel` | `{ x, y, color, size }` | Draw one pixel. `size` defaults to 1. |
| `tv:rect` | `{ x, y, w, h, color }` | Draw a filled rectangle. |
| `tv:text` | `{ text, x, y, color, size }` | Draw bold text. `size` is in grid cells. |
| `tv:buffer` | `{ pixels, width, height, x, y }` | Draw many pixels in one message. |
| `tv:gl:begin` | see section 5 | Start a 3D WebGL frame. |
| `tv:gl:box` | see section 5 | Add a 3D box. |
| `tv:gl:mesh` | see section 5 | Add a 3D triangle mesh. |
| `tv:gl:end` | none | Draw the current 3D scene. |
| `tv:video` | none | Return to the stream URL. |
| `tv:off` | none | Turn the program screen off. |

### Fast pixel buffer

`tv:buffer` draws a full frame in one message. This is much faster than many `tv:pixel` messages.

```js
// Full 64 x 64 frame, row by row from top to bottom.
const pixels = new Array(64 * 64).fill(0x000000);
pixels[0] = 0xFF0000; // top-left pixel is red
send("tv1", "tv:buffer", { pixels, width: 64, height: 64 });
```

You can also send a plain array (width defaults to 64), a part of the screen with `{ pixels, width, height, x, y }`, or a list of `[x, y, color]` entries.

### Drawing example

```js
send("tv1", "tv:clear");
send("tv1", "tv:rect", { x: 4, y: 4, w: 56, h: 56, color: 0x003366 });
send("tv1", "tv:text", { text: "HELLO", x: 12, y: 26, color: 0xFFFFFF, size: 8 });
```

### Stream video

Set the stream URL in the TV settings. A program can switch the screen back to video with `send("tv1", "tv:video")`, or turn it off with `send("tv1", "tv:off")`.

## 5. WebGL 3D on the TV

TVs can draw real 3D scenes with WebGL. Each TV group uses one shared WebGL context in the browser. The result is copied to the TV screen.

3D coordinates use Y as up. The camera looks from `camera` to `target`.

### Helper: `tv3d(target)`

The computer has a small helper that sends the WebGL messages for you:

```js
const tv = tv3d("tv1");
tv.begin({ camera: [0, 2, 5], target: [0, 0, 0], clear: 0x101018 });
tv.box({ x: 0, y: 0.5, z: 0, w: 1, h: 1, d: 1, color: 0xFF0000 });
tv.box({ x: 2, y: 0.5, z: 0, w: 1, h: 1, d: 1, color: 0x00FF00, ry: 0.6 });
tv.mesh({ vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], color: 0x3399FF });
tv.end();
```

### `tv:gl:begin`

Starts a new frame. It clears the old object list and sets the camera and lights.

| Field | Default | Meaning |
| --- | --- | --- |
| `clear` | `0x101018` | Background color. |
| `camera` | `[0, 2, 5]` | Camera position `[x, y, z]`. |
| `target` | `[0, 0, 0]` | Point the camera looks at. |
| `up` | `[0, 1, 0]` | Up vector. |
| `fov` | `60` | Field of view in degrees (10 to 120). |
| `ambient` | `0x404040` | Ambient light color. |
| `light` | `[3, 5, 4]` | Directional light position `[x, y, z]`, or `{ position, color, intensity }`. |
| `lightColor` | `0xFFFFFF` | Directional light color. |
| `lightIntensity` | `0.9` | Directional light strength. |

The camera, target, and light also accept `{ x, y, z }` objects.

### `tv:gl:box`

Adds a box. It is lit by the lights unless `unlit` is true.

```js
tv.box({
    x: 0, y: 0.5, z: 0,     // center position
    w: 1, h: 1, d: 1,       // size
    color: 0xFF0000,
    rx: 0, ry: 0, rz: 0,    // rotation in radians
    unlit: false
});
```

### `tv:gl:mesh`

Adds a triangle mesh. `vertices` is a list of points. Every 3 points make one triangle.

```js
tv.mesh({
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    indices: [0, 1, 2],          // optional
    color: 0x3399FF,
    position: [0, 0, 0],         // or x, y, z
    rotation: [0, 0, 0],         // or rx, ry, rz, in radians
    scale: 1,                    // number or [sx, sy, sz]
    unlit: false
});
```

`vertices` can also be a list of `[x, y, z]` points.

### Rendering and clearing

- `tv:gl:begin`, `tv:gl:box`, `tv:gl:mesh`, and `tv:gl:end` each render the scene at once.
- The last rendered image stays on the TV until you send another TV command.
- `send("tv1", "tv:off")` or `send("tv1", "tv:video")` stops the 3D view.
- Each message is limited by the normal message queue, so do not send hundreds of draw calls every tick for big scenes.

### Rotating cube example

```js
let angle = 0;

onTick((dt) => {
    if (api.id !== "demo") return;
    angle += dt * 0.001;
    const tv = tv3d("tv1");
    tv.begin({ camera: [0, 2, 6], target: [0, 0.5, 0], clear: 0x101018 });
    tv.box({ x: 0, y: 0.5, z: 0, w: 1, h: 1, d: 1, color: 0xFF5533, ry: angle, rx: angle * 0.5 });
    tv.end();
});
```

## 6. Speaker and TV Audio Routing

- A Speaker is a signal device. Data wires connect to it.
- Set a Speaker ID in the Speaker settings.
- Set the same ID in the TV settings as **Speaker ID**.
- The TV finds speakers with that ID that connect to any TV tile through data wires.
- If it finds one, TV audio comes from the speaker positions and gets quieter with distance.
- If the speaker ID is set but no speaker is found, the TV is silent. The picture keeps playing.

A TV without a Speaker ID plays audio from the TV position, like before.

## 7. Keyboard + Mouse Peripheral

This block lets a program take control of the keyboard and mouse.

### Setup

1. Place the Keyboard + Mouse Peripheral.
2. Right-click it and set an ID, for example `input1`.
3. Connect it to the same data wire bus as the JavaScript Computer.

### Take control

You can also start capture by hand: hold Shift and right-click the peripheral block. Events then go to all computers on the wire. Press `Escape` to stop.

A program can start capture with this message to the peripheral ID:

```js
send("input1", "input:capture", { pointerLock: true });
```

- `pointerLock` defaults to `true`. The peripheral asks the browser for pointer lock so the mouse can move without limits. Set it to `false` to skip pointer lock.
- While captured, the peripheral blocks game controls. Keys and mouse buttons do not move the player, open menus, or place blocks.
- Input events go to the computer that sent `input:capture`.

Stop with:

```js
send("input1", "input:release");
```

The capture also stops when:
- the peripheral block is removed,
- the player opens a game screen or menu,
- the player presses `Escape` after a manual Shift+right-click capture,
- the world changes.

### Input events

Events arrive in `onSignal` and have `from` = peripheral address.

| `type` | `data` fields |
| --- | --- |
| `input:keydown` | `key`, `code`, `keyCode`, `repeat`, `shift`, `ctrl`, `alt`, `meta` |
| `input:keyup` | `key`, `code`, `keyCode`, `shift`, `ctrl`, `alt`, `meta` |
| `input:mousedown` | `x`, `y`, `nx`, `ny`, `button`, `buttons`, `movementX`, `movementY`, and modifier keys |
| `input:mouseup` | same as `input:mousedown` |
| `input:mousemove` | same as `input:mousedown` (throttled to about 30 ms) |
| `input:wheel` | `deltaX`, `deltaY`, `x`, `y`, and modifier keys |

Notes:
- `x`, `y` are browser window coordinates in pixels.
- `nx`, `ny` are normalized coordinates from 0 to 1 inside the game canvas.
- `movementX`, `movementY` are the mouse motion since the last event. Use them for looking around.
- `button` is 0 for left, 1 for middle, and 2 for right.

### Example: show keys and mouse position on a TV

```js
let lastText = "";

send("input1", "input:capture");

onSignal((msg) => {
    if (msg.type === "input:keydown") {
        lastText = "KEY " + msg.data.key;
    } else if (msg.type === "input:mousemove") {
        lastText = "MOUSE " + msg.data.nx.toFixed(2) + "," + msg.data.ny.toFixed(2);
    } else if (msg.type === "input:mousedown") {
        send("input1", "input:release");
        lastText = "RELEASED";
    }
    if (lastText) {
        send("tv1", "tv:clear");
        send("tv1", "tv:text", { text: lastText, x: 2, y: 26, color: 0xFFFFFF, size: 6 });
    }
});
```

## 8. Quick Tips

- Give each device a short, clear ID: `tv1`, `tv2`, `pc1`, `input1`, `spk1`.
- Use `to: "*"` only when every device should get the message.
- Use `tv:buffer` or `tv:gl:*` for fast updates instead of many small draw messages.
- Use `tv:video` to put a TV back to its stream URL.
