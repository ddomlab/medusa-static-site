# MEDUSA demos

Browser-only demos of the MEDUSA program editor, graph editor and run dashboard.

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
- Start (a live run) is refused with a message.
- Validation errors appear on the dashboard. In the lab they are only in the output log.
- Validate accepts the gas and vacuum reservoirs sharing a pump port.
- The notebook (ELN) field searches made-up entries, and nothing is uploaded.
- Schema editing, logs, sensors and cameras are hidden.
- The sample layout is `10Valve_6BlueValve-gas.json` with vessels renamed. The sample
  program is a made-up dye dilution.
- Hover text on Start, Compile and Simulate describes the demo.

## Updating

`.github/workflows/deploy.yml` rebuilds, tests and publishes the site on every push to
`main`, once a day, and from **Actions > Build and deploy > Run workflow**. Each run
downloads the branches named in `sources.json`. If a build or test fails, the live site
stays as it was.

- **A build error "Expected text not found":** a MEDUSA page changed where the demo edits
  it. Update `PAGES` in `scripts/build.mjs`.
- **A page calls a new server address:** add the answer to `src/server.js`.
- **The compiler or schemas changed:** replace the copies in `vendor/` and update
  `vendor/SOURCES.md`.

`dist/` uses relative links, so it can be served from any folder of a site.
