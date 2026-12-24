// The top bar's export button downloads the selected program and the layout it names.
window.onExport = () => {
  const download = (name, text, type) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
  };
  const name = document.getElementById('program-select').value;
  const program = name && window.browserCopy(`programs/${name}`);
  if (!program) return 'Select a program to export first.';
  download(name, program, 'text/yaml');

  let layoutName;
  try {
    // The top bar's page has the YAML library; the dashboard does not. Older programs give a path.
    layoutName = window.parent.jsyaml.load(program).metadata.graph_layout.split('/').pop();
  } catch {
    /* handled below */
  }
  if (!layoutName) return `Exported ${name} only: it does not name a layout.`;
  const layout = window.browserCopy(`graphs/${layoutName}`);
  if (!layout) return `Exported ${name} only: its layout, ${layoutName}, is not in this browser.`;
  download(layoutName, layout, 'application/json');
};

// Preselect the last program kept in this browser, so Compile and Simulate are ready to press.
window.addEventListener('load', () => {
  const last = window.lastFile('programs');
  if (!last) return;
  const select = document.getElementById('program-select');
  const timer = setInterval(() => {
    if (select.options.length < 2) return;
    clearInterval(timer);
    select.value = last;
    select.dispatchEvent(new Event('change'));
  }, 100);
  setTimeout(() => clearInterval(timer), 5000);
});

// Explain what Simulate does here each time it is pressed, before anything starts.
window.addEventListener('load', () => {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div class="modal-overlay" id="sim-modal">
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="sim-modal-title" aria-describedby="sim-modal-text">
        <div class="modal-header" id="sim-modal-title">⚠ Not a Real Simulation</div>
        <div class="modal-body">
          <div id="sim-modal-text">
            <div class="modal-message">On the interface hosted on the MEDUSA device, the simulation button triggers a real simulation that checks for vessel-overflow and connection errors, so that 'impossible' steps can be caught in the log before a real run.</div>
            <div class="modal-message">This offline site only plays back the compiled steps on screen, about 2 seconds per step. It does not run the hardware or MEDUSA's simulator (medusa.sim).</div>
            <div class="modal-message">The timing is made up to reflect typical simulation behavior. Volumes, speeds and vessel capacities are not checked, so a program that finishes here may still fail on the machine.</div>
          </div>
          <div class="modal-actions">
            <button class="action-btn" id="sim-modal-cancel">Cancel</button>
            <button class="action-btn btn-start" id="sim-modal-confirm">Play Back Steps</button>
          </div>
        </div>
      </div>
    </div>`,
  );
  const simulate = document.getElementById('sim-btn');
  const modal = document.getElementById('sim-modal');
  const cancel = document.getElementById('sim-modal-cancel');
  const confirm = document.getElementById('sim-modal-confirm');
  let confirmed = false;

  const close = () => {
    modal.classList.remove('visible');
    simulate.focus();
  };
  // Capture on the document, so this runs before the page's own click handler.
  document.addEventListener(
    'click',
    (e) => {
      if (confirmed || !simulate.contains(e.target)) return;
      e.stopImmediatePropagation();
      modal.classList.add('visible');
      cancel.focus();
    },
    true,
  );
  cancel.addEventListener('click', close);
  confirm.addEventListener('click', () => {
    close();
    confirmed = true;
    simulate.click();
    confirmed = false;
  });
  document.addEventListener('keydown', (e) => {
    if (!modal.classList.contains('visible')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      e.preventDefault();
      (document.activeElement === cancel ? confirm : cancel).focus();
    }
  });
});
