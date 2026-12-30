// Builds the static pages into dist/. Every change made to a MEDUSA page is listed
// in PAGES below or made by its start script. The build stops if an expected piece of
// text is missing: "swaps" replaces text, "expects" lists text that "head" and the
// start script rely on.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import yaml from 'js-yaml';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const readFirst = (...paths) => read(paths.find((path) => existsSync(new URL(path, root))) ?? paths.at(-1));
const out = (path) => new URL(`dist/${path}`, root);
const inline = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

if (!existsSync(new URL('sources/', root))) throw new Error('Run "npm run fetch" first to download the MEDUSA pages.');

function swap(html, from, to) {
  if (!html.includes(from)) throw new Error(`Expected text not found: ${from.slice(0, 80)}`);
  return html.replaceAll(from, () => to);
}

// Replaces a button's hover text, which describes the lab version.
function setTitle(html, id, title) {
  const tag = new RegExp(`(<button[^>]*id="${id}"[^>]*?)(?:\\s+title="[^"]*")?([^>"]*>)`);
  if (!tag.test(html)) throw new Error(`Button not found: ${id}`);
  return html.replace(tag, (_, start, end) => `${start} title="${title}"${end}`);
}

// ── libraries, hosted with the demos instead of on public CDNs ────────────
rmSync(out(''), { recursive: true, force: true });
mkdirSync(out('lib/pyodide'), { recursive: true });
const copy = (from, to) => cpSync(new URL(`node_modules/${from}`, root), out(`lib/${to}`));
for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) {
  copy(`pyodide/${f}`, `pyodide/${f}`);
}
copy('vis-network/standalone/umd/vis-network.min.js', 'vis-network.min.js');
copy('dagre/dist/dagre.min.js', 'dagre.min.js');
copy('js-yaml/dist/js-yaml.min.js', 'js-yaml.min.js');
for (const w of [400, 700]) {
  copy(`@fontsource/roboto-mono/files/roboto-mono-latin-${w}-normal.woff2`, `roboto-mono-${w}.woff2`);
}
writeFileSync(
  out('lib/fonts.css'),
  [400, 700]
    .map((w) => `@font-face{font-family:'Roboto Mono';font-weight:${w};font-display:swap;src:url(roboto-mono-${w}.woff2) format('woff2')}`)
    .join('\n'),
);

const zip = {
  'demo_compile.py': strToU8(read('src/compile.py')),
  'eln.py': strToU8(read('src/eln.py')),
  'eln_import.py': strToU8(read('sources/medusa-server/eln_import.py')),
  'medusa_runner/__init__.py': strToU8(''),
};
for (const f of readdirSync(new URL('vendor/medusa-runner/', root))) {
  zip[`medusa_runner/${f}`] = strToU8(read(`vendor/medusa-runner/${f}`));
}
for (const f of readdirSync(new URL('vendor/pyyaml/yaml/', root))) {
  if (f.endsWith('.py')) zip[`yaml/${f}`] = strToU8(read(`vendor/pyyaml/yaml/${f}`));
}
zip['yaml/LICENSE'] = strToU8(read('vendor/pyyaml/LICENSE'));
writeFileSync(out('lib/medusa.zip'), zipSync(zip));

// ── pages ─────────────────────────────────────────────────────────────────
const hide = (selectors) => `<style>${selectors}{display:none!important}</style>`;

// The gas and vacuum reservoirs share a pump port by design on this machine.
const PORT_RULE = 'if (targets.length > 1) { const [src';
const PORT_RULE_SHARED =
  "if (targets.length > 1 && !targets.every(t => ['Gas Reservoir Vessel', 'Vacuum Reservoir Vessel'].includes(t))) { const [src";

// medusa-apps does not track its schema files, so use the copies kept here until it does.
const YAML_SCHEMA = readFirst(
  'sources/medusa-apps/src/medusa_yaml_editor/schema.default.yaml',
  'vendor/medusa-apps/yaml-schema.default.yaml',
);
const DEVICE_SCHEMA = readFirst(
  'sources/medusa-apps/src/medusa_graph_editor/schema.default.json',
  'vendor/medusa-apps/graph-schema.default.json',
);

// Buttons in both editors. The last two only work on the lab server.
const EDITOR_BUTTONS = ['id="eln-btn"', 'id="device-btn"', 'onclick="openSchemaEditor()"'];
const LAB_BUTTONS = '#device-btn, button[onclick="openSchemaEditor()"]';

const PAGES = {
  program: {
    title: 'Program editor',
    export: ['Export YAML', 'Download the open program'],
    source: 'sources/medusa-apps/src/medusa_yaml_editor/templates/medusa_yaml_editor.html',
    swaps: [
      ['href="{{ config.home_url }}"', 'href="../run/" target="_top"'],
      ['{{ eln_dialog | safe }}', read('sources/medusa-apps/src/medusa_apps/eln_dialog.html')],
      ['{{ schema_json | safe }}', inline(yaml.load(YAML_SCHEMA))],
    ],
    expects: [
      ...EDITOR_BUTTONS,
      'function openFileBrowser()',
      'function saveToCurrentFile()',
      'function openFile(',
      'function loadFromYamlObject(parsed, filename, fromEditor = false)',
      'function saveYaml()',
      'function newExperiment()',
      'function buildYamlObject()',
      'function onEditorChange(',
      'function loadGraphFiles()',
      'function loadGraphNodes(filename)',
      'function _graphLayoutFilename()',
      'function showToast(',
      'id="meta-graph-layout-hint"',
      'id="editor-status"',
      "(state.metadata.name || 'experiment').replace(/[^a-z0-9_\\-\\.]/gi, '_') + '.yaml'",
    ],
    head: hide(LAB_BUTTONS),
    start: 'src/start-program.js',
  },
  graph: {
    title: 'Graph explorer',
    export: ['Export JSON', 'Download the open layout'],
    source: 'sources/medusa-apps/src/medusa_graph_editor/templates/medusa_editor.html',
    swaps: [
      ['href="{{ home_url }}"', 'href="../run/" target="_top"'],
      ['{{ eln_dialog | safe }}', read('sources/medusa-apps/src/medusa_apps/eln_dialog.html')],
      [PORT_RULE, PORT_RULE_SHARED],
      ["a.download = 'graph.json'", 'a.download = window.layoutName()'],
    ],
    expects: [
      ...EDITOR_BUTTONS,
      'function openFileBrowser()',
      'function saveToCurrentFile()',
      'function openFile(',
      'function handleFileLoad(',
      'function exportGraph()',
      'function showToast(',
    ],
    head:
      hide(LAB_BUTTONS) +
      `<script>window.DEMO_DEVICES=${inline(JSON.parse(DEVICE_SCHEMA))}</script>`,
    start: 'src/start-graph.js',
  },
  run: {
    title: 'Run dashboard',
    export: ['Export YAML + JSON', 'Download the selected program and the layout it uses'],
    source: 'sources/medusa-server/static/index.html',
    swaps: [
      ['href="/graph"', 'href="../graph/" target="_top"'],
      ['href="/program"', 'href="../program/" target="_top"'],
      // Pages that need the lab: logs, room sensors and cameras.
      ['href="/logs" class="nav-button"', 'hidden'],
      ['href="https://pth.ddomlab.org/pth/dashboard" target="_blank" class="nav-button"', 'hidden'],
      ['href="/camera" class="nav-button"', 'hidden'],
      ['href="/camera-live" class="nav-button"', 'hidden'],
      ["' (already on this device)'", "' (already in this browser)'"],
    ],
    expects: ['class="header-status"', 'class="eln-label"', 'id="eln-input"', 'id="import-btn"', 'id="action-btn"', "'action-btn btn-stop'"],
    head:
      hide('.nav-button[hidden], a[hidden], .sidebar-section + .sidebar-section') +
      // The connection light and the notebook (ELN) field, which reports runs.
      hide('.header-status, .eln-label:has(#eln-input)') +
      // Start becomes Stop during a simulation, so it is hidden only while it is not Stop.
      hide('#action-btn:not(.btn-stop)'),
    titles: {
      'import-btn': 'Copies the program and machine graph attached to an ELN experiment into this browser and selects the program.',
      'compile-btn': 'Turns the program into a numbered list of steps. Does not catch overflow errors.',
      'sim-btn': 'Plays back the compiled steps on screen. Does not run medusa.sim or check for errors.',
    },
    start: 'src/start-run.js',
  },
};

const CDN = [
  [/https:\/\/fonts\.googleapis\.com\/css2\?family=Roboto\+Mono[^"]*/g, () => 'fonts.css'],
  [/https:\/\/unpkg\.com\/(?:vis-network|dagre@[\d.]+)\/[^"]*\/([\w-]+\.min\.js)/g, (_, file) => file],
  [/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/js-yaml\/[^"]*\/([\w-]+\.min\.js)/g, (_, file) => file],
  [/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/codemirror\/[\d.]+\/([^"]*)/g, (_, path) => {
    const file = path.replace('.min.', '.');
    copy(`codemirror/${file.includes('/') ? file : `lib/${file}`}`, `codemirror/${file}`);
    return `codemirror/${file}`;
  }],
];
// The lab's elabFTW notebook, the only other site the pages may contact.
const ELN = 'https://eln.ddomlab.org';
const POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' " + ELN;

for (const [slug, page] of Object.entries(PAGES)) {
  let html = read(page.source);
  for (const text of page.expects) {
    if (!html.includes(text)) throw new Error(`${slug}: Expected text not found: ${text}`);
  }
  for (const [from, to] of page.swaps) html = swap(html, from, to);
  for (const [id, title] of Object.entries(page.titles ?? {})) html = setTitle(html, id, title);
  for (const [pattern, name] of CDN) html = html.replace(pattern, (...m) => `../lib/${name(...m)}`);
  const head = `<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="robots" content="noindex">
${page.head}
<script>window.ELN_SERVER=${inline(ELN)}</script>
${['server', 'compiler', 'eln'].map((name) => `<script>${read(`src/${name}.js`)}</script>`).join('\n')}`;
  html = swap(html, '<meta charset="UTF-8">', `<meta charset="UTF-8">\n${head}`);
  html = swap(html, '</body>', `<script>${read(page.start)}</script>\n</body>`);
  const left = html.match(/\{\{ \w|\{% |(?:src|href)="https?:[^"]*/);
  if (left) throw new Error(`${slug}: unhandled template tag or outside link: ${left[0]}`);

  mkdirSync(out(slug), { recursive: true });
  writeFileSync(out(`${slug}/app.html`), html);

  let shell = swap(read('src/shell.html'), '%TITLE%', page.title);
  shell = swap(shell, '%ELN%', ELN);
  shell = swap(shell, '%EXPORT%', page.export[0]);
  shell = swap(shell, '%EXPORT_TITLE%', page.export[1]);
  writeFileSync(out(`${slug}/index.html`), shell);
}
writeFileSync(out('index.html'), '<!doctype html><meta charset="utf-8"><title>MEDUSA (offline)</title><meta http-equiv="refresh" content="0;url=run/">');
console.log('Built dist/');
