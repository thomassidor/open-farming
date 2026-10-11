# Asset overrides

Every image in the game (crop textures, machines, animals, building roofs, map markers) is
drawn in code and registered by id in `src/assets/index.ts`. To replace one with artwork,
save an image here named after the asset id:

```
src/assets/files/bld-barn.png        # the barn roof, on the map and in the Build panel
src/assets/files/cow.webp            # dairy cows, on pastures and in the Animals panel
src/assets/files/p-ripe-oats.png     # the ripe oats texture
```

PNG, WebP, SVG and JPG work. The file is stretched to the asset's size in CSS px, so keep the
same aspect ratio, and draw it 2–3× larger for sharp results. Sprites that turn on the map
(machines, animals, roofs) face **north** (front at the top); roofs have the long side across.
Crop textures must tile seamlessly. Their rows normally turn to follow each field; a
replacement file is used as it is, in every direction.

To see every id and its size, open the dev server with `?assets`
(http://localhost:5173/?assets). A file whose name matches no id is ignored with a console warning.
