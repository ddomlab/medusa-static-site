// Opens each built demo in Chromium. First time: npx playwright install chromium
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, afterEach, test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright';
import { server } from '../scripts/serve.mjs';

let browser, base, page, problems, eln; // eln: requests the fake notebook got, once a test starts it

before(async () => {
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => {
  await browser.close();
  server.close();
});
beforeEach(async () => {
  problems = [];
  eln = null;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.on('request', (r) => {
    if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(base) && !(eln && r.url().startsWith(ELN))) problems.push(`outside request: ${r.url()}`);
  });
  context.on('response', (r) => {
    if (r.status() >= 400 && !r.url().startsWith(ELN) && !r.url().endsWith('/favicon.ico')) problems.push(`${r.status()}: ${r.url()}`);
  });
  page = await context.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('dialog', (d) => d.accept());
});
afterEach(async (t) => {
  await page.screenshot({ path: `tests/output/${t.name.replace(/\W+/g, '-')}.png` });
  await page.context().close();
  assert.deepEqual(problems, []);
});

const ELN = 'https://eln.ddomlab.org/';
// The site ships no files, so tests put these in the browser first.
const fixture = (name) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const LAYOUT = { 'graphs/demo_layout.json': fixture('demo_layout.json') };
const PROGRAM = { 'programs/dye_dilution.yaml': fixture('dye_dilution.yaml') };
async function seed(files) {
  await page.goto(`${base}/run/`);
  await page.evaluate((files) => {
    localStorage.setItem('medusa-demo-files', JSON.stringify(files));
    localStorage.setItem('medusa-demo-last', JSON.stringify({ graphs: 'demo_layout.json', programs: 'dye_dilution.yaml' }));
  }, files);
}

async function open(slug) {
  await page.goto(`${base}/${slug}/`);
  const frame = page.frames().find((f) => f.url().endsWith('/app.html'));
  await frame.waitForLoadState('load');
  return frame;
}

test('the editors open empty and say where to load a layout', async () => {
  let app = await open('graph');
  await app.waitForFunction(() => network !== null);
  assert.equal(await app.evaluate(() => graphData.nodes.length), 0);
  app = await open('program');
  await app.locator('.form-hint', { hasText: 'No layouts in this browser yet' }).waitFor();
  assert.equal(await app.locator('.toast-error').count(), 0);
});

test('Ctrl+S keeps a copy that is there after the tab closes', async () => {
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  let app = await open('program');
  await app.locator('.form-hint', { hasText: 'No layouts in this browser yet' }).waitFor();
  await app.locator('#meta-name').fill('Draft one');
  await page.keyboard.press('Control+s');
  await app.locator('.toast', { hasText: 'Saved in browser' }).waitFor();
  assert.equal(downloads, 0);

  const context = page.context();
  await page.close();
  page = await context.newPage();
  app = await open('program');
  await app.waitForFunction(() => cmEditor.getValue().includes('Draft one'));
});

test('program editor reopens a program and its vials', async () => {
  await seed({ ...LAYOUT, ...PROGRAM });
  const app = await open('program');
  await app.waitForFunction(() => state.graphNodes.length > 0 && cmEditor.getValue().includes('Dye dilution series'));
  assert.equal(await app.evaluate(() => state.graphNodes.length), 21);
});

test('graph explorer draws a layout and validates it', async () => {
  await seed(LAYOUT);
  const app = await open('graph');
  await app.waitForFunction(() => graphData.nodes.length === 27 && graphData.links.length === 73 && clustersActive);
  // Two groups of vials plus the devices around them: proof that it was drawn, not only loaded.
  assert.ok((await app.evaluate(() => network.body.nodeIndices.length)) >= 10);
  assert.equal(await app.locator('.toast-error').count(), 0);
  await app.locator('button', { hasText: 'Validate' }).first().click();
  await page.waitForTimeout(800);
  assert.match(await app.locator('#validation-modal-body').innerText(), /No issues found/);
  await app.evaluate(() => closeModal('validation-modal'));
});

test('an edited program compiles and runs to the end', async () => {
  await seed({ ...LAYOUT, ...PROGRAM });
  let app = await open('program');
  await app.waitForFunction(() => cmEditor.getValue().includes('Dye dilution series'));
  await app.evaluate(async () => {
    const program = jsyaml.load(cmEditor.getValue());
    program.metadata.name = 'My edit';
    loadFromYamlObject(program, 'dye_dilution.yaml');
    await saveFileAs('programs/dye_dilution.yaml');
  });
  app = await open('run');
  await app.locator('#compile-btn:enabled').click();
  await app.locator('#steps-header', { hasText: 'My edit (15/15)' }).waitFor({ timeout: 20000 });
  assert.match(await app.locator('#steps-list').innerText(), /rinse_solvent → Vial1/);

  await app.locator('#steps-input').fill('8:10'); // one prompt and two transfers
  await app.locator('#sim-btn:enabled').click();
  await app.locator('#sim-modal', { hasText: 'Not a Real Simulation' }).waitFor();
  await page.screenshot({ path: 'tests/output/simulate-notice.png' });
  await app.locator('#sim-modal-cancel').click();
  await page.waitForTimeout(500);
  assert.equal(await app.locator('#stat-label').innerText(), 'STOPPED');
  await app.locator('#sim-btn:enabled').click();
  await app.locator('#sim-modal-confirm').click();
  await app.locator('#continue-btn').click({ timeout: 15000 });
  await app.locator('#ports-line', { hasText: 'Valve:' }).waitFor({ timeout: 15000 });
  await app.locator('#conn-list', { hasText: 'Dye Stock' }).waitFor({ timeout: 15000 });
  await app.locator('#stat-label', { hasText: 'STOPPED' }).waitFor({ timeout: 20000 });
});

test('controls that need the lab are hidden, and the notice is shown', async () => {
  await seed({ ...LAYOUT, ...PROGRAM });
  for (const slug of ['program', 'graph']) {
    const app = await open(slug);
    assert.ok(await page.locator('#notice', { hasText: 'NOT CONNECTED TO MEDUSA' }).isVisible());
    assert.ok(await app.locator('#device-btn').isHidden());
  }
  const app = await open('run');
  await app.locator('#sim-btn:enabled').waitFor();
  for (const id of ['#action-btn', '#eln-input', '.header-status']) assert.ok(await app.locator(id).isHidden(), id);
  assert.ok(await app.locator('#seed-input').isVisible());
  assert.match(await app.locator('#sim-btn').getAttribute('title'), /^Plays back/);
  await app.locator('#sim-btn').click();
  await app.locator('#sim-modal-confirm').click();
  await app.locator('#action-btn', { hasText: 'STOP' }).click({ timeout: 20000 });
  await app.locator('#action-btn').waitFor({ state: 'hidden' });
});

test('a loaded layout and program are shared by the pages and saved as files', async () => {
  let app = await open('graph');
  await app.waitForFunction(() => network !== null);
  const layout = { nodes: [{ type: 'Vessel', name: 'Lab Vial', settings: {} }], links: [] };
  await app.locator('#load-file').setInputFiles({ name: 'lab.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(layout)) });
  await app.waitForFunction(() => window.lastFile('graphs') === 'lab.json');
  let [download] = await Promise.all([page.waitForEvent('download'), app.locator('button', { hasText: 'Export' }).click()]);
  assert.equal(download.suggestedFilename(), 'lab.json');

  app = await open('program');
  await app.waitForFunction(() => state.graphFiles.includes('lab.json') && window.saveToCurrentFile === window.openFileBrowser);
  const program = 'metadata: {name: Lab run, graph_layout: lab.json}\nexperiment: []\ntreatments: []\n';
  await app.locator('#load-file').setInputFiles({ name: 'mine.yaml', mimeType: 'text/yaml', buffer: Buffer.from(program) });
  await app.waitForFunction(() => state.graphNodes.includes('Lab Vial') && window.lastFile('programs') === 'mine.yaml');
  [download] = await Promise.all([page.waitForEvent('download'), app.locator('button', { hasText: 'Save YAML' }).click()]);
  assert.equal(download.suggestedFilename(), 'Lab_run.yaml');

  app = await open('run');
  await app.waitForFunction(() => document.getElementById('program-select').value === 'Lab_run.yaml');
});

test('the home page is the dashboard, and the top bar imports files by extension', async () => {
  await page.goto(`${base}/`);
  await page.waitForURL('**/run/');
  const files = [
    { name: 'lab.json', mimeType: 'application/json', buffer: Buffer.from(fixture('demo_layout.json')) },
    { name: 'mine.yml', mimeType: 'text/yaml', buffer: Buffer.from(fixture('dye_dilution.yaml').replace('demo_layout.json', 'lab.json')) },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
  ];
  await page.locator('#import-files').setInputFiles(files);
  await page.locator('#import-status', { hasText: 'Imported lab.json, mine.yml' }).waitFor();
  assert.match(await page.locator('#import-status').innerText(), /Could not import notes\.txt/);
  const app = page.frameLocator('iframe');
  await app.locator('#compile-btn:enabled').waitFor();
  assert.equal(await app.locator('#program-select').inputValue(), 'mine.yaml');

  const exported = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()]);
    return download.suggestedFilename();
  };
  const names = [];
  const note = (download) => names.push(download.suggestedFilename());
  page.on('download', note);
  await page.locator('#export').click();
  for (let i = 0; i < 50 && names.length < 2; i++) await page.waitForTimeout(100);
  page.off('download', note);
  assert.deepEqual(names.sort(), ['lab.json', 'mine.yaml']);
  const editor = await open('program');
  await editor.waitForFunction(() => state.graphNodes.length === 21 && window.onExport);
  assert.equal(await exported(), 'Dye_dilution_series.yaml');
  const graph = await open('graph');
  await graph.waitForFunction(() => graphData.nodes.length === 27);
  assert.equal(await exported(), 'lab.json');
});

test('a broken program shows the real validation error', async () => {
  await page.goto(`${base}/run/`);
  await page.evaluate(() => {
    const text = 'metadata: {name: Broken}\nexperiment: [{stage: dose, at: 0h, actions: []}]\ntreatments: [{name: A, vials: [Vial1], stages: [{stage: dsoe, source: Dye Stock, volume: 1}]}]';
    localStorage.setItem('medusa-demo-files', JSON.stringify({ 'programs/broken.yaml': text }));
  });
  const app = await open('run');
  await app.locator('#program-select').selectOption('broken.yaml');
  await page.waitForTimeout(300);
  await app.locator('#program-select').selectOption('broken.yaml');
  await app.locator('#compile-btn:enabled').click();
  await app.locator('#error-msg', { hasText: "unknown stage 'dsoe'" }).waitFor({ timeout: 20000 });

  await page.locator('#reset').click();
  await page.waitForLoadState();
  assert.equal(await page.evaluate(() => localStorage.getItem('medusa-demo-files')), null);
});

// Stands in for elabFTW: experiments are { id: { title, files: { name: text } } }, oldest file first.
async function fakeEln(experiments, key = '1-good') {
  eln = [];
  await page.route(`${ELN}**`, async (route) => {
    const url = new URL(route.request().url());
    eln.push(url.pathname + url.search);
    const answer = (status, body) =>
      route.fulfill({ status, headers: { 'Access-Control-Allow-Origin': '*' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    if ((await route.request().headerValue('authorization')) !== key) return answer(401, { code: 401 });
    if (route.request().method() === 'POST') {
      const [, id] = url.pathname.match(/experiments\/(\d+)\/uploads$/);
      const [, name, text] = route.request().postData().match(/filename="([^"]+)"[^]*?\r\n\r\n([^]*?)\r\n--/);
      experiments[id].files[name] = text;
      return answer(201, '');
    }
    const [id, , upload] = url.pathname.replace('/api/v2/experiments/', '').split('/');
    if (!id) return answer(200, Object.entries(experiments).map(([id, { title }]) => ({ id: Number(id), title })));
    if (!experiments[id]) return answer(404, { code: 404 });
    const files = Object.entries(experiments[id].files);
    if (upload) return answer(200, files[upload - 1][1]);
    return answer(200, files.map(([real_name], i) => ({ id: i + 1, real_name })).reverse());
  });
}
async function giveKey(key) {
  await page.locator('#eln-input').fill(key);
  await page.locator('#eln-dialog button[type=submit]').click();
}
const RUN_FILES = {
  'instructions.yaml': fixture('dye_dilution.yaml'),
  'versions.yaml': 'MEDUSA: abc123\n',
  'graph.json': fixture('demo_layout.json'),
  'compiled.yaml': 'metadata: {}\nstages: []\n',
};
const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('medusa-demo-files')) ?? {});

test('an experiment is imported from the ELN with the user\'s own key', async () => {
  await fakeEln({ 7: { title: 'Dye run', files: RUN_FILES }, 8: { title: 'No files', files: {} } });
  let app = await open('run');
  await app.locator('#import-btn').click();
  await page.locator('#eln-dialog[open]').waitFor();
  assert.deepEqual(eln, []); // nothing is asked without a key
  assert.equal(await page.locator('#eln-dialog a').getAttribute('href'), `${ELN}ucp.php?tab=3`);
  await page.screenshot({ path: 'tests/output/eln-key.png' });
  await page.locator('#eln-cancel').click();
  assert.ok(await app.locator('#import-modal').isHidden());

  await app.locator('#import-btn').click();
  await giveKey('1-wrong');
  await app.locator('#import-list', { hasText: 'did not accept this API key' }).waitFor();
  await page.locator('#eln-key').click();
  await giveKey('1-good');
  await app.locator('#import-search').fill('d');

  await app.locator('.import-item', { hasText: '8 - No files' }).click();
  await app.locator('#import-error', { hasText: 'no program .yaml attached' }).waitFor({ timeout: 20000 });
  assert.deepEqual(await kept(), {});

  await app.locator('.import-item', { hasText: '7 - Dye run' }).click();
  await app.locator('#import-note', { hasText: 'Imported from ELN 7' }).waitFor({ timeout: 20000 });
  assert.equal(await app.locator('#program-select').inputValue(), 'eln7_Dye_dilution_series.yaml');
  const files = await kept();
  assert.deepEqual(Object.keys(files).sort(), ['graphs/eln7_demo_layout.json', 'programs/eln7_Dye_dilution_series.yaml']);
  assert.match(files['programs/eln7_Dye_dilution_series.yaml'], /graph_layout: eln7_demo_layout\.json/);
  assert.ok(!eln.some((path) => /uploads\/[24]\b/.test(path)), 'versions.yaml and compiled.yaml are not downloaded');
  await app.locator('#compile-btn:enabled').click();
  await app.locator('#steps-header', { hasText: '(15/15)' }).waitFor({ timeout: 20000 });

  // Importing again reuses both files.
  await app.locator('#import-btn').click();
  await app.locator('.import-item', { hasText: '7 - Dye run' }).click();
  await app.locator('#import-note', { hasText: 'already in this browser' }).waitFor({ timeout: 20000 });
  assert.equal(Object.keys(await kept()).length, 2);
});

test('the ELN key is kept for all pages, and deleted on request', async () => {
  await fakeEln({ 7: { title: 'Dye run', files: {} } });
  const kept = () => page.evaluate(() => localStorage.getItem('medusa-eln-key'));
  await open('graph');
  await page.locator('#eln-key').click();
  await giveKey('1-good');
  const app = await open('program');
  await app.locator('#eln-btn').click();
  await app.locator('#eln-list button', { hasText: '7 - Dye run' }).waitFor();
  assert.equal(await kept(), '1-good');
  await page.locator('#eln-key').click();
  await page.locator('#eln-forget').click();
  assert.equal(await kept(), null);
  await page.locator('#eln-key').click();
  await giveKey('1-good');
  await page.locator('#reset').click();
  await page.waitForFunction(() => localStorage.getItem('medusa-eln-key') === null);
});

test('the editors upload to the ELN and open from it', async () => {
  const experiments = { 7: { title: 'Draft', files: {} }, 8: { title: 'Already run', files: { ...RUN_FILES } } };
  await fakeEln(experiments);
  await seed({ ...LAYOUT, ...PROGRAM });
  await page.evaluate(() => localStorage.setItem('medusa-eln-key', '1-good'));
  let app = await open('program');
  await app.waitForFunction(() => cmEditor.getValue().includes('Dye dilution series') && window.onExport);
  await app.locator('#eln-btn').click();
  await app.locator('#eln-list button', { hasText: '7 - Draft' }).click();
  await page.screenshot({ path: 'tests/output/eln-dialog.png' });
  await app.locator('#eln-push').click();
  await app.locator('#eln-status', { hasText: 'Uploaded Dye_dilution_series.yaml and demo_layout.json to experiment 7' }).waitFor();
  assert.deepEqual(Object.keys(experiments[7].files), ['Dye_dilution_series.yaml', 'demo_layout.json']);
  assert.deepEqual(JSON.parse(experiments[7].files['demo_layout.json']), JSON.parse(fixture('demo_layout.json')));
  await app.locator('#eln-list button', { hasText: '8 - Already run' }).click();
  await app.locator('#eln-push').click();
  await app.locator('#eln-status', { hasText: 'A run already attached graph.json and instructions.yaml' }).waitFor();

  // A new browser has none of these files, and gets both.
  await page.evaluate(() => ['files', 'last'].forEach((name) => localStorage.removeItem(`medusa-demo-${name}`)));
  app = await open('program');
  await app.waitForFunction(() => window.onExport);
  await app.locator('#eln-btn').click();
  await app.locator('#eln-list button', { hasText: '7 - Draft' }).click();
  await app.locator('#eln-pull').click();
  await app.waitForFunction(() => state.graphNodes.length === 21 && cmEditor.getValue().includes('Dye dilution series'), null, { timeout: 20000 });
  await app.locator('#eln-modal').waitFor({ state: 'hidden' });

  // The graph editor needs only a graph.
  experiments[7].files = {};
  app = await open('graph');
  await app.waitForFunction(() => graphData.nodes.length === 27);
  await app.locator('#eln-btn').click();
  await app.locator('#eln-list button', { hasText: '7 - Draft' }).click();
  await app.locator('#eln-push').click();
  await app.locator('#eln-status', { hasText: 'Uploaded' }).waitFor();
  assert.equal(Object.keys(experiments[7].files).length, 1);
  await app.evaluate(() => (graphData.nodes = graphData.links = []));
  await app.locator('#eln-pull').click();
  await app.waitForFunction(() => graphData.nodes.length === 27, null, { timeout: 20000 });
});

test('an ELN that cannot be reached is explained', async () => {
  eln = [];
  await page.route(`${ELN}**`, (route) => route.abort());
  const app = await open('run');
  await app.locator('#import-btn').click();
  await giveKey('1-good');
  await app.locator('#import-list', { hasText: 'as a .eln file' }).waitFor();
});

// Laid out like elabFTW's MakeEln.php: files are stored under IDs and named in the metadata.
function elnFile(experiments) {
  const zip = {}, graph = [];
  for (const [id, { title, files }] of Object.entries(experiments)) {
    const parts = Object.entries(files).reverse().map(([name, text], i) => {
      zip[`export/exp-${id}/file-${i}`] = strToU8(text);
      graph.push({ '@id': `./exp-${id}/file-${i}`, '@type': 'File', name, creativeWorkStatus: 'Normal' });
      return { '@id': `./exp-${id}/file-${i}` };
    });
    const url = `https://eln.ddomlab.org/experiments.php?mode=view&id=${id}`;
    graph.push({ '@id': `./exp-${id}/`, '@type': 'Dataset', name: title, url, genre: 'experiment', hasPart: parts });
  }
  graph.push({ '@id': './', '@type': 'Dataset', hasPart: Object.keys(experiments).map((id) => ({ '@id': `./exp-${id}/` })) });
  zip['export/ro-crate-metadata.json'] = strToU8(JSON.stringify({ '@graph': graph }));
  return Buffer.from(zipSync(zip));
}

test('the top bar imports an ELN export file on every page', async () => {
  const status = page.locator('#import-status');
  const choose = (name, buffer) => page.locator('#import-files').setInputFiles({ name, mimeType: 'application/zip', buffer });
  await open('graph');
  await choose('bad.eln', Buffer.from('hello'));
  await page.locator('#import-status', { hasText: 'not a valid .eln export' }).waitFor({ timeout: 20000 });
  await choose('empty.eln', elnFile({ 9: { title: 'Sensor log', files: { 'pth.json': '[]' } } }));
  await page.locator('#import-status', { hasText: 'Sensor log: This experiment has no program' }).waitFor({ timeout: 20000 });

  // The linked experiment has no program, which is not worth a warning.
  const linked = { title: 'Stock solution', files: { 'notes.txt': 'x' } };
  await choose('run.eln', elnFile({ 7: { title: 'Dye run', files: RUN_FILES }, 9: linked }));
  await page.locator('#import-status', { hasText: 'from “Dye run”' }).waitFor({ timeout: 20000 });
  assert.doesNotMatch(await status.innerText(), /Could not/);

  const editor = await open('program');
  await editor.waitForFunction(() => cmEditor.getValue().includes('graph_layout: eln7_demo_layout.json') && state.graphNodes.length === 21);
  await choose('run.eln', elnFile({ 7: { title: 'Dye run', files: RUN_FILES } }));
  await page.locator('#import-status', { hasText: 'from “Dye run”' }).waitFor({ timeout: 20000 });
  const app = await open('run');
  await app.locator('#compile-btn:enabled').click();
  await app.locator('#steps-header', { hasText: '(15/15)' }).waitFor({ timeout: 20000 });
});
