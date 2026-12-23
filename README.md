# MEDUSA demos

Browser-only demos of the MEDUSA program editor, graph editor and run dashboard.
**Keep this repository private until the lab has reviewed it.**

The pages are the real MEDUSA interfaces. `src/server.js` answers their requests
in the page, so there is no Flask server and nothing connects to the lab. Compiling
runs MEDUSA's own validator and compiler in the browser through Pyodide.

```sh
npm install
npm run build     # writes the static site to dist/
npm run serve     # http://localhost:4330/
npm test          # needs Playwright, see tests/demos.test.mjs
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

Page changes are listed in `PAGES` in `scripts/build.mjs`. The files in `vendor/` are
unmodified copies; `vendor/SOURCES.md` records their commits. To update one, replace
the copy, change its commit there and run the tests.

`dist/` uses relative links, so it can be served from any folder of a site.
