"""Derive the neutral sample layout from a real MEDUSA layout. Usage: make-samples.py <layout.json>"""
import json
import sys
from pathlib import Path

RENAME = {"Stock B": "Dye Stock"}


def rename(name):
    if name in RENAME:
        return RENAME[name]
    return name.replace("Valve_Blue_Vial#", "BlueVial").replace("Valve_Vial#", "Vial")


graph = json.loads(Path(sys.argv[1]).read_text())
for node in graph["nodes"]:
    node["name"] = rename(node["name"])
    settings = node["settings"]
    if "content" in settings:
        settings["content"] = rename(settings["content"]) or "water"
for link in graph["links"]:
    link["source"], link["target"] = rename(link["source"]), rename(link["target"])
Path(__file__).with_name("demo_layout.json").write_text(json.dumps(graph, indent=2) + "\n")
