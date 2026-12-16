# Vibe Viewer

A Windows app that cycles through Google Street View scenes saved in your Chrome bookmarks.

## How it works
- Reads Chrome's local bookmarks file (default profile) and collects every Google Maps link inside the **places** folder on the bookmarks bar, including all nested subfolders. No Google sign-in, and Chrome doesn't need to be open.
- Shows each scene full-window with a crossfade.

## Controls
| Control | Key |
|---|---|
| Play / Pause | Space |
| Restart (back to the first scene) | Home |
| Shuffle on/off | S |
| Reload bookmarks | Ctrl+R |
| Interval (seconds, default 3) | — |
| Pan on/off (default off) | P |
| Previous / next | ← / → |
| Fullscreen | F, F11 or double-click |

Controls and caption fade out when the mouse is still.

## Street View source (Settings)
- **Hybrid** (default): free Maps Embed normally; clean Maps JavaScript view (no Google controls) when Pan is on.
- **Always embed**: free, unlimited, small Google controls visible, no panning.
- **Always clean**: no controls; billed as Dynamic Street View (5,000 free per month, then $14 per 1,000).

Clean-view loads are counted per month, and the app falls back to the free embed at 4,900 so you stay inside the free tier.

## API key
Needs a Google Maps Platform key with **Maps Embed API** and **Maps JavaScript API** enabled. Enter it in Settings. It is stored encrypted (Windows DPAPI) in `%APPDATA%\Vibe Viewer`, never in this repo.

## Develop
```
npm install
npm start
npm test
npm run dist   # on Windows: builds installer + portable exe in dist/
```
GitHub Actions builds the Windows installer and portable exe on every push to `main` (see the run's artifacts).
