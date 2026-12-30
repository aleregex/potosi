# Potosí's logo

The mark is two pillars and a P. The word is set in IBM Plex Serif, weight 600. Ink is `#121212`.

| File | What it is | Use it |
|---|---|---|
| `potosi-mark.svg`, `potosi-mark-white.svg` | The mark alone, as vectors | At any size, on light or dark |
| `potosi-mark.png`, `potosi-mark-white.png` | The mark alone, 1024 px, no background | Where vectors are not accepted |
| `potosi-icon.png`, `potosi-icon-dark.png` | The mark on a square, 1024 px | Profile pictures and app icons |
| `potosi-logo.png`, `potosi-logo-white.png` | The mark and the word, no background | Headers, slides and the video |
| `potosi-banner.png`, `potosi-banner-light.png` | A banner with one sentence, 1200 by 630, on ink and on white | Link previews and project pages |
| `potosi-banner-wide.png` | The same on ink, 1500 by 500 | Profile headers |

The app does not read these files: its header draws the mark in `app/ui/logo.tsx`, and the browser's icons are `app/icon.svg`, `app/apple-icon.png` and `app/favicon.ico`, where Next.js looks for them. The site serves this folder at `/brand/`.
