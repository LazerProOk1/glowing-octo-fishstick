# Credits

## Terrain detail atlas

`terrain/atlas.png` is a 2048x2048 grayscale atlas (4x4 tiles of 512x512), derived from the
ambientCG textures listed below (Color maps only: resized, converted to luminance, normalized).
Built by `tools/build-terrain-atlas.py`. Colour comes from the biome palette, not from the textures.

| Slot | Texture | Source | License | Used for |
|------|---------|--------|---------|----------|
| 0 | Grass005 | https://ambientcg.com/view?id=Grass005 | CC0 1.0 | plains, steppe detail |
| 1 | Moss002 | https://ambientcg.com/view?id=Moss002 | CC0 1.0 | forest, taiga, jungle detail |
| 2 | Ground054 | https://ambientcg.com/view?id=Ground054 | CC0 1.0 | desert detail |
| 3 | Rock051 | https://ambientcg.com/view?id=Rock051 | CC0 1.0 | hills, mountains detail |
| 4 | Snow010A | https://ambientcg.com/view?id=Snow010A | CC0 1.0 | tundra, glacier detail |
| 5 | Ground087 | https://ambientcg.com/view?id=Ground087 | CC0 1.0 | swamp detail |
| 6 | Paper001 | https://ambientcg.com/view?id=Paper001 | CC0 1.0 | paper grain, water |

License text: https://creativecommons.org/publicdomain/zero/1.0/

## Fonts

- `fonts/PT_Sans-Web-Regular.ttf`, `fonts/PT_Sans-Web-Bold.ttf`: PT Sans by ParaType
  (https://www.paratype.com), from the google/fonts repository:
  https://raw.githubusercontent.com/google/fonts/main/ofl/ptsans/PT_Sans-Web-Regular.ttf and
  https://raw.githubusercontent.com/google/fonts/main/ofl/ptsans/PT_Sans-Web-Bold.ttf
  (unmodified). License: SIL Open Font License 1.1, full text in `fonts/OFL.txt`. Used for UI text.
- `fonts/OFL.txt`: license text of PT Sans (SIL OFL 1.1), from
  https://raw.githubusercontent.com/google/fonts/main/ofl/ptsans/OFL.txt
- `fonts/PT_Serif-Web-Regular.ttf`, `fonts/PT_Serif-Web-Bold.ttf`: PT Serif by ParaType, from
  https://github.com/google/fonts/tree/main/ofl/ptserif (unmodified). License: SIL Open Font
  License 1.1 (same text as `fonts/OFL.txt`, with the reserved font name "PT Serif"). Used for
  titles and names, in the manner of map lettering.

## UI icons

`icons/*.svg` — [Phosphor Icons](https://phosphoricons.com) v2.1.1, **duotone** weight
(package `@phosphor-icons/core`, https://github.com/phosphor-icons/core), license **MIT**
(Copyright (c) 2023 Phosphor Icons). Unchanged files, renamed by their role:

| File | Phosphor icon |
|------|---------------|
| population.svg | users-three |
| food.svg | grains |
| wood.svg | log |
| stone.svg | mountains |
| farm.svg | barn |
| sawmill.svg | axe |
| quarry.svg | shovel |
| housing.svg | house-line |
| granary.svg | warehouse |
| winter.svg | snowflake |
| spring.svg | plant |
| summer.svg | sun |
| autumn.svg | leaf |
| famine.svg | skull |
| disease.svg | virus |
| built.svg | hammer |
| town.svg | house-simple |
| hourglass.svg | hourglass-simple |
| scout.svg | person-simple-hike |
| explore.svg | binoculars |
| settlers.svg | tent (fill set to white for map tinting) |
| authority.svg | campfire |
| way-fields.svg | grains |
| way-herds.svg | cow |
| way-forage.svg | basket |
| way-fish.svg | fish |
| find-copper.svg | hexagon |
| find-flint.svg | diamond |
| find-salt.svg | drop-half |
| find-amber.svg | circle-half |
| find-obsidian.svg | diamonds-four |
| goals.svg | scroll |
| choice.svg | signpost |

## Town sprites

`sprites/town-1.svg`, `town-2.svg`, `town-3.svg` — drawn for this project (no third-party source).
