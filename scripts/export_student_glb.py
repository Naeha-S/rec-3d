#!/usr/bin/env python3
"""Export one prepared Quaternius student rig with only run/jump/roll/stumble.

Run in Blender's Python environment:
  blender --background student-m.blend --python scripts/export_student_glb.py -- \
    --armature Armature --output public/characters/student-m.glb \
    --map run=Run --map jump=Jump --map roll=Slide --map stumble=Stumble

The source .blend must already contain one target armature and the four clips
retargeted to its bone names. This script strips other actions and exports GLB.
"""

import argparse
import re
import sys
from pathlib import Path

import bpy

ACTION_HINTS = {
    "run": ("run", "running", "jog"),
    "jump": ("jump", "jumping"),
    "roll": ("roll", "rolling", "slide", "sliding"),
    "stumble": ("stumble", "trip", "fall", "hit"),
}


def normalized(value):
    return re.sub(r"[^a-z0-9]+", "", value.lower())


def parse_mapping(values):
    result = {}
    for value in values:
        if "=" not in value:
            raise ValueError(f"Expected CANONICAL=SOURCE for --map, got {value!r}")
        canonical, source = value.split("=", 1)
        canonical = canonical.strip().lower()
        if canonical not in ACTION_HINTS:
            raise ValueError(f"Unsupported clip name {canonical!r}; expected {', '.join(ACTION_HINTS)}")
        result[canonical] = source.strip()
    return result


def choose_action(canonical, actions, explicit_name=None):
    if explicit_name:
        exact = next((action for action in actions if action.name == explicit_name), None)
        if exact is None:
            raise RuntimeError(f"No action named {explicit_name!r} for clip {canonical!r}")
        return exact

    hints = ACTION_HINTS[canonical]
    candidates = []
    for action in actions:
        name = normalized(action.name)
        scores = [0 if name == hint else 1 if name.startswith(hint) else 2 for hint in hints if hint in name]
        if scores:
            candidates.append((min(scores), len(name), action.name, action))
    if not candidates:
        raise RuntimeError(
            f"Could not find source action for {canonical!r}; pass --map {canonical}=EXACT_ACTION_NAME"
        )
    candidates.sort(key=lambda item: item[:3])
    return candidates[0][3]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--armature", required=True, help="Exact object name of the student armature")
    parser.add_argument("--output", required=True, help="Output .glb path")
    parser.add_argument(
        "--map", action="append", default=[], metavar="CLIP=ACTION",
        help="Explicit source action name; repeat for run/jump/roll/stumble",
    )
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    explicit = parse_mapping(args.map)

    armature = bpy.data.objects.get(args.armature)
    if armature is None or armature.type != "ARMATURE":
        raise RuntimeError(f"Armature object {args.armature!r} was not found")

    all_actions = list(bpy.data.actions)
    selected = {
        canonical: choose_action(canonical, all_actions, explicit.get(canonical))
        for canonical in ACTION_HINTS
    }
    if len({action.as_pointer() for action in selected.values()}) != 4:
        raise RuntimeError("Each exported clip must resolve to a different source action")

    # Strip the export scene down to four actions, then apply canonical names.
    # The source .blend is never saved/overwritten by this script.
    kept = dict(selected)
    kept_ids = {action.as_pointer() for action in kept.values()}
    for obj in bpy.context.scene.objects:
        if obj.animation_data:
            obj.animation_data.action = None
            for track in list(obj.animation_data.nla_tracks):
                obj.animation_data.nla_tracks.remove(track)
    for action in list(bpy.data.actions):
        if action.as_pointer() not in kept_ids:
            bpy.data.actions.remove(action, do_unlink=True)
    for canonical, action in kept.items():
        action.name = f"__rec_export_{canonical}"
    for canonical, action in kept.items():
        action.name = canonical

    animation_data = armature.animation_data_create()
    animation_data.action = kept["run"]

    meshes = []
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        if any(mod.type == "ARMATURE" and mod.object == armature for mod in obj.modifiers):
            meshes.append(obj)
    if not meshes:
        raise RuntimeError("No skinned mesh with an Armature modifier targeting this rig was found")

    # Warn early if any individual source mesh exceeds the runtime target.
    over_limit = []
    total_mesh_tris = 0
    for obj in meshes:
        obj.data.calc_loop_triangles()
        count = len(obj.data.loop_triangles)
        total_mesh_tris += count
        print(f"[student-glb] {obj.name}: {count:,} triangles")
        if count > 1500:
            over_limit.append((obj.name, count))
    if over_limit:
        detail = ", ".join(f"{name}={count:,}" for name, count in over_limit)
        raise RuntimeError(f"Individual meshes exceed 1,500 triangles; decimate first: {detail}")
    print(f"[student-glb] character total: {total_mesh_tris:,} triangles (target <= 1,500)")
    if total_mesh_tris > 1500:
        raise RuntimeError("Combined skinned body meshes exceed the 1,500-triangle per-character reserve")

    bpy.ops.object.select_all(action="DESELECT")
    armature.select_set(True)
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = armature

    output = Path(args.output).expanduser().resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(output),
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_nla_strips=False,
        export_skins=True,
        export_force_sampling=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[student-glb] exported {output}")
    print("[student-glb] clips: " + ", ".join(kept))
    print("[student-glb] confirm materials are named shirt, trousers, shoe, skin, hair in Blender")


if __name__ == "__main__":
    main()
