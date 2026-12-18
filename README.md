# No Breakers Free Card Scanner

A free card scanning app from [No Breakers](https://no-breakers.com). Snap a card and the AI reads the year, set, player and card number, then adds the card to **your own** Google Sheet.

**Use it:** https://scanner.no-breakers.com. The app walks you through setup (about 15 minutes, once). Full instructions: https://scanner.no-breakers.com/help.html

## How it works

- The app runs in your phone's browser and talks straight to a small script inside **your** Google Sheet.
- Your cards, photos and sales live in your Google account. Your AI key and password stay in your sheet's Script Properties: never in the app, and never sent to No Breakers.
- You pay Anthropic only for your own AI reads.

## Files

- `index.html`: the app.
- `start/` (built from `src/start.html` and `src/start-app.png`): the landing page, scanner.no-breakers.com/start/. A first-time visitor to the app (not set up, not installed, no `?app`) is sent there; its buttons open the app with `?app=1`, and after that the app opens directly.
- `help.html` (built from `src/help.html`): full instructions: setup, scanning, settings, the optional eBay lookup, troubleshooting (scanner.no-breakers.com/help.html).
- `scanner-script.gs`: the sheet script that the app's setup screen has you paste into Extensions → Apps Script.
- `logo-wordmark.png`, `logo-badge.png`: No Breakers logos.
- `manifest.webmanifest`, `sw.js`, `icon-*.png`: make it installable as an app (Android, iPhone, computer).
- `tools/build_app.py`: builds `index.html` (see below).

## Test copy (dev)

**scanner.no-breakers.com/dev/** is a test copy: same app, hidden from Google, a red DEV ribbon, and it never installs or caches (the service worker skips /dev/). Changes go there first; *promote* builds the live pages.

```
python3 tools/build_app.py --dev   # test copy: dev/index.html, dev/help.html, dev/scanner-script.gs
python3 tools/build_app.py         # promote: index.html, help.html, scanner-script.gs
```

Sources: the app is built from the phone scanner (below); the help page and the sheet script live in `src/` (edit them there, never the built copies).

## How it's built

`index.html` is **built, not hand-edited**. It starts from the No Breakers phone scanner (`addAI.html` in the cardinventory repo), so fixes there reach this app too. `tools/build_app.py` downloads it, takes out everything personal to the shop (sheet link, site, game, cart), adds this app's own parts (welcome and setup steps, Reset, desktop/mobile views, AI and eBay switches, the Gemini option) and writes `index.html`, with a comment at the top naming the exact version it came from.

```
python3 tools/build_app.py                                       # download addAI.html from GitHub
python3 tools/build_app.py --addai ../cardinventory/addAI.html   # or use a copy on your computer
```

Needs Python 3, nothing else. For a new version: change `VERSION` in the script and the cache name in `sw.js`, then build.

Everything else (`help.html`, `scanner-script.gs`, `sw.js`, the manifest and icons) is edited directly. `scanner-script.gs` was made once from the No Breakers sheet script, minus the shop parts; it's the master copy now, so change it here.

## License

© 2026 No Breakers. Free to use with the No Breakers Free Card Scanner. Please don't resell, rebrand or republish it as your own.
