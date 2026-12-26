# QuickRing

A circular quick-access launcher for Windows 10 and 11. A small hub floats above your windows; click it and a ring of your apps, files and websites opens around it.

<!-- Add a GIF, then uncomment: ![QuickRing](docs/screenshots/demo.gif) -->

## Features

- Up to 8 slots for apps, files, folders, websites and commands
- Find an app just by typing its name
- Circle to Search: select part of the screen and ask an AI (needs your own API key or server)
- Translate text directly on the image
- Themes and a visual design editor
- English and Russian interface

## Installation

Download the `Portable` or `Setup` build from **Releases**. The builds are not code-signed, so Windows SmartScreen may show a warning.

## Controls

| Action | Result |
|---|---|
| Click the hub | Open or close the ring |
| Hold the hub | Circle to Search |
| Drag with the mouse wheel button | Move QuickRing |
| Right-click the hub | Settings |
| `Ctrl+Alt+Space` | Open the ring from the keyboard |

## Privacy

The selected area is sent to your chosen AI service only after you press **Send**. API keys are stored encrypted on your computer.

## Build from source

Requires Node.js 20 or newer.

```bash
npm install
npm start
npm run build
```

More details: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)

## License

[MIT](LICENSE)
