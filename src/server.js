// In-page stand-in for the MEDUSA Flask server. It answers the requests the
// interfaces make, so they run unmodified with nothing behind them.
(() => {
  const STORE = 'medusa-demo-files';
  const STEP_MS = 2000; // one compiled step per log poll, so none is skipped on screen
  const realFetch = window.fetch.bind(window);

  // ── files (shared by the three pages through localStorage) ──────────────
  let memory = {}; // { 'graphs/x.json': text, 'programs/y.yaml': text }
  const changes = () => {
    try {
      return JSON.parse(localStorage.getItem(STORE)) ?? {};
    } catch {
      return memory;
    }
  };
  const store = (next) => {
    memory = next;
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
      return true;
    } catch {
      return false; // storage blocked or full: edits last until the page closes
    }
  };
  // A null entry marks a deleted file.
  const files = () =>
    Object.fromEntries(Object.entries(changes()).filter(([, text]) => text !== null));

  // The program and layout last saved or loaded here, so each page opens on the same work.
  const LAST = 'medusa-demo-last';
  const lastFiles = () => {
    try {
      return JSON.parse(localStorage.getItem(LAST)) ?? {};
    } catch {
      return {};
    }
  };
  window.lastFile = (directory) => {
    const name = lastFiles()[directory];
    return `${directory}/${name}` in files() ? name : null;
  };
  function setLastFile(filepath) {
    const [directory, ...name] = filepath.split('/');
    try {
      localStorage.setItem(LAST, JSON.stringify({ ...lastFiles(), [directory]: name.join('/') }));
    } catch {
      /* storage blocked: the pages open empty */
    }
  }

  // For the editors: keep a copy that survives closing the tab. Resolves to whether it did.
  window.keepInBrowser = async (filepath, content) => {
    const response = await window.fetch('/files/save', { method: 'POST', body: JSON.stringify({ filepath, content }) });
    return (await response.json()).kept === true;
  };
  // For the import button in the top bar. The text is stored as it is in the file.
  window.browserCopy = (filepath) => files()[filepath];
  window.browserFiles = files;
  window.importCopy = (filepath, text) => {
    const kept = store({ ...changes(), [filepath]: text });
    if (kept) setLastFile(filepath);
    return kept;
  };
  window.showKept = (kept, button) =>
    window.showToast(
      kept
        ? `Saved in browser. Make sure to export with ${button} at the end of your session.`
        : `Could not save in browser. Export with ${button} now to keep your work.`,
      kept ? 'warning' : 'error',
    );

  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fail = (error, status = 400) => json({ error }, status);
  const isYaml = (path) => /\.ya?ml$/.test(path);

  function listFiles(directory, pattern) {
    const suffix = (pattern ?? '*').replace('*', '');
    const names = Object.keys(files())
      .filter((path) => path.startsWith(directory + '/') && path.endsWith(suffix))
      .map((path) => path.slice(directory.length + 1));
    return json({ directory, files: names.sort() });
  }

  function getFile(path) {
    const text = files()[path];
    if (text === undefined) return fail(`File not found: ${path}`, 404);
    try {
      return json({ content: isYaml(path) ? window.jsyaml.load(text) : JSON.parse(text) });
    } catch (e) {
      return fail(`Could not read ${path}: ${e.message}`);
    }
  }

  function saveFile({ filepath, content }) {
    if (!/^(graphs\/.+\.json|programs\/.+\.ya?ml)$/.test(filepath ?? '')) {
      return fail('Save layouts as graphs/<name>.json and programs as programs/<name>.yaml');
    }
    const overwritten = filepath in files();
    const text = isYaml(filepath)
      ? window.jsyaml.dump(content, { lineWidth: -1, noRefs: true })
      : JSON.stringify(content, null, 2);
    const kept = store({ ...changes(), [filepath]: text });
    setLastFile(filepath);
    return json({ success: true, file: filepath, overwritten, kept });
  }

  function deleteFile({ filepath }) {
    if (!(filepath in files())) return fail(`File not found: ${filepath}`, 404);
    store({ ...changes(), [filepath]: null });
    return json({ success: true, file: filepath });
  }

  // ── simulated run ───────────────────────────────────────────────────────
  const run = { active: false, startedAt: null, message: null, plan: null, graph: null, ports: {}, log: [], id: 0 };
  let starting = null; // status polls wait for this, so the page keeps its COMPILING… state
  let resume = null;

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function log(message, level = 'INFO') {
    const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString();
    run.log.push(`[${now.slice(0, 19).replace('T', ' ')}] ${level} — ${message}`);
  }

  function devices(graph) {
    const found = {};
    for (const link of graph?.links ?? []) {
      if (link.type === 'volumetric' && link.source_port != null) {
        (found[link.source] ??= {})[link.source_port] = link.target;
      }
    }
    return found;
  }

  // Ports to switch so the pump reaches a vessel, following the layout's tubing.
  function portsTo(vessel, pump) {
    const map = devices(run.graph);
    const search = (device, seen) => {
      for (const [port, target] of Object.entries(map[device] ?? {})) {
        if (target === vessel) return { [device]: port };
        if (map[target] && !seen.includes(target)) {
          const rest = search(target, [...seen, target]);
          if (rest) return { [device]: port, ...rest };
        }
      }
      return null;
    };
    return search(pump, [pump]) ?? {};
  }

  async function play(id, tag, stepMs) {
    const { steps } = run.plan;
    let stage;
    for (const [i, step] of steps.entries()) {
      if (step.stage !== stage) {
        if (stage !== undefined) log(`${tag}--- END stage '${stage}' ---`);
        stage = step.stage;
        log(`${tag}--- BEGIN stage '${stage}' (scheduled at ${step.at}) ---`);
      }
      log(`${tag}${step.skip ? 'Skipping' : 'Executing'} ${step.description}, Step ${i + 1}/${steps.length}`);
      if (step.skip || !stepMs) continue;
      if (step.action === 'transfer') {
        run.ports = { ...run.ports, ...portsTo(step.source, step.pump_id) };
        await wait(stepMs / 2);
        if (run.id !== id) return;
        run.ports = { ...run.ports, ...portsTo(step.destination, step.pump_id) };
        await wait(stepMs / 2);
      } else if (step.action === 'manual_intervention') {
        run.message = step.message;
        await new Promise((resolve) => (resume = resolve));
        run.message = null;
      } else {
        await wait(stepMs);
      }
      if (run.id !== id) return;
    }
    if (stage !== undefined) log(`${tag}--- END stage '${stage}' ---`);
    log(`${tag}All stages complete.`);
    run.active = false;
  }

  async function start({ yaml_file, mode, seed, steps }) {
    if (mode === 'live') return fail('This site is not connected to MEDUSA. Use COMPILE or SIMULATE.');
    const text = files()[`programs/${yaml_file}`];
    if (text === undefined) return fail(`yaml file not found: ${yaml_file}`, 404);

    let plan;
    try {
      plan = await window.compileProgram({ text, seed, steps });
    } catch (e) {
      console.error(e);
      return fail('The compiler could not be loaded. Check your connection and try again.', 503);
    }
    if (plan.errors.length) return fail(plan.errors.join(' '));

    const layout = files()[`graphs/${plan.graph_layout}`];
    const tag = mode === 'sim' ? '[SIM] ' : '[DRY RUN] ';
    Object.assign(run, {
      id: run.id + 1,
      active: true,
      startedAt: new Date().toISOString(),
      message: null,
      plan,
      graph: layout ? JSON.parse(layout) : null,
      ports: {},
      log: [],
    });
    log(`${tag}Loading experiment: ${plan.name ?? yaml_file}`);
    if (!layout) log(`Graph layout file not found: ${plan.graph_layout}`, 'WARNING');
    play(run.id, tag, mode === 'sim' ? STEP_MS : 0);
    return json({ status: 'started', yaml_file, mode, started_at: run.startedAt });
  }

  function stop() {
    run.id += 1;
    run.active = false;
    run.message = null;
    resume?.();
    log('Stopped by user.', 'WARNING');
    return json({ status: 'stopped' });
  }

  function proceed() {
    if (!run.message) return fail('no intervention pending', 409);
    run.message = null;
    resume();
    return json({ status: 'continued' });
  }

  async function status() {
    await starting;
    return json({
      running: run.active,
      pid: null,
      started_at: run.active ? run.startedAt : null,
      intervention: run.message ? { message: run.message } : null,
    });
  }

  function compiled() {
    if (!run.plan) return json({ available: false, name: null, total_steps: 0, steps: [] });
    return json({ available: true, name: run.plan.name, total_steps: run.plan.steps.length, steps: run.plan.steps });
  }

  function connections() {
    if (!run.graph) return json({ available: false, devices: [] });
    const list = Object.entries(devices(run.graph)).sort(([a], [b]) => a.localeCompare(b));
    return json({
      available: true,
      devices: list.map(([name, ports]) => ({
        name,
        ports: Object.entries(ports).map(([port, target]) => ({ port: Number(port), target })),
      })),
    });
  }

  // ── ELN (src/eln.js) ────────────────────────────────────────────────────
  const eln = (answer) => answer.then(json, (e) => {
    if (!e.status) console.error(e);
    return e.status ? fail(e.message, e.status) : fail('The import could not be run. Check your connection and try again.', 503);
  });

  // ── routes ──────────────────────────────────────────────────────────────
  const EDGE_TYPES = {
    volumetric: { description: 'Liquid/fluid connection', requires_port: true, has_tube_params: true, color: '#4682B4' },
    gas: { description: 'Gas line connection', requires_port: true, has_tube_params: true, color: '#808080' },
    thermal: { description: 'Thermal coupling (hotplate to vessel)', requires_port: false, color: '#DC143C' },
  };

  const routes = [
    [/\/api\/config$/, () => json({ device_url: 'demo', device_name: 'Demo', home_url: '/' })],
    [/\/api\/device-definitions$/, () => json(window.DEMO_DEVICES)],
    [/\/api\/edge-types$/, () => json(EDGE_TYPES)],
    [/\/api\/load-graph$/, async (_, { init }) => {
      try {
        return json(JSON.parse(await init.body.get('file').text()));
      } catch (e) {
        return fail(`Invalid JSON: ${e.message}`);
      }
    }],
    [/\/api\/export-graph$/, (_, { body }) =>
      new Response(JSON.stringify({ nodes: body.nodes ?? [], links: body.links ?? [] }, null, 2))],
    [/^\/files\/directories$/, () => json({ directories: ['graphs', 'programs'] })],
    [/^\/files\/list\/(.+)$/, ([, dir], { url }) => listFiles(dir, url.searchParams.get('pattern'))],
    [/^\/files\/get\/(.+)$/, ([, path]) => getFile(path)],
    [/^\/files\/save$/, (_, { body }) => saveFile(body)],
    [/^\/files\/delete$/, (_, { body }) => deleteFile(body)],
    [/^\/api\/files\/programs$/, (_, { url }) => listFiles('programs', url.searchParams.get('pattern'))],
    [/^\/health$/, () => json({ status: 'healthy', test_mode: false })],
    [/^\/eln\/experiments$/, (_, { url }) => eln(window.elnSearch(url.searchParams.get('q')))],
    [/^\/eln\/experiments\/(\d+)\/import$/, ([, id], { url }) => eln(window.elnImport(Number(id), url.searchParams.get('want')))],
    [/^\/eln\/experiments\/(\d+)\/uploads$/, ([, id], { body }) => eln(window.elnUpload(Number(id), body.files))],
    [/^\/control\/start$/, (_, { body }) => (starting = start(body))],
    [/^\/control\/stop$/, stop],
    [/^\/control\/continue$/, proceed],
    [/^\/control\/status$/, status],
    [/^\/control\/logs$/, (_, { url }) => json({ lines: run.log.slice(-(url.searchParams.get('n') ?? 20)), total: run.log.length })],
    [/^\/control\/hardware$/, () => json({ available: Object.keys(run.ports).length > 0, state: run.ports })],
    [/^\/control\/compiled$/, compiled],
    [/^\/control\/connections$/, connections],
    [/^\/control\/graph-check$/, () => json({ status: 'no_graph', changed: false }, 404)], // guards live runs only
  ];

  window.fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin === location.origin) {
      const path = decodeURIComponent(url.pathname);
      for (const [pattern, handle] of routes) {
        const match = pattern.exec(path);
        if (!match) continue;
        const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
        return handle(match, { url, init, body });
      }
    }
    return realFetch(input, init);
  };
})();
