# Libi — 3D asset library

A personal, private 3D asset library and viewer that runs entirely in the browser.

- Opens GLB, glTF, OBJ, STL, PLY, FBX, DAE and 3MF files.
- Everything is stored locally in your browser (IndexedDB). No account, no tracking, no uploads.
- Loads the open-source [three.js](https://threejs.org) library (pinned version) from the jsDelivr CDN.
- Installable as an app (PWA): https://libi-app.github.io/urban-octo-telegram/
- Source is plain, readable HTML/JavaScript in `index.html` (no minification or obfuscation).

Security: a Content-Security-Policy restricts scripts to this page and the pinned three.js CDN. See `.well-known/security.txt` to report an issue.
