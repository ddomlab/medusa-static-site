// Open the sample layout grouped and with the legend folded away, so its labels
// are readable at first sight. The page's own Compact button expands the groups.
window.addEventListener('load', async () => {
  // The page creates its canvas after loading its settings.
  while (!network) await new Promise((resolve) => setTimeout(resolve, 50));
  toggleLegend();
  await openFile('graphs/demo_layout.json');
  switchCompact();
  setTimeout(() => network?.fit(), 600);
});
