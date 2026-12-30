// Loads Python (Pyodide) and MEDUSA's own code the first time either is needed.
(() => {
  let ready;

  async function load() {
    const lib = new URL('../lib/', location.href);
    const { loadPyodide } = await import(new URL('pyodide/pyodide.mjs', lib));
    const [py, archive] = await Promise.all([
      loadPyodide({ indexURL: new URL('pyodide/', lib).href }),
      fetch(new URL('medusa.zip', lib)).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      }),
    ]);
    py.unpackArchive(archive, 'zip', { extractDir: '/demo' });
    py.runPython("import sys, importlib; sys.path.insert(0, '/demo'); importlib.invalidate_caches()");
    return py;
  }

  // Calls a function in one of src/*.py that takes and returns JSON text. Any files are
  // passed after the JSON, as bytes.
  window.callPython = async (module, name, request, ...files) => {
    ready ??= load();
    let py;
    try {
      py = await ready;
    } catch (e) {
      ready = undefined; // let the next attempt retry a failed download
      throw e;
    }
    return JSON.parse(py.pyimport(module)[name](JSON.stringify(request), ...files));
  };

  window.compileProgram = (request) => window.callPython('demo_compile', 'compile_json', request);
})();
