// Preselect the sample program so Compile and Simulate are ready to press.
window.addEventListener('load', () => {
  const select = document.getElementById('program-select');
  const timer = setInterval(() => {
    if (select.options.length < 2) return;
    clearInterval(timer);
    select.value = 'dye_dilution.yaml';
    select.dispatchEvent(new Event('change'));
  }, 100);
  setTimeout(() => clearInterval(timer), 5000);
});
