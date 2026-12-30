# MEDUSA offline

A browser-only copy of the MEDUSA program editor, graph editor and run dashboard, for
writing programs without access to the lab network. Nothing on it reaches the machine.

## Writing a program

1. In the graph editor, **Load** the machine's layout JSON. It then appears under Graph
   Layout in the program editor. Keep its file name: programs refer to layouts by name.
2. Write the program, or **Load YAML** to edit an existing one.
3. **Save YAML** downloads the file. Send it to a supervisor.
4. To check it, click the MEDUSA logo for the dashboard (the home page), then **Compile**.

**Import files** in the top bar loads programs and layouts from any page, several at a
time, and tells them apart by file extension. Use it to resume earlier work.
**Export** beside it downloads the open program or layout. On the dashboard it downloads
the selected program and the layout it uses.

Ctrl+S keeps a copy in the browser (`localStorage`) without downloading it, and the editor
reopens the last one. Loading or saving a file keeps a copy too, which is how the three
pages share it. These copies are for recovery, not storage: clearing site data or using
another browser loses them. **Clear browser copies** deletes them.

## Using the ELN

**ELN** in the editors, and **Import from ELN** on the dashboard, open the program and
graph attached to an elabFTW experiment. The editors can also upload the open work to one.
The first use asks for the user's own API key and says how to get it. **ELN key** in the top
bar changes or deletes it.

The key is kept in `localStorage` and sent only to the address in `ELN` in
`scripts/build.mjs`. It is not a cookie, because a cookie would also go to GitHub Pages with
every request. Other pages on the same `github.io` address can read `localStorage`.

elabFTW must allow requests from this site. In its docker-compose file, set these and
restart it (`POST` is for uploads):

```yaml
- ALLOW_ORIGIN=https://ddomlab.github.io
- ALLOW_METHODS=GET, POST
- ALLOW_HEADERS=Content-Type, Authorization
```

Without that, export the experiment from the ELN as a `.eln` file and open it with **Import
files**. That needs no key. Both ways run medusa-server's `eln_import.py`, so they choose
and name files as the lab server does.

## Building

The pages are the real MEDUSA interfaces. `src/server.js` answers their requests
in the page, so there is no Flask server and nothing connects to the lab. Compiling
runs MEDUSA's own validator and compiler in the browser through Pyodide.

```sh
npm install
npm run fetch     # downloads the MEDUSA pages into sources/
npm run build     # writes the static site to dist/
npm run serve     # http://localhost:4330/
npm test          # first time: npx playwright install chromium
```

## What differs from the lab version

- Simulate replays the compiled steps at two seconds each. It does not run `medusa.sim`.
  A notice says so each time Simulate is pressed.
- The Start button, the ELN field that reports runs, connection light and "Open from / Send to" button
  are hidden. Stop appears while a simulation plays.
- ELN requests use the visitor's own key, not the lab server's.
- Ctrl+S keeps a copy in the browser, and leaving an editor with unsaved changes shows a warning.
- Export names a layout after the file that was loaded, not `graph.json`.
- Validation errors appear on the dashboard. In the lab they are only in the output log.
- Validate accepts the gas and vacuum reservoirs sharing a pump port.
- Schema editing, logs, sensors and cameras are hidden.
- No layout or program is included. Both editors open empty until a file is loaded.
- Hover text on Compile and Simulate describes this site.

## Updating

`.github/workflows/deploy.yml` rebuilds, tests and publishes the site on every push to
`main`, once a day, and from **Actions > Build and deploy > Run workflow**. Each run
downloads the branches named in `sources.json`. If a build or test fails, the live site
stays as it was.

- **A build error "Expected text not found":** a MEDUSA page changed where this site
  edits or relies on it. Update `PAGES` in `scripts/build.mjs`, and the page's script in
  `src/start-*.js` if it uses that text.
- **A page calls a new server address:** add the answer to `src/server.js`.
- **The compiler or schemas changed:** replace the copies in `vendor/` and update
  `vendor/SOURCES.md`.

`dist/` uses relative links, so it can be served from any folder of a site.
