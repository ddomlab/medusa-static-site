(() => {
  const text = () => JSON.stringify(graphData);
  let saved = text(); // the last version kept in the browser or exported

  // Export uses the name of the open layout, because programs refer to layouts by file name.
  window.layoutName = () => (currentOpenFile ?? 'graph.json').split('/').pop();

  // The program editor and run dashboard read this copy.
  const keep = async () => {
    const now = text();
    const { relay_pairs, ...exported } = graphData; // Export leaves relay pairs out
    const kept = await window.keepInBrowser(`graphs/${window.layoutName()}`, relay_pairs.length ? graphData : exported);
    if (kept) saved = now;
    return kept;
  };

  const load = window.handleFileLoad;
  window.handleFileLoad = async (e) => {
    const file = e.target.files[0];
    const before = graphData;
    await load(e);
    if (!file || graphData === before) return; // the page has shown why it failed
    currentOpenFile = `graphs/${file.name}`;
    saved = text();
    await keep();
  };

  // Files opened from the browser's copies, as after an ELN import, are already kept.
  const open = window.openFile;
  window.openFile = async (path) => {
    await open(path);
    if (currentOpenFile === path) saved = text();
  };

  const download = window.exportGraph;
  window.exportGraph = async () => {
    await download();
    if (!graphData.nodes.length) return;
    saved = text();
    await keep();
  };

  window.onExport = async () => {
    await window.exportGraph(); // shows its own messages
  };

  // Ctrl+S saved to the lab computer; here it keeps a copy in the browser.
  window.openFileBrowser = window.saveToCurrentFile = async () => window.showKept(await keep(), 'the Export button');

  // After an import from the top bar, open the new layout.
  window.onImport = (folders) => folders.has('graphs') && location.reload();

  window.addEventListener('beforeunload', (e) => {
    if (text() !== saved) e.preventDefault();
  });

  // Reopen the last layout kept in this browser, if there is one, grouped and with the
  // legend folded away so its labels are readable. The Compact button expands the groups.
  window.addEventListener('load', async () => {
    const last = window.lastFile('graphs');
    if (!last) return;
    // The page creates its canvas after loading its settings.
    while (!network) await new Promise((resolve) => setTimeout(resolve, 50));
    toggleLegend();
    await openFile(`graphs/${last}`);
    saved = text();
    switchCompact();
    setTimeout(() => network?.fit(), 600);
  });
})();
