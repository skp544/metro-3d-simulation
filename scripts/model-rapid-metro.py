"""Procedural Blender generator for Rapid Metro Gurugram 3-car rolling stock.

Models the Siemens / CRRC Zhuzhou standard-gauge light-metro trains (750 V DC third-rail,
4 doors per side, silver shell with cerulean/cobalt blue waist sash & slate trim,
no 25 kV roof pantograph) and exports compact runtime GLBs for Three.js instancing.

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/model-rapid-metro.py
"""

from __future__ import annotations

import importlib.util
import json
import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "trains"
QA_DIR = OUT_DIR / "qa"
RENDER_DIR = OUT_DIR / "renders"


def _load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


nb = _load_module("nb_shared", ROOT / "scripts" / "model-namo-bharat.py")
aam = _load_module("aam_shared", ROOT / "scripts" / "model-aqua-and-meerut.py")


def make_rapid_materials() -> dict[str, bpy.types.Material]:
    mats = nb.build_materials()
    mats["shell"] = nb.make_material("shell", (0.86, 0.88, 0.90), metallic=0.58, roughness=0.30)
    mats["accent"] = nb.make_material("accent", (0.10, 0.42, 0.80), metallic=0.18, roughness=0.28)
    mats["slate"] = nb.make_material("slate", (0.38, 0.45, 0.54), metallic=0.25, roughness=0.36)
    mats["roofGrey"] = nb.make_material("roofGrey", (0.56, 0.59, 0.63), metallic=0.45, roughness=0.42)
    return mats


def build_rapid_cab(prefix: str, col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """19.60 m Rapid Metro Gurugram driving cab (-Y nose, silver + cobalt blue + slate livery)."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)

    nose_front = [
        (0.0, -9.70, 0.78),
        (1.12, -9.62, 0.82),
        (1.26, -9.75, 1.02),
        (1.32, -9.80, 1.34),
        (1.34, -9.68, 1.78),
        (1.28, -9.12, 3.06),
        (1.14, -8.74, 3.50),
        (0.90, -8.52, 3.74),
        (0.46, -8.42, 3.86),
        (0.0, -8.38, 3.88),
    ]
    nose_shoulder = [
        (0.0, -8.50, 0.80),
        (1.42, -8.50, 0.80),
        (1.54, -8.50, 0.98),
        (1.58, -8.50, 1.18),
        (1.60, -8.50, 1.88),
        (1.56, -8.25, 3.16),
        (1.44, -8.10, 3.58),
        (1.16, -8.02, 3.77),
        (0.60, -7.98, 3.88),
        (0.0, -7.96, 3.90),
    ]
    shell = nb.make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [nose_front, nose_shoulder, aam.body_cross_section(-7.60), aam.body_cross_section(9.62)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    def y_nose(z: float) -> float:
        if z <= 1.78:
            return -9.80 + 0.12 * max(0.0, (z - 1.34) / 0.44)
        if z <= 3.06:
            return -9.68 + (0.56 / 1.28) * (z - 1.78)
        return -9.12 + (0.38 / 0.44) * (z - 3.06)

    mask_p = [(y_nose(1.74) - 0.08, 1.74), (y_nose(1.74) + 0.14, 1.74), (y_nose(3.42) + 0.14, 3.42), (y_nose(3.42) - 0.08, 3.42)]
    nb.make_custom_prism(f"SM_{prefix}_FrontMask", mask_p, -1.04, 1.04, col, mats["dark"], parent=root)
    win_p = [(y_nose(1.86) - 0.095, 1.86), (y_nose(1.86) - 0.055, 1.86), (y_nose(3.04) - 0.055, 3.04), (y_nose(3.04) - 0.095, 3.04)]
    nb.make_custom_prism(f"SM_{prefix}_Windshield", win_p, -0.96, 0.96, col, mats["glass"], parent=root)
    led_p = [(y_nose(3.12) - 0.095, 3.12), (y_nose(3.12) - 0.055, 3.12), (y_nose(3.34) - 0.055, 3.34), (y_nose(3.34) - 0.095, 3.34)]
    nb.make_custom_prism(f"SM_{prefix}_DestLED", led_p, -0.68, 0.68, col, mats["warn"], parent=root)

    nb.make_box(f"SM_{prefix}_FrontSkirt", (0.0, -9.62, 0.92), (1.88, 0.38, 0.30), col, mats["slate"], parent=root, bevel=0.03)
    nb.make_box(f"SM_{prefix}_NoseBandBlue", (0.0, -9.78, 1.48), (2.22, 0.22, 0.34), col, mats["accent"], parent=root, bevel=0.025)
    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        yaw_hl = sgn * math.radians(-14.0)
        nb.make_box(f"SM_{prefix}_HLHousing{side_tag}", (sgn * 0.92, -9.82, 1.42), (0.34, 0.22, 0.20), col, mats["dark"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_Headlight{side_tag}", (sgn * 0.90, -9.92, 1.42), (0.22, 0.08, 0.11), col, mats["headlight"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_TailLight{side_tag}", (sgn * 1.08, -9.85, 1.42), (0.10, 0.08, 0.10), col, mats["lensRed"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_CabSideWin{side_tag}", (sgn * 1.45, -7.90, 2.52), (0.035, 0.72, 0.84), col, mats["glass"], parent=root, rot=(0.0, 0.0, sgn * math.radians(-6.0)))

    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        nb.make_box(f"SM_{prefix}_BlueBand{side_tag}", (sgn * 1.595, 0.95, 1.52), (0.032, 17.30, 0.54), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_CantrailBlue{side_tag}", (sgn * 1.52, 0.95, 3.30), (0.032, 17.30, 0.16), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_SlateSkirt{side_tag}", (sgn * 1.55, 0.95, 0.96), (0.045, 17.30, 0.24), col, mats["slate"], parent=root)

    bands = [("accent", 1.52, 0.54), ("slate", 1.18, 0.06)]
    for i, dy in enumerate([-5.50, -1.50, 2.50, 6.50], start=1):
        aam.add_standard_door_pair(prefix, i, dy, col, mats, root, bands)
    for i, (wy, ww) in enumerate([(-3.50, 2.00), (0.50, 2.00), (4.50, 2.00), (8.25, 1.30)], start=1):
        nb.add_side_window_band(prefix, i, wy, ww, col, mats, root)

    nb.add_aerodynamic_roof_fairings(prefix, -7.00, 9.20, col, mats, root)
    nb.add_gangway_bellows(prefix, "Rear", 9.62, col, mats, root)
    nb.add_bogie(prefix + "_F", -6.10, col, mats, root)
    nb.add_bogie(prefix + "_R", 6.10, col, mats, root)
    nb.add_underframe_skirt(prefix, -3.90, 3.90, col, mats, root)
    return root


def build_rapid_middle(prefix: str, col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """19.60 m Rapid Metro intermediate coach (750 V DC third-rail, streamlined HVAC roof, no pantograph)."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)

    half_b = 9.62
    shell = nb.make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [aam.body_cross_section(-half_b), aam.body_cross_section(half_b)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        nb.make_box(f"SM_{prefix}_BlueBand{side_tag}", (sgn * 1.595, 0.0, 1.52), (0.032, 2 * half_b, 0.54), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_CantrailBlue{side_tag}", (sgn * 1.52, 0.0, 3.30), (0.032, 2 * half_b, 0.16), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_SlateSkirt{side_tag}", (sgn * 1.55, 0.0, 0.96), (0.045, 2 * half_b, 0.24), col, mats["slate"], parent=root)

    bands = [("accent", 1.52, 0.54), ("slate", 1.18, 0.06)]
    for i, dy in enumerate([-6.30, -2.10, 2.10, 6.30], start=1):
        aam.add_standard_door_pair(prefix, i, dy, col, mats, root, bands)
    for i, (wy, ww) in enumerate([(-8.40, 1.40), (-4.20, 2.20), (0.0, 2.20), (4.20, 2.20), (8.40, 1.40)], start=1):
        nb.add_side_window_band(prefix, i, wy, ww, col, mats, root)

    nb.add_aerodynamic_roof_fairings(prefix, -8.80, 8.80, col, mats, root)
    nb.add_gangway_bellows(prefix, "Front", -half_b, col, mats, root)
    nb.add_gangway_bellows(prefix, "Rear", half_b, col, mats, root)
    nb.add_bogie(prefix + "_F", -6.10, col, mats, root)
    nb.add_bogie(prefix + "_R", 6.10, col, mats, root)
    nb.add_underframe_skirt(prefix, -3.90, 3.90, col, mats, root)
    return root


def main() -> None:
    scene = nb.reset_to_clean_scene()
    scene.name = "rapid_metro_Studio"
    mats = make_rapid_materials()
    out_dir = ROOT / "public" / "models" / "rapid_metro"
    out_dir.mkdir(parents=True, exist_ok=True)
    QA_DIR.mkdir(parents=True, exist_ok=True)
    RENDER_DIR.mkdir(parents=True, exist_ok=True)

    col_set = nb.make_collection("COL_rapid_Trainset")
    col_cab = nb.make_collection("COL_rapid_CabFront", col_set)
    col_mid = nb.make_collection("COL_rapid_Middle", col_set)
    col_rear = nb.make_collection("COL_rapid_CabRear", col_set)
    col_stage = nb.make_collection("COL_rapid_Stage")
    col_lights = nb.make_collection("COL_rapid_Lights")
    col_cams = nb.make_collection("COL_rapid_Cameras")

    cab_root = build_rapid_cab("rapid_CabF", col_cab, mats)
    mid_root = build_rapid_middle("rapid_Mid1", col_mid, mats)
    rear_root = build_rapid_cab("rapid_CabR", col_rear, mats)

    bpy.context.view_layer.update()
    qa = nb.run_geometry_qa([col_cab, col_mid, col_rear])
    assert qa["per_collection_triangles"]["COL_rapid_CabFront"] < 10_000
    assert qa["per_collection_triangles"]["COL_rapid_Middle"] < 10_000

    cab_gl = nb.export_collection_glb(col_cab, out_dir / "rapid-cab.glb", with_animations=False)
    mid_gl = nb.export_collection_glb(col_mid, out_dir / "rapid-middle.glb", with_animations=False)

    pitch = 20.00
    cab_root.location = (0.0, -pitch, 0.0)
    mid_root.location = (0.0, 0.0, 0.0)
    rear_root.location = (0.0, pitch, 0.0)
    rear_root.rotation_euler = (0.0, 0.0, math.pi)
    bpy.context.view_layer.update()

    (QA_DIR / "rapid-metro-qa.json").write_text(json.dumps({"qa": qa, "exports": [cab_gl, mid_gl]}, indent=2) + "\n", encoding="utf8")

    nb.build_track_and_platform_stage(col_stage, mats)
    cams = nb.setup_lighting_and_cameras(col_lights, col_cams, scene)
    bpy.data.libraries.write(str(OUT_DIR / "rapid-metro.blend"), {scene}, fake_user=True, compress=True)

    for cam_key, suffix in [("hero", "hero-3quarter.png"), ("front", "front-nose.png")]:
        scene.camera = cams[cam_key]
        scene.frame_set(1)
        scene.render.filepath = str(RENDER_DIR / f"rapid-metro-{suffix}")
        bpy.ops.render.render(write_still=True, scene=scene.name)

    print("BUILT_RAPID_METRO", json.dumps({"cab_tris": cab_gl["triangles"], "mid_tris": mid_gl["triangles"]}))


if __name__ == "__main__":
    main()
