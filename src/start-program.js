// Open the sample, or the visitor's last saved version of it, on load.
window.addEventListener('load', async () => {
  await openFile('programs/dye_dilution.yaml');
  switchTab('treatments');
});
