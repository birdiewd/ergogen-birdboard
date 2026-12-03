# birdboard v4.6

A split keyboard designed with [Ergogen](https://ergogen.xyz). The keycap legends are UV printed.
It's handwired, like the [Scotto44](https://scottokeebs.com/blogs/keyboards/scotto44): there is no PCB. The Gateron
low-profile switches clip into a 3D-printed plate that covers just the keys. The 1N4148 diodes
and the 18 AWG solid copper rows and columns are soldered straight onto the switch pins. Each
half has a pod at the top right of its case, by the inner column. The RP2040-Zero sits in it, and
its USB-C port, out of the top wall, is the connection to the computer. A USB-C breakout, the link to the
other half, sits under the right-most thumb key, its port out through the wall at the board's edge
there (an opening in the wall, with a plate tab over it as the MCU's has, no pod). The plate covers the pod.

## Setup

```bash
pnpm install
```

## Generating the STLs

The printable STLs are kept in the repo in `stl/`:

| File | Part |
| --- | --- |
| `keyboard_case.stl`, `keyboard_case_right.stl` | cases, with the module seats and standoffs, and a 0.8 mm chamfer round the bottom edge. A lip runs round the inside of the wall for the plate's edge to rest on: its top is level with the plate's underside, `lip_w` (1.2 mm) wide, with a 45° underside so it prints without supports, and it stops either side of each USB opening, with no lip across it. Grip treads: 8 round bumps (`tread_*` units, 1 mm radius) stand out of the wall's outside face, evenly spaced along two faces on each half, the MCU pod's right face and the right-most thumb key's lower face (which runs at that key's angle); they're added to the case after it's built, in `wiring/build.js` (the `_tread_marks` outline marks the faces), and nothing else changes. Magnet recesses: 4 pockets per half (`magnet_*` units: 10 x 3 x 2 mm magnets lying flat, pockets 0.15 mm oversize, cut 1.2 mm down into the floor from the inside, leaving 0.4 mm under each), each beside a standoff and clear of the pins, diodes, wires, modules and wall; the halves fold floor to floor for transport and the right half's pockets are the left's mirrored, so each meets its partner. Glue one half's magnets the opposite way round to the other's so they attract. Each standoff is 5 mm across under the plate and flares out at 10° a side to 6.9 mm on the floor (`standoff_*`), trimmed where it would reach into a module's pocket. Its M2 heat-set insert hole is 3.2 mm across at the top and narrows at 10° a side to 2.2 mm, then runs straight down to the floor (`insert_*` in config.yaml) |
| `switchplate.stl`, `switchplate_right.stl` | switch plates (they also cover the pods) |

The case and plate print in one colour.

## Keycaps and legends

The keycaps are our own: low profile, Chicago Steno style, for the KS-33's MX-style cross stem.
Their legends are UV printed on a eufyMake E1. Everything is generated from
[config.yaml](config.yaml) (the `cap_*` and `holder_*` settings) and the keymap plan,
[keymap/legends.json](keymap/legends.json).

### Chicago-style caps, printed on their side

Two side profiles traced from a picture run the full width of the cap. Each cap is one
piece, with the stem post joined under its top and its end level with the bottom of the skirt,
so the post rides on the switch's slider and the skirt can't reach the plate at bottom-out.

| File | Part |
| --- | --- |
| `stl/keycap_cs_top_1u.stl` | top row: 8.55 mm at its peak, 7.6 mm near the back, 4.3 mm near the front. Turned round, tall side to the front, it's the bottom row's cap too (print 24) |
| `stl/keycap_cs_home_1u.stl` | home row: 4.74 mm in the middle, 3.5 mm near the front and back, the same both ways. Also the 1u thumb keys (print 20) |
| `stl/keycap_cs_home_1u_homing.stl` | home row with a homing bump, for F and J: a rounded bar 5 mm long standing `cap_cs_homing_bump` (0.6 mm) proud of the face, 2.5 mm from the front edge (print 2) |
| `stl/keycap_cs_thumb_1_5u.stl` | 1.5u inner thumb key, in the home row's profile (print 2) |
| `stl/keycap_holder.stl`, `stl/keycap_holder_right.stl` | holds the left, or the right, half's 24 caps, faces level, on the E1's bed (the same but for the thumb slot, which tips the other way); "LEFT" or "RIGHT" is engraved in the blank bottom-right corner (`holder_label_*`) |

**The profiles:** the side views are in [art/cs_profiles.png](art/cs_profiles.png), with
[art/cs_profiles_zoom.png](art/cs_profiles_zoom.png), a sharper screenshot of their tops.
`node art/trace-profile.js` traces them into `art/cs_profiles.json` and draws
[art/cs_profiles.svg](art/cs_profiles.svg) to check them by:
- **Scale:** each shape's width at its base is the cap's 18 mm depth, and its base is the
  bottom of the skirt.
- **Smoothing:** the two pictures' traces are averaged and smoothed. The result stays
  within 0.1 mm of the traces, and its control points are crowded into the corners.
- **Home row:** its profile is averaged with its own mirror image, so it's the same front
  and back.

**The cap:** the left and right faces have a draft of `cap_draft` over the cap's height, and the top's
left and right edges are chamfered `cap_cs_edge` (0.6 mm). The top has a shallow dish:
`cap_cs_dish` (0.8 mm) deep in the middle, easing to nothing at the left and right edges
and at the front and back, on top of the profile (the heights in the table above are the
profile's, along the edges; set `cap_cs_dish` to 0 for a flat top). Inside, a hollow keeps
`cap_top_t` (1.2 mm) under the curved top, measured from the dish's lowest line, and is no
higher than the 3.3 mm skirt, so it's lower near a rounded edge and under the dish. The top over the stem is 1.24 mm thick on the home cap.
The 1.5u thumb cap's top isn't level across its width. It follows the curve in
`art/cs_thumb_curve.json`, which was traced from a sketch: a long gentle slope up to its plain
end, and a sweep down to the bottom at its other end, with no chamfer or end face there. At
the middle of the profile the top is 4.7 mm high at the plain end, 4.0 mm over the stem and
2.5 mm 2.4 mm from the swept end. It has no dish. The hollow follows the curve, so the top is
`cap_top_t` thick all the way down, and the hollow stops with a straight drop where its
ceiling gets down to 0.4 mm. The swept end's two corners are rounded `cap_cs_thumb_corner_r`
(3 mm) seen from above. Over the socket the top is about 0.9 mm thick. The cap still
prints on its plain end. The swept end goes at the key's lower end: on the left half the cap
is turned round, and on the right half it isn't. Its side profile is the same both ways, so
only that end shows which way it goes. To change the curve, edit the json: each point is the
height, as a share of the profile's, at a place from the swept end (0) to the plain end (1).

**Printing:** the caps print lying on their left face, and the STLs are already turned that
way. So every layer is the profile, and the curve comes out smooth whatever its shape.
Lying like that, the hollow's right side is a ceiling: a flat overhang, since both side
walls are `cap_wall` thick and drafted alike, so it may need supports.
The stem post runs sideways, 3.6 mm out from the top with nothing under it. Its round
underside is an overhang, so if it sags on your printer, add a support under the post in the
slicer.

**Supports:** each cap also has a `_supported` STL (`keycap_cs_*_supported.stl`): the cap with
a scaffold beside it, a separate solid that touches the cap nowhere. A thin round-ended
baseplate lies on the bed next to the cap's open end, with two leaning struts from it into the
open end. Each strut is round, `sup_foot_w` (5 mm) wide where it stands on the bed, and tapers
evenly to `sup_arm_w` (1.6 mm) at the top, where it splits into a fan of three tines. The
tines are `sup_tine_root_w` (1.2 mm) wide where they split off and taper evenly to `sup_w`
(0.8 mm) at their ends, which stop `sup_gap` (0.08 mm, one layer) short of the stem post's
underside and of the hollow's ceiling, so the scaffold breaks away by hand.
The 1.5u thumb cap has only the post's strut. Its ceiling slopes, so printed upright it
overhangs past 45 degrees for only 0.5 mm, and a ceiling gets tines only if that's over
`sup_overhang_ok` (2 mm).
The build checks every part's distance to the cap and stops if one is closer than the gap.
Print the plain STL if you'd rather use the slicer's supports.

They sit in the legend holder. Put each bottom-row cap in the holder turned
round, tall side to the front, as it sits on the keyboard, so its legend prints the right way
up. The holder tips each pocket so its cap's face lies level: the top row's faces lean about 16°
on the key, so those pockets are tipped that much the other way (and the bottom row's the
opposite way, being turned round). Every face's middle ends up at the same height above the
bed, so the printer head sees one level, and a legend is printed true, not stretched down a
slope. The faces are dished, so a few tenths of a millimetre of curve is what's left. The 1.5u
thumb cap's face also slopes across its width, down to its swept end, so its pocket is tipped
sideways too, about 4°: a line through the stretch of the face that isn't steep (`cap_cs_print_slope`),
which roughly halves the height difference across it; the swept end itself can't be levelled. That cap is turned round on the left half and
not on the right, so the left half's thumb pocket tips one way and the right's the other:
print the holder for the half you're printing. Set
`holder_tilt: false` for the old upright pockets.

**Fit:** the cross socket's clearance is `cap_stem_tol`. It's 0.2 mm, the best fit from an
earlier fit test of 0.05 to 0.2 mm. If the stems grip too tightly or too loosely on another
printer, change it and export again.

### Planning the legends

Run `npm run view` and open http://localhost:4600/keymap (or **Keymap ↗** in the viewer):
- **Keys:** both halves are shown as they're laid out. Click a key and type its legends. Each
  legend goes in its own corner, reading clockwise from the top left:
  - **Base:** top left.
  - **Shift:** top right, in the shift colour.
  - **Raise:** bottom right, in its colour.
  - **Lower:** bottom left, in its colour.

  A key with only a base legend (space, enter, the media keys) has it in the middle instead.
  Two legends in the same row shrink together if they'd run into each other.
- **Colours:** the menu beside the base legend can draw it in the shift colour or a layer's
  colour instead, e.g. for the key that switches to that layer (the middle thumb keys are Lower
  and Raise). The **Top** menu fills the key's whole top with the shift colour or a layer's
  colour, printed under its legends.
- **Moving between keys:** Tab, Shift+Tab and Enter.
- **Faces:** the **Flat caps / Chicago caps** switch at the top picks which caps the keys are
  drawn as. With Chicago caps, each key shows the face of the cap it takes, seen from above
  (the bottom row's turned round). The face is outlined, and darker wherever it's steeper than
  `cap_cs_print_slope` (30°), because a UV-printed legend lands stretched there. Keep legends
  on the lighter part. The legends are laid out on a flat top, so this is a check, not a
  change to where they print.
- **Icons:** the icon panel searches Font Awesome Free's 1,895 icons by name and search terms.
  Click one to put it in the legend you're editing. In a legend, an icon is written as its
  name between colons, `:volume-high:`. Solid style is the default; `:regular/keyboard:` and
  `:brands/apple:` pick the others. Unicode symbols (⌘ ⌥ ⏎ and the like) still work too.
- **Layers and style:** each layer's name, colour and place on the cap (either side, or any
  corner), the cap colour, legend sizes, and the legends' padding from the edges of the cap's
  top: **Padding** sets the left-and-right (`style.side.padX`) and the top-and-bottom
  (`style.side.padY`) separately. The base and shift legends have a place menu too:
  either side, any corner, or their old spots (the middle for base, centred along the top for
  shift). The buttons at the top show one layer at a time.
- Changes save to `keymap/legends.json` on their own.

The legends are set in Segoe UI Bold, with Segoe UI Symbol for symbols. These are read from
Windows' fonts folder at build time and written into the print files as outlines, so the printer
never substitutes a font. Other TrueType fonts can be set in the plan's `style`. Symbol fonts
draw arrows and icons small and light, so symbols are drawn larger and bolder than the font has
them, centred on the letters' height: `style.symbol.scale` (1.4 times) and
`style.symbol.weight` (fattened by 0.07 mm all round).

Icons come from [Font Awesome Free](https://fontawesome.com) 6.7.2, whose fonts and icon list
are kept in [keymap/fonts/fontawesome/](keymap/fonts/fontawesome/). Its icons are licensed
under CC BY 4.0 and its fonts under the SIL OFL 1.1; see the
[licence](keymap/fonts/fontawesome/LICENSE.txt). (Version 6 is used because version 7 ships
only compressed web fonts.) An icon's size is set by `style.icons.scale`: its em square is
that many cap heights (1.3).

### Printing the legends on the E1

`npm run stl` writes the print files to `keymap/print/`:
- `print_left.svg`, `print_right.svg`: one half's legends each, at true size. The drawing is
  exactly the holder's outline, 219 × 81 mm. That fits the E1's mini flatbed (330 × 90 mm),
  and the build stops if a change to the `holder_*` settings would make it too big for it.
- `preview_left.svg`, `preview_right.svg`: the same on the holder, with each slot's key named.

1. Print the holder and the caps, then put one half's caps in the holder, top up. The 1.5u
   cap goes in the wide slot, and the cut-off corner goes top left. Lay the holder along the
   mini flatbed.
2. In eufyMake Studio, import that half's print file. Line its edges up with the holder in
   the camera view, and size it to 219 × 81 mm if it isn't already.
3. Use a white underlay if the caps are a dark colour, so the coloured legends stay bright.
4. Print, then swap in the other half's caps and do the same with its print file. The
   preview shows which key each slot's cap belongs to.

## Wiring guide

`npm run build` also draws a wiring guide for each half: `output/wiring/wiring_left.svg` and
`wiring_right.svg`. Each is seen from below, as you wire it. The matching
`output/wiring/report_*.md` files have the MCU pin map, the assembly order and the wire lengths.
Both halves use the same pin map.

## Other commands

- `npm run build`: builds Ergogen and the wiring guides into `output/`.
- `npm run view`: starts the local viewer at http://localhost:4600. It rebuilds on every edit and shows the outlines and the 3D cases. In the 3D tab, **Assembled** puts the plates on their standoffs, the right half beside the left, and the two keycap holders in front (the left's, then the right's), and a Chicago-style keycap on every key (the bottom row's turned round). The caps sit `cap_seat` (3 mm, an estimate) above the plate.
