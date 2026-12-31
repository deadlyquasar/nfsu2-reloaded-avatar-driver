# NFSU2 Reloaded Avatar Driver

Put your own character in your car in [nfsu2.xyz](https://nfsu2.xyz). Drop in a VRM, GLB or FBX avatar, check it in a test car, and download a widget with your character in it.

Everything runs in your browser. The avatar is never uploaded.

## Use it

1. Open the page (or download `index.html` and double-click it).
2. Drop in a `.vrm`, `.glb` or `.fbx` with a humanoid skeleton. With an FBX, drop its texture pictures (PNG, JPEG, WebP) as well, and its Unity Human Template (`.ht`) or `.fbx.meta` if you have one: they tell which bone is which.
3. Switch off parts you don't want, and check the bones and faces.
4. Download the widget and add it in nfsu2.xyz.
5. In a car, press **Alt+J**. Pick a pose, drag the dots to fit the seat, then drag the window corners onto the real windows.

FBX files have to be the binary kind, which is what Blender, Unity projects, Maya and Mixamo use. GLB files have to be uncompressed. PSD and TGA pictures have to be saved as PNG first.

## What doesn't carry over

Special shaders, hair and cloth physics, and outfit switches. Characters with unusual skeletons may not work.

## Before you share a finished widget

It contains the whole avatar, and people could take it out again. Many avatar licenses don't allow that, so check with the creator first. This repository contains no avatars.

## Change it

The parts are in `src/`. Run `python build.py` to put them together into `index.html`.

- `widget.js`, `widget-head.html`: the widget itself
- `fbx.js`: reads FBX files and Unity bone lists
- `convert.js`: reads the avatar and packs it for the widget
- `stage.js`: the test car in the preview
- `page.html`: the converter page

By DangerDook & Claude. Not connected to nfsu2.xyz or EA. Includes [meshoptimizer](https://github.com/zeux/meshoptimizer), MIT license, see `src/meshoptimizer-LICENSE.md`.
