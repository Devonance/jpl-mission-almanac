# JPL Mission Almanac

A static site: no build step, no server code. Open `index.html` through any web server
(`python3 -m http.server` in this folder) or publish the folder as it is.

## Where things live

| Path | What it is |
|---|---|
| `data/missions.json` | One record per line.  |
| `data/schema.json` | The list of vectors. Every filter, colour-by option, table column, chart axis, compare row and thread comes from here. |
| `data/overrides.json` | Hand fixes applied last: any field of any record, dial paths, photo picks. |
| `data/story.json` | The scrolling chapters: years, text, featured record ids, camera hints. |
| `data/extra.json` | Optional. An array of extra records loaded on top of `missions.json`. |
| `tools/fetch_images.py` | Downloads the NASA Image Library photo named in each record's `imgSrc`. |
| `js/data.js` | Loading, derived vectors, the dial model. |
| `data/people.json` | People per record id: principal investigators, co-investigators, project managers and scientists, each with a source link. Merged at load. |
| `data/media.json` | Picture per record id for records with no `img` of their own: file, title, credit, licence, source. Merged at load. |
| `tex/` | Earth and Moon textures for the 3D views. |
| `js/dial.js` | The 3D stage (three.js): the dial, the globe, line drawing, camera controls. |
| `js/solar.js` | The Solar System view: planets, mission arcs, the year slider. |
| `js/charts.js` | Timeline, trade space with Pareto frontier, cross-tab, threads. |
| `js/app.js` | Routing, filters, story, index, table, compare, sources, dossier. |

## Add or change records

1. Quick way: put records in `data/extra.json` (same shape as a line of `missions.json`). They load at once.
3. One-off fix to a field: add it under the record id in `data/overrides.json`, then run the build.

## Add a new vector

Put the value on the records (for example `"trl": 9` or `"fundingLine": "Discovery"`), then add one
entry to `data/schema.json`:

```json
{"key": "fundingLine", "label": "Funding line", "type": "enum", "group": "What", "facet": true, "color": true, "table": true, "thread": true}
{"key": "trl", "label": "TRL at start", "type": "number", "axis": true, "better": "high"}
```

- `type`: `enum` (one value), `tags` (a list; use `"sub": "name"` for lists of objects) or `number`.
- `facet` puts it in the filter rail, `color` in colour-by, `table` in the table, `thread` in Threads.
- `axis` makes a number available in the trade-space chart and cross-tab medians; `log` gives it a log scale;
  `better` (`high` or `low`) sets the default Pareto direction.
- `order` fixes the order of values, `colors` and `labels` set their colours and display names.
- A vector computed from other fields goes in `DERIVE` in `js/data.js` and is named with `"derive"`.

## Sources

Each record lists the public pages it draws on. Source letter: V primary source, R reference source, U details pending.

Independent project. Not affiliated with or endorsed by NASA, JPL or Caltech.

## Controls in the 3D views

Drag to turn and tilt. Right-drag, shift-drag or two fingers to pan. Wheel or pinch to zoom. Click Earth or a planet to travel there. Double-click empty sky to reset.
The renderer draws only when something moves, caps pixel ratio at 1.5 and lowers it by itself on slow machines.
