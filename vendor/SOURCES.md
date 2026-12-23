# Files kept in this repository

The page templates are downloaded at build time (see `sources.json`). These are
unmodified copies of files the build cannot download:

| Folder | From | Commit | Why it is here |
| --- | --- | --- | --- |
| `medusa-apps/` | `schema.default.*` in a local copy of ddomlab/medusa-apps | `b56dd14` | Ignored by that repository's `.gitignore`. A tracked copy there takes over automatically. |
| `medusa-runner/` | ddomlab/MEDUSA, `big-refactor` | `567a51c` | Not in a public repository |
| `pyyaml/` | PyPI `PyYAML` 6.0.3 | | Needed by the compiler in the browser |
