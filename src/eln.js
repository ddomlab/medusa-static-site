// Import from the ELN (elabFTW). The browser asks the ELN directly, with the user's own
// API key, or reads a .eln file exported from it. src/eln.py picks the files.
(() => {
  const TIMEOUT_MS = 30000;
  const key = () => window.parent.elnKey; // kept by the top bar (src/shell.html)

  // The ELN buttons ask for a key first if there is none.
  document.addEventListener(
    'click',
    (e) => {
      const button = e.target.closest?.('#import-btn, #eln-btn');
      if (!button || key().get()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      key().ask().then((given) => given && button.click());
    },
    true,
  );

  class ElnError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }

  async function elnRequest(path, { params = {}, ...options } = {}) {
    const authorization = key().get();
    if (!authorization) throw new ElnError('Enter your ELN API key first, with ELN key in the top bar.', 401);
    const url = new URL(`${window.ELN_SERVER}/api/v2/experiments/${path}`);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    let response;
    try {
      response = await window.fetch(url, {
        ...options,
        headers: { Authorization: authorization },
        credentials: 'omit',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      if (e.name === 'TimeoutError') throw new ElnError('The ELN took too long to answer.', 504);
      // The browser does not say which of these it was.
      throw new ElnError(
        'Could not reach the ELN. It may be offline, need the lab network, or not allow requests from this site. ' +
          'To open an experiment anyway, export it from the ELN as a .eln file and use Import files in the top bar.',
        502,
      );
    }
    if (response.status === 401) throw new ElnError('The ELN did not accept this API key. Change it with ELN key in the top bar.', 401);
    if (response.status === 403) {
      throw new ElnError('The ELN refused. You may not have access to this experiment, or the API key may be read only.', 403);
    }
    if (!response.ok) throw new ElnError(`ELN server returned ${response.status}`, response.status);
    return response;
  }

  const stored = () => window.browserFiles();
  function keep(files) {
    for (const [path, text] of Object.entries(files)) {
      if (!window.importCopy(path, text)) throw new ElnError('This browser could not store the files.', 507);
    }
  }

  window.elnSearch = async (query) => (await elnRequest('', { params: query ? { q: query } : {} })).json();

  const attachments = async (id) => (await elnRequest(`${id}/uploads`)).json();

  // want: 'graph' for the graph alone.
  window.elnImport = async (id, want) => {
    const uploads = (await attachments(id)).map((u) => ({ id: u.id, real_name: u.real_name }));
    const contents = new Map();
    for (;;) {
      const request = { id, want, uploads, downloaded: [...contents.keys()], stored: stored() };
      const answer = await window.callPython('eln', 'import_uploads', request, ...contents.values());
      if (answer.error) throw new ElnError(answer.error, 422);
      if (answer.result) {
        keep(answer.files);
        return answer.result;
      }
      const file = await elnRequest(`${id}/uploads/${answer.needs}`, { params: { format: 'binary' } });
      contents.set(answer.needs, new Uint8Array(await file.arrayBuffer()));
    }
  };

  // Like upload_files in medusa-server's eln_blueprint.py.
  window.elnUpload = async (id, files) => {
    const RUN_INPUTS = ['graph.json', 'instructions.yaml'];
    const existing = (await attachments(id)).map((u) => String(u.real_name).toLowerCase());
    const uploaded = [];
    for (const { name, content } of files) {
      const body = new FormData();
      body.append('file', new Blob([content], { type: name.endsWith('.json') ? 'application/json' : 'text/plain' }), name);
      try {
        await elnRequest(`${id}/uploads`, { method: 'POST', body });
      } catch (e) {
        e.message = `Could not upload ${name}: ${e.message}` + (uploaded.length ? ` ${uploaded.join(', ')} was uploaded.` : '');
        throw e;
      }
      uploaded.push(name);
    }
    return { uploaded, run_files: RUN_INPUTS.filter((name) => existing.includes(name)) };
  };

  // For the top bar. Resolves to { imported, problems }.
  window.importElnFile = async (buffer) => {
    const answer = await window.callPython('eln', 'import_archive', { stored: stored() }, new Uint8Array(buffer));
    keep(answer.files);
    return answer;
  };
})();
