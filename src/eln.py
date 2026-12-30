"""Bridge between the page and medusa-server's own ELN import (eln_import.py).

Works on copies of the browser's files in a temporary folder and returns the
new ones, so the rules for choosing and naming files are the lab server's.
"""

import io
import json
import re
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import unquote

import eln_import


class NeedsUpload(Exception):
    """The import has to read an attachment that has not been downloaded yet."""


def _import(exp_id, uploads, download, stored, want=None):
    """Returns (result, new files). `stored` maps paths like graphs/x.json to text."""
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        for directory in ("programs", "graphs"):
            (root / directory).mkdir()
        for path, text in stored.items():
            (root / path).write_bytes(text.encode("utf-8"))
        if want == "graph":
            result = eln_import.import_graph(exp_id, uploads, download, root / "graphs")
            saved = [f"graphs/{result['graph_file']}"]
        else:
            result = eln_import.import_experiment(exp_id, uploads, download, root / "programs", root / "graphs")
            saved = [f"graphs/{result['graph_file']}", f"programs/{result['yaml_file']}"]
        return result, {path: (root / path).read_bytes().decode("utf-8-sig") for path in saved}


def import_uploads(request, *contents):
    """One attempt at importing an experiment from the ELN's list of its attachments.

    `contents` are the attachments downloaded so far, with their IDs in
    `downloaded`. Answers {"needs": id} until the import has all it wants to read.
    """
    args = json.loads(request)
    have = {i: c.to_bytes() for i, c in zip(args["downloaded"], contents)}

    def download(upload):
        if upload["id"] not in have:
            raise NeedsUpload(upload["id"])
        return have[upload["id"]]

    try:
        result, files = _import(args["id"], args["uploads"], download, args["stored"], args.get("want"))
    except NeedsUpload as exc:
        return json.dumps({"needs": exc.args[0]})
    except (eln_import.ImportFailed, UnicodeDecodeError) as exc:
        return json.dumps({"error": str(exc)})
    return json.dumps({"result": result, "files": files})


def _ids(value):
    """The @id values in a JSON-LD reference, which may be one reference or a list."""
    refs = value if isinstance(value, list) else [value]
    return [r["@id"] for r in refs if isinstance(r, dict) and isinstance(r.get("@id"), str)]


def _path(at_id):
    return "/".join(part for part in at_id.split("/") if part not in ("", "."))


def read_archive(data):
    """Experiments in a .eln export: (id or "", title, uploads, download) for each with files.

    A .eln file is a zip with one folder holding ro-crate-metadata.json, which
    gives the original name of each attachment. elabFTW lists them newest first.
    """
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
        names = {_path(n): n for n in archive.namelist()}
        metadata = min((n for n in names if n.split("/")[-1] == "ro-crate-metadata.json"), key=len)
        nodes = json.loads(archive.read(names[metadata]))["@graph"]
        nodes = {_path(n["@id"]): n for n in nodes}
    except (zipfile.BadZipFile, ValueError, KeyError, TypeError) as exc:
        raise eln_import.ImportFailed("not a valid .eln export") from exc
    root = metadata.removesuffix("ro-crate-metadata.json")

    def member(path):
        return names.get(root + path) or names.get(root + unquote(path))

    def download(upload):
        return archive.read(upload["member"])

    experiments = []
    for path, node in nodes.items():
        if not path or node.get("@type") != "Dataset":
            continue
        files = []
        for file_path in map(_path, _ids(node.get("hasPart"))):
            file = nodes.get(file_path, {})
            if file.get("@type") == "File" and file.get("creativeWorkStatus") != "Archived" and member(file_path):
                files.append({"real_name": str(file.get("name")), "member": member(file_path)})
        uploads = [{**f, "id": len(files) - i} for i, f in enumerate(files)]
        if uploads:
            exp_id = re.search(r"experiments(?:\.php)?\?(?:.*&)?id=(\d+)", str(node.get("url")))
            experiments.append((exp_id[1] if exp_id else "", str(node.get("name")), uploads, download))
    return experiments


def import_archive(request, data):
    """Import every experiment in a .eln export that has a program and a graph."""
    stored = json.loads(request)["stored"]
    imported, problems, files = [], [], {}
    try:
        for exp_id, title, uploads, download in read_archive(data.to_bytes()):
            try:
                result, new = _import(exp_id, uploads, download, stored)
            except (eln_import.ImportFailed, UnicodeDecodeError) as exc:
                problems.append(f"{title}: {exc}")
                continue
            files |= new
            stored |= new
            imported.append({"title": title, **result})
        if not imported and not problems:
            problems.append("no experiment in it has files attached")
    except eln_import.ImportFailed as exc:
        problems.append(str(exc))
    # An export can include linked experiments, which need not hold programs.
    return json.dumps({"imported": imported, "files": files, "problems": [] if imported else problems})
