# Devgarh: Lights Out

A realistic first-person horror game that runs in the browser, on a phone or a computer. Nothing to install.

![The entrance hall](screenshot.jpg)

Monsoon night, 1994. You are an electrician called out to a hill sanatorium. Nobody told you it closed in 1962. The front door locks behind you. Find four fuses, get the power back, and run.

Your torch lets you see. It also lets her find you.

**Warning:** sudden loud sounds and flashing light. Best with headphones, in the dark.

**[Play it in your browser](https://yatharthjorwal.github.io/devgarh-lights-out/)**

## Run it on your own computer

The game is plain HTML and JavaScript with no build step, but it has to be served, not opened as a file:

```
npx serve .
```

Then open the address it prints. three.js and the fonts load from the web, so you need to be online.

## Controls

| | Computer | Phone |
|---|---|---|
| Walk | W A S D | Left thumb |
| Run | Shift | Push past the ring |
| Look | Mouse | Drag on the right |
| Use | E | Hand button, or tap the thing |
| Torch | F | Torch button |
| Crouch | C | Crouch button |
| Floor plan | M | Folded sheet, top right |
| Pause | Esc | Top right |

A gamepad works too. The game saves as you go, in your own browser.

## What is where

| Folder | What it holds |
|---|---|
| `src/director.js` | Story, objectives, scares, saves and endings |
| `src/layout.js` | The floor plan everything else is built from |
| `src/story.js` | All the written text |
| `src/creature/` | The Matron: her body, cloth, movement and mind |
| `src/level/`, `src/props/` | The building and what is in it |
| `src/fx/` | Torch, lamps, rain, film look |
| `src/audio/` | Mixing, reverb and music |
| `src/ui/` | Notes, title, floor plan |
| `assets/` | Textures, models and sounds |
| `tools/`, `tests/` | Asset scripts, headless screenshots, a robot player |
| `CONTRACT.md` | How the modules fit together |

After `npm install`, `npm test` checks the player's movement and simulates the Matron's behaviour. The screenshot runner in `tools/shot.mjs` also needs `npx playwright install chromium`.

## Credits

Models and textures come from [Poly Haven](https://polyhaven.com) and [ambientCG](https://ambientcg.com), and the Matron's body from [MakeHuman](https://github.com/makehumancommunity/makehuman), all CC0. Fonts are under the SIL Open Font License and Apache 2.0. Sounds were synthesised for the game. Every source is listed in `credits.json`.

Made with Claude.

## Licence

All rights reserved. You may play the game and read the code, but not reuse, change or redistribute it. Third-party assets keep their own licences. See `LICENSE`.
