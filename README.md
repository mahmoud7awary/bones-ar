# bones-ar

Created by Mahmoud Elhawary & Salma Elhawary. Copyright (c) 2026 Mahmoud Elhawary & Salma Elhawary. All rights reserved. See `LICENSE.txt`.

Web AR for the figures of an anatomy book of the upper limb (109 pages). Static files, no build step.

- `scenes.json`: the figures of each page (parts, colours, labels, view, moving joints). `parts.bin`: the meshes.
- `recog.js`, `recog.bin`: name the page that the camera sees. `tracks.bin`: the tracking image of each page. The three `.bin` files are zlib-compressed.

- `licence.js`: the activation code. The data files (`scenes.json`, `book.json` and all `.bin`) are encrypted and open only after activation.
- `reader.js`, `book.json`, `book-N.bin`: the book inside the app (WebP pages). `sw.js` keeps everything on the phone when the app is opened from a home screen icon.

Bones and muscles: BodyParts3D, (c) The Database Center for Life Science, CC BY 4.0, simplified and coloured. Nerves, vessels, ligaments, capsules, planes and arrows are simplified models made for this app. Tracking: MindAR 1.2.5 (MIT), patched in `controller-mGt1s8dJ.js` to track on the 256 px keyframe and to accept unpacked target data. Rendering: three.js r160 (MIT). Unpacking on older phones: fflate (MIT).
