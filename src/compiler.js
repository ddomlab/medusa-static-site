// Loads Python (Pyodide) and MEDUSA's compiler the first time a program is compiled.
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
  return py.pyimport('demo_compile').compile_json;
}

window.compileProgram = async (request) => {
  ready ??= load();
  try {
    const compile = await ready;
    return JSON.parse(compile(JSON.stringify(request)));
  } catch (e) {
    ready = undefined; // let the next attempt retry a failed download
    throw e;
  }
};
