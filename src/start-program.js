// Reopen the last program kept in this browser, if there is one.
window.addEventListener('load', async () => {
  const last = window.lastFile('programs');
  if (last) await openFile(`programs/${last}`);

  // No layouts come with the site, so say where to add one.
  await loadGraphFiles();
  if (!state.graphFiles.length) {
    document.getElementById('meta-graph-layout-hint').insertAdjacentHTML(
      'afterend',
      '<div class="form-hint" id="no-layouts">No layouts in this browser yet. <a href="../graph/" target="_top">Load the machine\'s layout file in the graph editor</a> first.</div>',
    );
  }

  const dump = () => jsyaml.dump(buildYamlObject(), { lineWidth: -1, noRefs: true, sortKeys: false });
  const hasError = () => document.getElementById('editor-status').classList.contains('editor-status-error');
  // Same name as the download (checked by "expects" in build.mjs).
  const fileName = () => (state.metadata.name || 'experiment').replace(/[^a-z0-9_\-\.]/gi, '_') + '.yaml';
  let saved = dump(); // the last version kept in the browser or downloaded

  const keep = async (name) => {
    const text = dump();
    const kept = await window.keepInBrowser(`programs/${name.replace(/\.yml$/, '.yaml')}`, buildYamlObject());
    if (kept) saved = text;
    return kept;
  };

  // The page applies typed YAML after a pause. Apply it now, so none is left out.
  function applyTyping() {
    if (cmEditor.getValue() !== dump()) onEditorChange(cmEditor.getValue());
    if (hasError()) showToast('Fix the YAML error before saving.', 'error');
    return !hasError();
  }

  const load = window.loadFromYamlObject;
  window.loadFromYamlObject = (parsed, filename, fromEditor) => {
    load(parsed, filename, fromEditor);
    if (fromEditor || !filename) return;
    saved = dump();
    keep(filename);
  };

  const download = window.saveYaml;
  window.saveYaml = async () => {
    if (!applyTyping()) return;
    download();
    saved = dump();
    await keep(fileName());
  };

  window.onExport = async () => {
    await window.saveYaml(); // shows its own messages
  };

  // Ctrl+S saved to the lab computer; here it keeps a copy in the browser.
  window.openFileBrowser = window.saveToCurrentFile = async () => {
    if (applyTyping()) window.showKept(await keep(fileName()), 'Save YAML');
  };

  // After an import from the top bar: open a new program, or offer new layouts in the open one.
  window.onImport = async (folders) => {
    if (folders.has('programs')) return location.reload();
    document.getElementById('no-layouts')?.remove();
    await loadGraphFiles();
    if (_graphLayoutFilename()) await loadGraphNodes(_graphLayoutFilename());
  };

  const startNew = window.newExperiment;
  window.newExperiment = () => {
    startNew();
    if (!state.metadata.name && !state.stages.length && !state.treatments.length) saved = dump();
  };

  window.addEventListener('beforeunload', (e) => {
    if (dump() !== saved || hasError()) e.preventDefault();
  });
});
