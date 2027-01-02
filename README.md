# NFSU2 Reloaded Avatar Driver

Put your own character in your car in [nfsu2.xyz](https://nfsu2.xyz). Drop in a VRM, GLB or FBX avatar, check it in a test car, and download a widget with your character in it.

Everything runs in your browser. The avatar is never uploaded.

The widget has poses for driving, standing and sitting on the trunk, dots to move the head, hands and feet, masks for windows and bodywork, lighting with shadows, nodding to the music, and an animation made from poses you capture (Poses > Animation).

On a phone or tablet, a small round button on the left opens the menu while you are parked. While the avatar shows, the game passes on single taps only, so everything in the menu works with taps. Hide the avatar for a moment to drag things.

## Use it

1. Open the page (or download `index.html` and double-click it).
2. Drop in a `.vrm`, `.glb` or `.fbx` with a humanoid skeleton. With an FBX, drop its texture pictures (PNG, JPEG, WebP) as well, and its Unity Human Template (`.ht`) or `.fbx.meta` if you have one: they tell which bone is which.
3. Switch off parts you don't want, and check the bones and faces.
4. Download the widget and add it in nfsu2.xyz.
5. In a car, press **Alt+J**. Pick a pose, drag the dots to fit the seat, then drag the window corners onto the real windows.

FBX files have to be the binary kind, which is what Blender, Unity projects, Maya and Mixamo use. GLB files have to be uncompressed. PSD and TGA pictures have to be saved as PNG first.

## Clothes that move

Clothes always follow the bones. Pants and open jackets can also move by themselves: pant legs when the foot tips or the shin leans, a jacket when the arms move, the avatar leans or the car brakes and turns. For that, the clothes need shape keys (blend shapes) with the names below. The converter finds them by itself and shows them under "Loose clothes". In the game, the strength is under Custom > Movement > Loose clothes swing.

### Make the shapes with Blender

`blender/clothes_shapes.py` makes them from your own clothes with Blender's cloth simulation. It needs Blender 4.2 or newer.

1. Open your avatar in Blender, standing upright in its rest pose (T-pose or A-pose), about as big as a person, with the scale applied. The pants or the jacket has to be an object of its own, and the body has to be visible. Save a copy first.
2. Go to the Scripting tab, open `clothes_shapes.py` and press Run.
3. In the 3D view press N and open the tab "Clothes". Select the pants or the jacket, choose which it is, and check the bones it found.
4. Press "Make the shapes". Blender doesn't respond for a few minutes.
5. Export as GLB with shape keys on, or as binary FBX, and drop it into the converter page. Leave "Apply Modifiers" off, or Blender drops the shape keys, and turn compression off for a GLB.

It works best with one layer of evenly spaced polygons. Tight pants have nothing to move. Modifiers other than the armature are left out of the simulation. If the shapes look rough, smooth them in Blender like any shape key.

### Or make them by hand

Any name in front is fine, such as `Jeans_FootUp_L`. Use as many as you like. L is the avatar's own left. Each one is the full movement at the value 1, sculpted in the rest pose.

| Name | Fully on when |
|---|---|
| `FootUp_L`, `FootUp_R` | the toes point 28° up |
| `FootDown_L`, `FootDown_R` | the toes point 45° down |
| `ShinOut_L`, `ShinOut_R` | the shin is stretched 70° forward, so the cloth hangs towards the calf |
| `ShinOutHalf_L`, `_R` | a correction halfway to ShinOut |
| `ShinOutFootDown_L`, `_R` | a correction when ShinOut and FootDown are both on |
| `ArmDown_L`, `ArmDown_R` | the upper arm is 64° below a T-pose |
| `ArmForward_L`, `ArmForward_R` | the upper arm points 62° forward |
| `SwingForward`, `SwingBack`, `SwingLeft`, `SwingRight` | the jacket hangs 30° to that side, when the avatar leans or the car speeds up, brakes or turns |

## What doesn't carry over

Special shaders, hair physics, cloth physics other than the shapes above, and outfit switches. Characters with unusual skeletons may not work.

## Before you share a finished widget

It contains the whole avatar, and people could take it out again. Many avatar licenses don't allow that, so check with the creator first. This repository contains no avatars.

## Change it

The parts are in `src/`. Run `python build.py` to put them together into `index.html`.

- `widget.js`, `widget-head.html`: the widget itself
- `fbx.js`: reads FBX files and Unity bone lists
- `convert.js`: reads the avatar and packs it for the widget
- `stage.js`: the test car in the preview
- `page.html`: the converter page

`blender/clothes_shapes.py` is for Blender and isn't part of the page.

By DangerDook & Claude. Not connected to nfsu2.xyz or EA. Includes [meshoptimizer](https://github.com/zeux/meshoptimizer), MIT license, see `src/meshoptimizer-LICENSE.md`.
