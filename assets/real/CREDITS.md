# What the realistic look is made of

- `people_*.webp`, `near_people*`, `screens.webp`: made from avatars of the [Microsoft Rocketbox library](https://github.com/microsoft/Microsoft-Rocketbox), MIT licence (below).
- `near_aid*` (the first aid workers, and visitors on the ground): made by `art/real/near_aid.py` from the Rocketbox avatars Medical_Female_03 and Medical_Male_02 and the visitors of `near_people*`, MIT licence (below). Their clothes are recoloured and belong to no real service.
- `trees_*.webp`, `near_trees*`: made from Poly Haven models, CC0: jacaranda_tree, island_tree_01, island_tree_02, tree_small_02, searsia_lucida.
- `*_diff`, `*_nor`, `*_arm`: Poly Haven scans, CC0: leafy_grass, forrest_ground_01, park_dirt, brown_mud_03, gravel_floor_02, red_brick, painted_plaster_wall, white_sandstone_blocks_02, weathered_plank_siding, box_profile_metal_sheet, roof_tiles_14, roof_slates_03, square_cobblestone, aerial_beach_01, snow_02, asphalt_02, wood_chips.
- `kit*` (the food trucks, stalls, bars, toilets, barriers and furniture): modelled by `art/real/kit_models.py`; the signs and menus are drawn by `kit_signs.cjs`, with invented names, and the views behind the counters are rendered by `kit_rooms.py`. In them:
  - Poly Haven models, CC0: brass_pan_01, CashRegister_01, croissant, hamburger_buns, metal_stool_01, outdoor_table_chair_set_01, plastic_crate_02, plastic_crate_03, potted_plant_02, pot_enamel_01, small_lpg_tank, standing_chalkboard_01, strawberry_chocolate_cake, trashbag, wicker_basket_01, wine_barrel_01, wine_bottles_01, wooden_picnic_table.
  - Poly Haven scans, CC0: brown_planks_09, corrugated_iron_03, denim_fabric_03, hinoki_planks, metal_plate, plywood, rubber_tiles, weathered_brown_planks, white_planks_clean, wood_planks_grey.
  - those who serve: figures of `near_people*`, from the Microsoft Rocketbox library, MIT licence (below).
- `ambulance.*`: made for this game, the model by `art/real/ambulance.py` and its paint by `art/real/ambulance_livery.cjs`. The markings, the number and the plate are invented and belong to no real service.

The scripts in `art/real/` fetch the sources and render them in Blender.

## Microsoft Rocketbox

MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
