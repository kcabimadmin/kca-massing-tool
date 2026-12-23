# KCA Massing Tool

Draw building footprints over a DXF, give them storeys and a use, see them in 3D and read areas and homes live.
Phase 0: the drawing test.

- A static page: no server, no install, no build step. Chrome or Edge.
- Drawings and options stay on the user's computer. Nothing is uploaded.
- **This repository is public. Never add project drawings, presets or options to it.**

| File | What it does |
|---|---|
| `js/model.js` | option file, rules, figures |
| `js/geom.js` | polygons |
| `js/dxf.js`, `js/dxfw.js` | DXF reader and its worker |
| `js/snap.js` | underlay index, snap, ortho |
| `js/view.js` | plan and 3D |
| `js/main.js` | interface |
| `js/terr.js`, `js/seat.js` | terrain and trees; where the buildings stand on the terrain |
| `js/mview.js`, `js/skview.js` | Model view and Sketch view of the 3D, and their PNG |
| `js/sheet.js`, `js/pdf.js` | print sheet with title block; PDF writer |
| `js/crop.js`, `js/section.js`, `js/secs.js` | model extent, section box, section lines in plan |
| `js/cam.js` | the axonometric and the perspective camera, and from one to the other |
| `js/views.js` | the list of saved 3D views, each with its camera, style and section box |
| `js/pres.js` | Presentation: the option as a PDF of A3 pages |
| `js/web.js`, `web/page.html` | Presentation as interactive pages: the 3D and the tables in one HTML file |
| `js/pack.js`, `js/pageview.js`, `web/view.html` | Presentation as interactive pages: the Model and the Sketch, each in one HTML file that carries the tool's own code |
| `js/looks.js` | The Materials and Style menus and the frame of Export PNG, for the tool and for those pages |
| `sw.js` | offline copy; add new files to its list |
| `lib/` | three.js 0.187.0 (MIT), unmodified except the import path in `orbit.js`; `three.web.js` is the part of it that `web/page.html` uses, bundled with `esbuild --bundle --minify --format=iife --global-name=THREE`; `three.all.js` is all of `three.module.js`, bundled the same way from `export * from './three.module.js'`, for `js/pack.js` (make both again when three.js is updated) |

Run locally: `python -m http.server` in this folder, then open http://localhost:8000.
Tests: `node test/run.mjs` (add DXF paths to read and time them).