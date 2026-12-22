"""Bridge between the page and MEDUSA's own validator and compiler.

Mirrors ExperimentRunner's setup and dry-run logging without its hardware,
notebook and filesystem dependencies.
"""

import json
import logging
import random

import yaml
from medusa_runner.compiler import ExperimentCompiler, action_description
from medusa_runner.models import TRANSFER_DEFAULTS, ExperimentStage, Treatment
from medusa_runner.utils import parse_step_ranges
from medusa_runner.validation import validate_yaml


def compile_program(text, seed=None, step_ranges=None):
    try:
        cfg = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        return {"errors": [f"Invalid YAML: {exc}"]}
    if not isinstance(cfg, dict):
        return {"errors": ["The program must be a YAML mapping."]}
    errors = validate_yaml(cfg)
    if errors:
        return {"errors": errors}

    metadata = cfg.get("metadata") or {}
    defaults = {**TRANSFER_DEFAULTS, **{k: metadata[k] for k in TRANSFER_DEFAULTS if k in metadata}}
    stages = sorted((ExperimentStage(s) for s in cfg["experiment"]), key=lambda s: s.offset_seconds)
    compiled = ExperimentCompiler(
        stages=stages,
        treatments=[Treatment(t, defaults) for t in cfg.get("treatments") or []],
        global_defaults=defaults,
        transfer_order=metadata.get("transfer_order", "replicate"),
        rng=random.Random(seed),
        logger=logging.getLogger("medusa_demo"),
    ).compile()

    total = sum(len(s["actions"]) for s in compiled)
    selected = parse_step_ranges(step_ranges, total=total) if step_ranges else None
    steps = []
    for stage in compiled:
        for action in stage["actions"]:
            number = len(steps) + 1
            steps.append(
                {
                    **action,
                    "stage": stage["stage"],
                    "at": stage["at"],
                    "description": action_description(action),
                    "skip": selected is not None and number not in selected,
                }
            )
    return {
        "errors": [],
        "name": metadata.get("name"),
        "graph_layout": metadata.get("graph_layout"),
        "steps": steps,
        "stages": compiled,
    }


def compile_json(request):
    args = json.loads(request)
    try:
        result = compile_program(args["text"], args.get("seed"), args.get("steps"))
    except Exception as exc:  # malformed programs can fail past validation, as in the runner
        result = {"errors": [f"{type(exc).__name__}: {exc}"]}
    return json.dumps(result, default=str)
