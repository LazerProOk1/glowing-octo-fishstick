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

## UI icons

`icons/*.svg` — from [game-icons.net](https://game-icons.net) (repository https://github.com/game-icons/icons),
license **CC BY 3.0** (https://creativecommons.org/licenses/by/3.0/). Changed: the black square background
removed, the fill made black so the icon can be used as a CSS mask and tinted by the UI.

| File | Original | Author |
|------|----------|--------|
| population.svg | two-shadows | Lorc |
| food.svg | wheat | Lorc |
| wood.svg | wood-pile | Delapouite |
| stone.svg | stone-pile | Delapouite |
| farm.svg | barn | Delapouite |
| sawmill.svg | hand-saw | Delapouite |
| quarry.svg | mining | Lorc |
| housing.svg | hut | Delapouite |
| granary.svg | granary | Delapouite |
| winter.svg | snowflake-2 | Lorc |
| spring.svg | sprout | Lorc |
| summer.svg | sun | Lorc |
| autumn.svg | falling-leaf | Lorc |
| famine.svg | tombstone | Sbed |
| disease.svg | virus | Lorc |
| built.svg | hammer-nails | Lorc |
| town.svg | huts-village | Delapouite |
| hourglass.svg | hourglass | Lorc |

## Town sprites

`sprites/town-1.svg`, `town-2.svg`, `town-3.svg` — drawn for this project (no third-party source).
