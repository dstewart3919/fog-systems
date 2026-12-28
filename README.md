# Fog Systems

A real-time WebGL2 harbour for trying 111 ways to render fog, one at a time, on a phone or a desktop.

Play it: https://dstewart3919.github.io/fog-systems/

- **Techniques:** distance and height fog, fog in shapes, cards and particles, ray marching, froxel and voxel grids, fluid simulation, light in fog, stylised fog, real fogs, Unreal fog and tricks from other engines.
- **Compare:** split the screen between any two techniques, or against no fog.
- **Code:** see and copy the shader behind each technique.
- **Settings:** sun, visibility, fog height, patchiness and wind. Some techniques add their own settings, named as in Unreal.

## Controls

Drag to look. Use the stick or WASD to fly, Q and E for down and up, Shift to go faster. The left and right arrow keys change technique. Tap the water in "Simulated fog" to blast a hole.

A link such as `#shafts` or `#uevol` opens one technique directly.

## Files

`index.html` is the whole app, with no libraries. It is made from the parts in `src/`:

| File | What it holds |
| --- | --- |
| `src/01-page.html` | Page and styles |
| `src/02-shared-shaders.js` | Shared shader code, fog density recipes and the ray marcher |
| `src/03-techniques.js` | Every technique: name, text, view, weather, settings and shader |
| `src/04-passes.js` | Grids, smoothing, cards, fluid and scene shaders |
| `src/05-scene.js` | WebGL setup, noise and the harbour models |
| `src/06-render.js` | Frame data and drawing |
| `src/07-controls.js` | Buttons, sliders, camera and main loop |

After changing a part, run `./build.sh`.
