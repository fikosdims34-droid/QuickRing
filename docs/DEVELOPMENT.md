# QuickRing

QuickRing is a circular quick-access hub for **Windows 10 and Windows 11**. It floats above all windows: when closed you only see the central hub; click it and a ring of up to 8 slots opens around it. A slot can launch an application, open a file, folder or website, run an allowed command, or switch to an already running window.

Stack: Electron, JavaScript (ES Modules), HTML and CSS. No UI frameworks. Windows API calls go through [koffi](https://koffi.dev) (prebuilt FFI binaries, nothing to compile).

---

## Quick start

Requires Node.js 20 or newer (tested on Node 24) and npm.

```bash
npm install             # install dependencies
npm start               # run QuickRing from source
npm test                # unit tests (node:test)
npm run check           # syntax of all modules + import path check
npm run test:smoke      # built-in Electron self-test
npm run build           # NSIS installer and portable build (x64)
npm run build:win       # NSIS installer only
npm run build:portable  # portable build only
```

Builds appear in `dist/`:

- `QuickRing-Setup-1.6.0.exe` — installer (choose install folder, desktop and Start menu shortcuts).
- `QuickRing-Portable-1.6.0.exe` — portable build, no installation.

> Build on Windows: `npm install && npm run build`. On Linux the portable build needs no extra software, but the NSIS installer needs Wine (electron-builder runs the NSIS tooling through it). If 7z runs out of memory, set `ELECTRON_BUILDER_COMPRESSION_LEVEL=5`.

---

## Controls

| Action | Result |
|---|---|
| Left-click the hub | Expand or collapse the ring |
| Hold the left button on the hub without moving | **Circle to Search**: circle anything on the screen and ask the AI |
| Hold the left button on the hub and drag | Move QuickRing anywhere, also between monitors and partly off-screen. The position is saved; no slot is triggered (drag threshold) |
| Right-click the hub | Open settings |
| Mouse wheel over the ring | Rotate the ring (with inertia when enabled) |
| Drag the expanded ring | Rotate the slots; the ring keeps coasting after release |
| Click an empty slot or the **+** button | Add an app, website, file, folder or custom action |
| Right-click a slot | Edit, choose image, use app icon, move, remove |
| Click outside the ring | Collapse the ring (optional) |
| `Ctrl+Alt+Space` | Expand or collapse the ring (global hotkey, configurable) |
| `Ctrl+Alt+F` | Circle to Search, also while the ring is hidden |
| `Ctrl+Alt+H` / `Ctrl+Alt+S` / `Ctrl+Alt+E` | Show or hide QuickRing / open settings / open the design editor |
| Esc, arrows, Enter, 1–8 | Keyboard control while the ring is open |

While the ring is closed, clicks on the empty area of the overlay window **pass through** to the desktop and other windows. The window captures the mouse only over the hub, the slots and the expanded ring base.

---

## Features

### Circle to Search

Hold the left button on the hub (0.5 s by default, a progress ring shows it) and the whole screen becomes selectable. Circle something with a freehand line or a rectangle, adjust the handles, press *Select this area* (or Enter), check the preview, type a question or leave it empty, press *Send*. The talk about the same picture can go on; *Select again* starts over; × (top left), Esc and *Cancel* leave the mode.

- **Search on Google**: under an answer, a button opens the default browser with a short query (what the AI recognised). The query is shown beside the button. Only this text goes to Google, never the picture; no key is needed. It is hidden when the text looks like a password, key or card number.
- **AI services** (Settings → Circle to Search): Google Gemini, OpenAI, Anthropic Claude, OpenRouter, or your own OpenAI-compatible server (Ollama, LM Studio...). Each has its own key and model; *Check the connection* tests the key free of charge and lists the models. The first four can search the web and give links to the sources; if a key has no web search (free Gemini keys), the answer comes without it and says so. An own server has no web search.
- **VPN for AI requests only** (Settings → Circle to Search): the address of the local proxy of a running VPN program (for example `127.0.0.1:10808`; SOCKS5, SOCKS4 or HTTP, without a login). Only the AI requests of Circle to Search use it, in a separate in-memory session; the rest of the computer does not. *Find automatically* tries the usual local ports. If the proxy does not answer, the request fails and is never sent past it. Servers on this computer and in the local network are reached directly.
- **Translate on image:** the button in the selection bar and in the result window sends the picture once and draws the translation over the original text in place. *Show original*, *Copy translation*, × or Esc. The language is the language of the app unless changed in the settings. A block whose position cannot be used is shown as text.
- **Turn Happ on automatically** (same block): for the VPN program Happ. *Send* opens `happ://connect` if the local port is closed and waits for it (25 s at most); closing the result opens `happ://disconnect`. A VPN that was already on is never switched off. With an empty address Happ's default port 10808 is used. In Happ the mode must be *Proxy*. Happ has no working silent link, so on Windows QuickRing minimizes a Happ window that appears during the switch and gives the focus back; a Happ window that was already open is left alone.
- **Privacy:** on Windows only the selected rectangle is read from the screen (GDI `BitBlt`); the pixels outside a freehand outline are erased before anything else happens. If the native capture fails, Chromium's capture is used: the picture of that monitor exists in memory for a moment and is cut to the area at once. Nothing is sent before *Send*. The picture and the talk exist only in the memory of the main process, no file is written, and everything is wiped when the window is closed.
- **Keys** are encrypted by Windows (DPAPI through Electron `safeStorage`) in `secure\\ai-keys.json`, are used only by the main process and are never part of the configuration, backups or exports. The key field in the settings passes the typed key to the main process once and is cleared; windows can only learn whether a key exists. A key of an own server is bound to its address.
- **Resources:** the selection windows (one per monitor) and the result window are created for one session and destroyed after it. There is no continuous capture, polling or animation loop.
- **Limits:** a selection lies on one monitor. With the Move method "press and hold, then drag" the search starts when the hub is released without having been moved. Protected video (DRM) and exclusive full-screen games are black in any screen capture.

### Pinning, moving and language

- **Model:** QuickRing is *pinned* by default. A plain left-button drag on the hub never moves it (a left click only expands/collapses the ring). The hub moves with the **Move method** from *Controls*: middle mouse button / wheel drag (default), left drag, right drag (a short right click still opens the menu), modifier (Alt/Ctrl/Shift) + left drag, or press-and-hold on the hub (configurable delay). When **unpinned**, a plain left-button drag moves the hub as well. Pin/Unpin is in Controls, the tray menu and the hub context menu. Pinning never affects slots (click, rotate, hover, launch); a middle or right press on a slot does nothing, and a slot is never launched after a move. The position is saved; edge snapping and multi-monitor placement keep working. A dismissible hint "Hold the mouse wheel to move" is shown near the hub until the first move.
- **Languages:** English (default) and Russian, switched in *General settings → Interface language*. The choice is saved and applied at once to the overlay, settings, editor, tray, dialogs and notifications. Dictionaries: `src/core/i18n/en.js` and `ru.js` (English text is the key, missing keys fall back to English; a unit test checks that both have the same keys and placeholders). Names of slots and themes created by the user are never translated.
- **Deep Space:** layered volumetric nebulae, distant spiral/elliptical galaxies, star clusters, slow drift/parallax and twinkling; animated only while the ring is open and off in Low-power mode.

### The ring adapts to the free space (corners and edges)
- Put the hub in a corner or at an edge: the slots no longer go around a circle that would be half off-screen. They **fan out as an arc over the visible part of the screen only**; the radius grows so that neighbours never overlap, and turning the ring (mouse wheel, dragging, arrow keys) becomes a carousel along the arc: the slot that leaves one end fades out while the next one appears at the other end.
- In the middle of the screen the normal circle is used. Settings → Overlay behavior → **Free screen space** switches this off. A side that continues onto another monitor counts as free space. While you carry the hub (hold the wheel button) the ring folds into it and unfolds again at the new place.
- New installations keep the hub fully visible at the edge (Visible part = 100%); existing settings are kept.

### Material themes, interface themes and menus (round 6)
- **Six new ring themes**: *Ocean* (water sphere with caustics, waves, bubbles; slots are water drops), *Reactor* (bright core, rotating metal rings, energy pulses; slots are energy modules), *Glass* (refraction, reflections, iridescence), *Cyberpunk* (wireframe hologram, neon, scan lines, glitches; neon plates), *Magic* (floating crystal, runes, sparks; crystal slots) and *Jupiter* (banded planet with the Great Red Spot; the slots are 3D **keys** that point away from the planet, still clickable and fully customizable).
- The material of a slot is a normal style option (Editor → slot → **Material**: plain, glossy ball, water drop, glass, crystal, energy module, neon plate, key), so every theme can be customized like before.
- **Interface themes**: Settings → General → *Interface theme* changes the look of the settings window, the editor and the right-click menus (Midnight, Light, Ocean, Reactor, Glass, Cyberpunk, Magic, Jupiter, or *same as the ring theme*).
- **Right-click menus are drawn by QuickRing** (a small themed window that exists only while the menu is open) instead of the native Windows menu; the native menu is the fallback. The tray menu stays native (Windows does not allow styling it).
- **Keep above other windows** (Settings → Overlay behavior, on by default): Windows lets the window that was raised last win among topmost windows, so the ring is put back on top every ~1.5 s with `SetWindowPos(HWND_TOPMOST, SWP_NOACTIVATE)` (no focus is stolen). Exclusive full-screen games cannot be covered by any overlay; use windowed or borderless mode.
- Fixed: the artwork *in front of* the hub (planet surface, sphere, core) was painted under the hub.
- Leaner runtime: Chromium background services and the window-occlusion polling are off, textures are painted once and not duplicated, the sound analysis runs at 16 kHz / 128 bins, pseudo-element animations are paused while the ring is closed.

### Orbits, balls and the central sphere (round 5)
- The elliptical, tilted orbits of Black hole, Saturn, Neutron star and Deep Space are kept near the edges and in corners: instead of flattening into a fan, the ellipse (and the disk drawn in its plane) **turns toward the free part of the screen**. Only a circular theme falls back to the arc carousel.
- Slots can be shaded as glossy **balls** and leave a soft **comet tail** along the orbit (both are options of the style; the space themes use them).
- **Music waves** around the central sphere now work in every theme (also while the ring is closed) and are on by default; system sound is captured with two methods in turn, then the microphone.
- **Find App by Name** also changes an existing ball: right-click the ball → *Change app by name…*, or Settings → Slots → *Find app by name…* (the ball keeps its look).
- **Delete ball**: right-click → *Delete this ball* (or Settings → Slots → *Delete ball*) takes it off the ring completely; the **+** button brings a free ball back.

### Free placement and edge snapping
- The hub can be dragged to any point of the desktop, including between monitors.
- It may be moved partly outside the screen. Near an **outer** edge or corner of the desktop it snaps so that a chosen share of the circle stays visible: 50% by default means half a circle on a side and a quarter in a corner. Edges shared by two monitors never snap, so you can cross freely.
- Settings → Overlay behavior: **Snap to screen edges** (on/off), **Visible part of the hub at the edge** (30–100%) and **Snap distance**. With *Keep the hub reachable on screen* switched off the hub may go further out, but never completely out of sight.
- The position is saved both absolutely and relative to its monitor, and restored on start (it moves to the primary monitor if its monitor is gone).

### Mascot themes (1.2.0)
- **Furry** (orange fox), **Boykisser** (sly white cat) and **Neon Furry** (wolf drawn in lime lines): simple flat pictures drawn by hand as SVG. An unchanged older version of these themes switches to the new look by itself; a customised one keeps its values. Each has its own hub, slots, ring, backdrop, preview and window colours.
- Editor → **Theme scene** → *Character*: own pictures for the head, ear and paw (✕ returns the built-in one), their sizes, ears/paws on or off, decorated ring on or off. Icons, colours and slot sizes are changed as in every theme.
- Slot materials *Plush button*, *Kitty with ears*, *Neon paw* and the icons paw, cat, fish, bone work in any theme. Pictures: `src/renderer/assets/themes/` (about 230 KB).

### Space themes
Settings → Themes contains five ready-made themes. Each one restyles the hub, slots, ring, background artwork and animation parameters:

| Theme | Look |
|---|---|
| Black Hole | Black event horizon with a glowing accretion disk; slots orbit along the tilted disk; spiral motion |
| Saturn | Ringed planet in the centre; slots glide along the ring plane; elliptical motion |
| Solar System | Sun with a corona; slots are planets on their own orbits with orbital rotation |
| Deep Space | Stars and nebulae in dark blue and violet; drifting motion |
| Neutron Star | Bright blue-white star with an energy glow and rotating jets; burst motion |

Themes are built with CSS and SVG (no heavy dependencies). Applying a theme keeps your slot actions, icons and images. Afterwards every element can still be edited in the design editor, including the new **Theme scene** and **Motion & droplet** panels, and the result can be saved as your own theme. Custom themes, import and export keep working; themes saved by older versions load with default scene settings.

### Deep Space, Sun, Neutron Star
- **Deep Space** is painted once into small textures (volumetric nebulae, three distant spiral galaxies, star clusters, star fields) that are only moved by the compositor: nebulae and galaxies turn very slowly, stars twinkle, a faint shooting star appears now and then. No filters, blend modes or masks, so it is cheap to draw.
- **The central sphere reacts to music** with soft waves: rings that roll around the sphere and a ripple on every bass hit (never violent; *Wave strength* is adjustable). Settings → editor → Theme scene: *Sphere reacts to music*, *Sound source* (everything the PC plays, or the microphone) and *Wave strength*. The Deep Space theme has it on. Only the loudness of three frequency bands is read about 30 times a second; nothing is recorded or stored. System sound is taken as an audio-only loopback (Windows); the picture is never captured. If no sound is available the sphere simply stays calm.
- **Sun** now has a turning granulated surface with sunspots, two counter-rotating rays, prominences and a breathing halo. **Neutron Star** has two lighthouse beams of the pulsar, magnetic field loops, shock rings and a flickering hot core.

### Animations
- Smooth ring rotation with natural inertia; the selected (hovered or front) slot is enlarged and glows, other slots fade slightly. Every theme has its own motion path and highlight style.
- **Droplet (gooey) open and close effect:** slots are squeezed out of the hub like drops of viscous liquid, stretch, separate with a surface-tension neck and settle with a small springy wobble; on close they are pulled back and merge into the hub. It is drawn on a single canvas layer with an SVG blur and threshold filter that never touches the slot icons or the mouse hit-test, and the colour follows the active theme.
- Settings → Animations: effect on/off, **Goo intensity**, **Springiness**, speed, durations, custom goo colour, selected-slot scale and glow, idle orbit speed.
- Settings → Performance: **Low-power mode** (no droplet effect, no scene animation, no blur) and **Theme scene effects** switch. When QuickRing is idle and closed, nothing is redrawn: with *Hub animation when collapsed* off (the default) idle CPU is about zero; with it on, ambient animations are advanced by one shared timer ~10 times a second instead of 60. While the ring is open the animations run natively. Measure it yourself: `npm run bench:cpu` (opens each space theme closed and open and prints the CPU of every process).
- Launching a slot happens immediately on click; animations run in parallel and never delay the launch.

### Adding apps, websites and more
- **Find App by Name…** (first item of the **+** menu): just type the name — Telegram, Chrome, *блокнот*, even a name typed on the wrong keyboard layout — and QuickRing finds the app itself: suggestions appear as you type (arrow keys to choose, Enter adds the best match, or click one). It searches the Start Menu and Desktop shortcuts, the main Windows programs and Microsoft Store apps; the icon is taken from the app. The list is built quietly in the background after start.
- A prominent **+** button sits on the expanded ring (and in empty slots and in Settings → Slot settings → **+ Add…**). It offers: **Find App by Name**, **Add App**, **Add Website**, **Add File**, **Add Folder**, **Add Custom Action** (switch to a running window, run an allowed command, QuickRing actions).
- Choosing an item in the system dialog creates the slot immediately in the first free place. The name is detected automatically, the icon is taken from the `.exe`/`.lnk`/file/folder, or the website's favicon is downloaded (the globe icon is the fallback when none is found).
- You can load your own image, edit, remove and reorder slots (arrow buttons, or drag and drop in the slot list; styling moves with the slot). If all 8 slots are in use, a clear message is shown.

### Slots (up to 8)
- **Action types:** launch application (`.exe`, `.lnk`, `.bat`/`.cmd`, `.appref-ms`, `.url`), open file, open folder, open URL, run an allowed command, switch to an application window, internal QuickRing actions (settings, editor, temporary hide, compact mode, collapse).
- **Per-slot settings:** name, label, icon (built-in SVG set, any symbol or emoji), custom image (scale, position, fit), icon from the application, arguments, working folder, post-launch behaviour, order, clearing.
- Every action can be tested with the **Test action** button before saving.

### Smart application switching
- Windows are enumerated through the Windows API: `EnumWindows`, `GetWindowThreadProcessId`, `QueryFullProcessImageNameW`, `IsWindowVisible`, `GetWindowLongPtrW` and `DwmGetWindowAttribute` (the last one filters out cloaked UWP windows).
- If the application is already running, QuickRing restores a minimized window (`ShowWindow(SW_RESTORE)`) and brings it to the front (`SetForegroundWindow`), with Alt-key and `AttachThreadInput` fallbacks if Windows refuses.
- **Several windows of one application:** cycle through them, take the most recently active, match by part of the title, or always launch a new instance.
- Processes are matched by full `.exe` path or by `.exe` name (useful for Microsoft Store and self-updating apps). An already active window can be minimized on repeat click. For `.lnk` shortcuts the real `.exe` is resolved with `shell.readShortcutLink`.
- **When something goes wrong:** no window found — a new instance is launched; focus denied by Windows — the window is still restored and a clear message is shown; activation failed — a new instance is launched; the app needs administrator rights — it is started through the Windows shell with a UAC prompt.

### Appearance
- **Hub:** size, shape (circle, rounded square, square, hexagon, octagon, diamond), corner radius, colour, background and opacity, gradient, border, shadow, blur, glow, icon, image, animation (pulse, breathe, spin, glow), label.
- **Each of the 8 slots** is fully independent: the same parameters plus opacity, icon colour, label colour and size, appear animation, hover (grow, lift, glow, tilt) and press (shrink, ripple, flash) animations.
- **Ring:** radius, scale, opening angle (30–360°), start angle, spacing, rotation direction and speed, inertia, snap to slots, open and close animations, opacity, ring base.
- **Effects** can be switched on and off separately: glow, blur, shadow, gradient, hover, smooth transitions.

### Visual design editor
- Pick an element on the left: hub, slots 1–8, ring, labels, theme scene, motion & droplet, or extra elements. Only its parameters are shown on the right, with search.
- **Live preview** in the editor and, at the same time, on the real QuickRing on your desktop. Slots can be selected by clicking in the preview or in the overlay itself (editing mode).
- Copy and paste style: slot → slot, hub → slot, slot → hub, to all slots. Reset a single element or everything, with confirmation.
- **Undo/Redo** (`Ctrl+Z` / `Ctrl+Y`); a series of quick changes to one field (e.g. a slider drag) is undone in one step.
- Built-in and custom themes can be loaded, updated or saved from here.

### Custom themes
Create, name, save, apply, overwrite, rename, delete, export and import. A theme stores the **complete** appearance including all slot styles. Images are embedded in the exported JSON so a theme file moves to another computer as one file.

### Settings window (13 sections)
General, Controls, Circle to Search, Hotkeys, Slot settings, Appearance, Design editor, Themes, Animations, Overlay behavior, Performance, Data storage, About. Settings are searchable and saved automatically (autosave can be switched off; then use the Save button and QuickRing asks on exit). Hotkeys are recorded by pressing the combination; conflicts are shown immediately.

### Modes
Normal; Compact (smaller scale); Setup mode (the ring stays open while settings are open); Editing mode (while the editor is open a click on a slot selects it in the editor); Temporary hide for N minutes. Also: tray icon with menu, launch with Windows, closing the settings window does not quit the app.

### Overlay and system
- Transparent frameless always-on-top window, hidden from the taskbar, click-through in inactive zones. The window may extend past the screen edge when the hub is snapped.
- **Multiple monitors and DPI:** all coordinates are in DIP. After a resolution or scale change QuickRing stays at the same place on its monitor; if the monitor is unplugged it moves to the primary one.
- Windows lock: the ring collapses and the overlay hides; after unlock it comes back with its position and "always on top" restored.
- Only one instance runs; starting it again opens the settings of the running one.

---

## Where settings are stored

Everything lives in `%APPDATA%\QuickRing\` (`app.getPath('userData')`):

```text
%APPDATA%\QuickRing\
├── config\config.json   — main configuration (JSON)
├── themes\*.json        — custom themes
├── secure\ai-keys.json — encrypted API keys of Circle to Search
├── assets\              — images and icons (the config only holds "asset:<name>" references)
├── backups\             — config-*.json backups and corrupt-config-*.json copies
└── logs\quickring.log   — log
```

Override the folder with `QuickRing.exe --data-dir="D:\QuickRingData"`.

Saving is atomic (temporary file, `fsync`, `rename`); autosave fires 350 ms after a change and everything pending is flushed on exit. The configuration is validated against a schema on load: invalid fields fall back to defaults, the rest is kept. A backup is made on every start (last 10 kept by default).

## Restoring a configuration

1. **Automatic.** If `config.json` is corrupt, QuickRing keeps a copy as `backups\corrupt-config-*.json`, restores the latest valid backup and tells you. With no backups, defaults are used.
2. **From the UI.** Settings → Data storage → Backups → Restore (the current configuration is backed up first).
3. **Import.** Data storage → Import settings… loads a file saved with Export settings… (images are inside the file).
4. **By hand.** Quit QuickRing (tray → Quit) and copy a `backups\config-*.json` over `config\config.json`.
5. **Reset.** Data storage → Reset appearance / Clear all slots / Reset all settings (confirmation and backup first).

---

## Security

- All windows use `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. The preload exposes only listed IPC channels and events.
- Every IPC message is checked three times in the main process: the sender is one of our windows loaded from `src/renderer`; that window may use the channel (`overlay:*` is overlay-only); the payload passes validation (`src/core/ipc/validators.js`) and config changes are checked against the schema. The `security` section cannot be changed over the generic channel.
- The renderer never passes paths to launch. Slot actions come from the main process configuration by slot index. The **+** flow only accepts files picked in the system dialog, plus website addresses (http and https only).
- **Custom commands:** off by default and enabled only after confirmation; allowed files are added only through the system file dialog; launched without `shell: true`; the characters `& | < > ^ % ! "` are forbidden in `.bat`/`.cmd` arguments.
- **URLs:** http(s), mailto, ftp, ms-settings and schemes you added yourself are allowed; `javascript:`, `file:` and `data:` are always blocked.
- **CSP** on every page; navigation and new windows are blocked. Images are served through the `qr-asset://` protocol, protected against leaving the `assets` folder. Website favicons are downloaded in the main process with size and time limits and stored as local assets.

---

## Project structure

```text
QuickRing/
├── package.json, package-lock.json, README.md
├── assets/icons/                 icon.ico, icon.png, tray.png
├── tools/                        make-icons.py (icon generation), check-syntax.js
├── tests/                        node:test unit tests + smoke/run-smoke.js
└── src/
    ├── main/                     main process
    │   ├── main.js               entry: userData, qr-asset protocol, single instance
    │   ├── appController.js      wires services, modes, system events
    │   ├── windows/              overlayWindow.js (overlay, click-through, drag, edge snap, monitors), auxWindows.js
    │   ├── ipc/registerIpc.js    IPC handlers with sender and payload checks
    │   ├── services/             circleSearch (session and windows), regionCapture, aiService, keyStore, configService, actionExecutor, slotAdder (+ menu, icons, favicons), hotkeyService, trayService, logger
    │   └── diagnostics/selfTest.js  built-in self-test (--smoke-test)
    ├── preload/                  restricted APIs (contextBridge): preload.cjs, menuPreload.cjs, selectPreload.cjs, searchPreload.cjs
    ├── renderer/
    │   ├── overlay/              overlay: gestures, inertia, keyboard, "+" prompt
    │   ├── select/, search/      Circle to Search: area selection (one per monitor), result window
    │   ├── settings/             settings window (13 sections, search, themes gallery)
    │   ├── editor/               visual design editor
    │   ├── components/           ringView, gooAnimator (droplet effect), sceneArt (theme artwork), styleBuilder, formControls, styleFields, icons, modal
    │   └── styles/               common.css, ring.css, scene.css
    ├── core/                     platform-independent logic (no Electron)
    │   ├── storage/              schema and validation, ConfigStore (backups, recovery), AssetStore, atomic writes
    │   ├── themes/               ThemeStore, built-in presets
    │   ├── ring/                 geometry.js, edgeSnap.js, inertia.js, spring.js (spring / droplet physics)
    │   ├── slots/                slotActions.js, slotOps.js, slotAdd.js
    │   ├── applications/         windowMatcher.js
    │   ├── security/             pathPolicy.js, commandPolicy.js
    │   ├── editor/history.js     Undo/Redo
    │   ├── search/               selection.js (geometry, mask), providers.js (AI formats), markdown.js
    │   ├── ipc/validators.js
    │   └── util/objectPath.js
    └── platform/
        ├── index.js              platform selection
        ├── shared/               honest "platform not supported" implementation
        └── windows/              win32api.js (koffi), windowManager.js, system.js (autostart)
```

To support another OS, implement `platform/<os>/` with the same interface (`windowManager`, `system`).

---

## Quality checks

- `npm test` — unit tests: storage, corrupt JSON recovery, backups, import/export of settings and themes with images, schema and validation, Undo/Redo, ring geometry, monitors and DPI, inertia, slot action planning, path/URL/command security, window matching, IPC validation and preload↔main channel parity, CSS generation, koffi signatures, plus edge snapping on all sides and corners and across monitors, position round-trip, built-in theme validation and application, the "+" flow, slot reordering, and spring / droplet / inertia physics.
- `npm run test:smoke` — launches the real Electron app with `--smoke-test` in a temporary data folder and checks overlay, hit-test and click-through, expand, wheel rotation, drag rotation, position saving, settings and editor windows, live preview, Undo/Redo, style copying, themes, compact mode, error handling, hotkeys and disk writes, plus edge snapping in the real window, all five space themes (with screenshots), the droplet animation (frames while opening and closing, idle state when closed, fallback and low-power modes), the "+" flow with every kind of slot and the full-ring message, and the new settings UI. Screenshots go to `<data-dir>/selftest/`.
- The Circle to Search part of the self-test asks a real model when `QR_AI_URL` (OpenAI-compatible address) and `QR_AI_MODEL` are set, for example `QR_AI_URL=http://127.0.0.1:11434/v1 QR_AI_MODEL=qwen3-vl:2b-instruct npm run test:smoke`; otherwise that part is reported as NOT RUN.
- **On Windows:** `QuickRing.exe --smoke-test --data-dir=%TEMP%\qr-selftest`; results are written to `%TEMP%\qr-selftest\selftest\result.json`, and window enumeration through the Windows API is checked as well.

## Known limitations

- Only Windows 10 and 11 are officially supported. On other systems the app starts, but smart window switching honestly reports that it is unavailable.
- The "Blur" effect blurs only QuickRing's own content; Chromium cannot blur the desktop behind a transparent window.
- Windows of applications running as administrator cannot be activated from QuickRing without administrator rights (UIPI); the fallback behaviour applies.
- Universal Windows Platform apps such as Calculator run inside `ApplicationFrameHost.exe`; use "Switch to application window" with a title match for them.
- Editing of `.exe` resources is disabled in the build (`signAndEditExecutable: false`) so it builds without Wine. `QuickRing.exe` inside an installation therefore shows the default Electron icon, while the installer, shortcuts, windows and tray use the QuickRing icon. Build on Windows without that option to embed the icon.
- Builds are not code-signed, so Windows SmartScreen may warn on first launch.
- The edge-snap, click-through at the screen edge, multi-monitor, DPI and droplet performance behaviour was verified with logic tests and on a virtual Linux display; it has not been tested on a live Windows desktop.
