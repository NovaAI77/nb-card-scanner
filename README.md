# No Breakers Free Card Scanner

A free card scanning app from [No Breakers](https://no-breakers.com). Snap a card and the AI reads the year, set, player and card number, then adds the card to **your own** Google Sheet.

**Use it:** https://scanner.no-breakers.com. The app walks you through setup (about 15 minutes, once). Full instructions: https://scanner.no-breakers.com/help.html

## How it works

- The app runs in your phone's browser and talks straight to a small script inside **your** Google Sheet.
- Your cards, photos and sales live in your Google account. Your AI key and password stay in your sheet's Script Properties: never in the app, and never sent to No Breakers.
- You pay Anthropic only for your own AI reads.

## Files

- `index.html`: the app.
- `help.html`: full instructions: setup, scanning, settings, the optional eBay lookup, troubleshooting (scanner.no-breakers.com/help.html).
- `scanner-script.gs`: the sheet script that the app's setup screen has you paste into Extensions → Apps Script.
- `logo-wordmark.png`, `logo-badge.png`: No Breakers logos.
- `manifest.webmanifest`, `sw.js`, `icon-*.png`: make it installable as an app (Android, iPhone, computer).

## License

© 2026 No Breakers. Free to use with the No Breakers Free Card Scanner. Please don't resell, rebrand or republish it as your own.
