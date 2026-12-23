// Opens each built demo in Chromium. First time: npx playwright install chromium
import assert from 'node:assert/strict';
import { after, before, beforeEach, afterEach, test } from 'node:test';
import { chromium } from 'playwright';
import { server } from '../scripts/serve.mjs';

let browser, base, page, problems;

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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.on('request', (r) => {
    if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(base)) problems.push(`outside request: ${r.url()}`);
  });
  context.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) problems.push(`${r.status()}: ${r.url()}`);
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

async function open(slug) {
  await page.goto(`${base}/${slug}/`);
  const frame = page.frames().find((f) => f.url().endsWith('/app.html'));
  await frame.waitForLoadState('load');
  return frame;
}

test('program editor loads the sample and its vials', async () => {
  const app = await open('program');
  await app.waitForFunction(() => state.graphNodes.length > 0 && cmEditor.getValue().includes('Dye dilution series'));
  assert.equal(await app.evaluate(() => state.graphNodes.length), 21);
  assert.ok(await app.locator('#tab-treatments').isVisible());
});

test('graph explorer draws the sample and validates it', async () => {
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

test('hover text describes the demo, not the lab version', async () => {
  const app = await open('run');
  assert.match(await app.locator('#sim-btn').getAttribute('title'), /^Demo: plays back/);
  assert.match(await app.locator('#action-btn').getAttribute('title'), /turned off in this demo/);
  assert.match(await app.locator('#compile-btn').getAttribute('title'), /numbered list/);
});

test('the notebook field finds sample entries and uploads nothing', async () => {
  const app = await open('run');
  await app.locator('#eln-input').click();
  await app.locator('.eln-dropdown-item').nth(3).waitFor();
  await page.screenshot({ path: 'tests/output/eln.png' });
  await app.locator('#eln-input').fill('pump');
  await app.locator('.eln-dropdown-item').nth(1).waitFor({ state: 'detached' });
  await app.locator('.eln-dropdown-item', { hasText: 'Pump calibration' }).click();
  assert.equal(await app.locator('#eln-input').inputValue(), '102');
  await app.locator('#compile-btn:enabled').click();
  await app.locator('#log-tail', { hasText: 'nothing is uploaded to ELN experiment 102' }).waitFor({ state: 'attached', timeout: 20000 });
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
