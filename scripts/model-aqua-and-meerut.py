"""Procedural Blender generator for custom Noida Aqua Line & Meerut Metro rolling stock.

Reuses shared mechanical primitives, QA checks, and glTF export helpers from `model-namo-bharat.py`
while building distinct authentic carbody profiles, nose silhouettes, and liveries:

1. Noida-Greater Noida Aqua Line (CRRC Dalian 4-car urban metro):
   - 21.20 m body (fits 21.60 m pitch w/ 0.40 m gap), gently raked ~1.35 m streamlined urban nose,
     4 double doors per side, pearl-white shell (`shell`), turquoise (`accent`) & deep-teal sashes.
2. Meerut Metro (Alstom commuter aero 3-car trainset sharing the RRTS corridor):
   - 21.60 m body (fits 22.00 m pitch w/ 0.40 m gap), ~2.35 m sloped commuter aero nose, 3 wide doors
     per side, silver shell (`shell`), lime-green (`accent`), tangerine (`orange`), and cobalt (`steel`).

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/model-aqua-and-meerut.py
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

# Load shared primitives cleanly from model-namo-bharat.py without duplicating boilerplate.
_spec = importlib.util.spec_from_file_location("nb_shared", ROOT / "scripts" / "model-namo-bharat.py")
assert _spec and _spec.loader
nb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(nb)


def make_fleet_materials(mode: str) -> dict[str, bpy.types.Material]:
    mats = nb.build_materials()
    if mode == "aqua":
        mats["shell"] = nb.make_material("shell", (0.86, 0.89, 0.91), metallic=0.35, roughness=0.32)
        mats["accent"] = nb.make_material("accent", (0.05, 0.70, 0.74), metallic=0.12, roughness=0.28)
        mats["tealDeep"] = nb.make_material("tealDeep", (0.04, 0.44, 0.50), metallic=0.15, roughness=0.34)
        mats["roofGrey"] = nb.make_material("roofGrey", (0.56, 0.59, 0.62), metallic=0.45, roughness=0.42)
    else:
        mats["shell"] = nb.make_material("shell", (0.84, 0.87, 0.89), metallic=0.65, roughness=0.28)
        mats["accent"] = nb.make_material("accent", (0.34, 0.78, 0.22), metallic=0.10, roughness=0.30)  # Fluorescent Lime
        mats["orange"] = nb.make_material("orange", (0.94, 0.42, 0.14), metallic=0.10, roughness=0.30)  # Tangerine
        mats["cobalt"] = nb.make_material("cobalt", (0.15, 0.41, 0.72), metallic=0.28, roughness=0.32)  # Cobalt Blue Sill
    return mats


def body_cross_section(y: float) -> list[tuple[float, float, float]]:
    return [
        (0.0, y, 0.80),
        (1.44, y, 0.80),
        (1.56, y, 0.98),
        (1.60, y, 1.18),
        (1.60, y, 1.90),
        (1.58, y, 3.18),
        (1.46, y, 3.58),
        (1.18, y, 3.77),
        (0.62, y, 3.88),
        (0.0, y, 3.90),
    ]


def add_standard_door_pair(
    prefix: str,
    door_idx: int,
    y_center: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
    stripe_bands: list[tuple[str, float, float]],
) -> None:
    for side_tag, side_sign in [("L", -1.0), ("R", 1.0)]:
        nb.make_box(f"SM_{prefix}_DoorFrame{door_idx}{side_tag}", (side_sign * 1.592, y_center, 2.13), (0.030, 1.38, 2.00), col, mats["rubber"], parent=parent)
        for leaf_tag, leaf_sign in [("F", -1.0), ("B", 1.0)]:
            leaf_y = y_center + leaf_sign * 0.325
            nb.make_box(f"SM_{prefix}_DoorLeaf{door_idx}{side_tag}{leaf_tag}", (side_sign * 1.602, leaf_y, 2.13), (0.032, 0.62, 1.92), col, mats["shell"], parent=parent)
            nb.make_box(f"SM_{prefix}_DoorGlass{door_idx}{side_tag}{leaf_tag}", (side_sign * 1.610, leaf_y, 2.54), (0.022, 0.36, 0.86), col, mats["glass"], parent=parent)
            for b_idx, (mat_key, z_c, h) in enumerate(stripe_bands):
                nb.make_box(f"SM_{prefix}_DoorBand{b_idx}_{door_idx}{side_tag}{leaf_tag}", (side_sign * 1.610, leaf_y, z_c), (0.022, 0.615, h), col, mats[mat_key], parent=parent)


def build_aqua_cab(prefix: str, col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """21.20 m CRRC Noida Aqua Line streamlined urban metro driving cab (-Y nose)."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)

    # Gently sloped ~1.35 m urban nose loft (-10.60 .. +10.42 m; rear gangway pushes total to 21.20 m).
    nose_front = [
        (0.0, -10.50, 0.78),
        (1.12, -10.42, 0.82),
        (1.26, -10.55, 1.02),
        (1.32, -10.60, 1.34),
        (1.34, -10.48, 1.78),
        (1.28, -9.90, 3.06),
        (1.14, -9.52, 3.50),
        (0.90, -9.30, 3.74),
        (0.46, -9.20, 3.86),
        (0.0, -9.16, 3.88),
    ]
    nose_shoulder = [
        (0.0, -9.30, 0.80),
        (1.42, -9.30, 0.80),
        (1.54, -9.30, 0.98),
        (1.58, -9.30, 1.18),
        (1.60, -9.30, 1.88),
        (1.56, -9.05, 3.16),
        (1.44, -8.90, 3.58),
        (1.16, -8.82, 3.77),
        (0.60, -8.78, 3.88),
        (0.0, -8.76, 3.90),
    ]
    shell = nb.make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [nose_front, nose_shoulder, body_cross_section(-8.40), body_cross_section(10.42)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    # Raked front visor mask sitting proud on exact Aqua nose contour
    def y_aqua(z: float) -> float:
        if z <= 1.78:
            return -10.60 + 0.12 * max(0.0, (z - 1.34) / 0.44)
        if z <= 3.06:
            return -10.48 + (0.58 / 1.28) * (z - 1.78)
        return -9.90 + (0.38 / 0.44) * (z - 3.06)

    mask_p = [(y_aqua(1.74) - 0.08, 1.74), (y_aqua(1.74) + 0.14, 1.74), (y_aqua(3.42) + 0.14, 3.42), (y_aqua(3.42) - 0.08, 3.42)]
    nb.make_custom_prism(f"SM_{prefix}_FrontMask", mask_p, -1.04, 1.04, col, mats["dark"], parent=root)
    win_p = [(y_aqua(1.86) - 0.095, 1.86), (y_aqua(1.86) - 0.055, 1.86), (y_aqua(3.04) - 0.055, 3.04), (y_aqua(3.04) - 0.095, 3.04)]
    nb.make_custom_prism(f"SM_{prefix}_Windshield", win_p, -0.96, 0.96, col, mats["glass"], parent=root)
    led_p = [(y_aqua(3.12) - 0.095, 3.12), (y_aqua(3.12) - 0.055, 3.12), (y_aqua(3.34) - 0.055, 3.34), (y_aqua(3.34) - 0.095, 3.34)]
    nb.make_custom_prism(f"SM_{prefix}_DestLED", led_p, -0.68, 0.68, col, mats["warn"], parent=root)

    # Turquoise Aqua bumper band, dark splitter & swept angular LED headlights
    nb.make_box(f"SM_{prefix}_FrontSkirt", (0.0, -10.42, 0.92), (1.88, 0.38, 0.30), col, mats["tealDeep"], parent=root, bevel=0.03)
    nb.make_box(f"SM_{prefix}_NoseBandAqua", (0.0, -10.58, 1.48), (2.22, 0.22, 0.34), col, mats["accent"], parent=root, bevel=0.025)
    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        yaw_hl = sgn * math.radians(-14.0)
        nb.make_box(f"SM_{prefix}_HLHousing{side_tag}", (sgn * 0.92, -10.62, 1.42), (0.34, 0.22, 0.20), col, mats["dark"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_Headlight{side_tag}", (sgn * 0.90, -10.72, 1.42), (0.22, 0.08, 0.11), col, mats["headlight"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_TailLight{side_tag}", (sgn * 1.08, -10.65, 1.42), (0.10, 0.08, 0.10), col, mats["lensRed"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_CabSideWin{side_tag}", (sgn * 1.45, -8.70, 2.52), (0.035, 0.72, 0.84), col, mats["glass"], parent=root, rot=(0.0, 0.0, sgn * math.radians(-6.0)))

    # Signature Aqua turquoise lower sash + deep teal skirt along saloon
    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        nb.make_box(f"SM_{prefix}_AquaBand{side_tag}", (sgn * 1.595, 0.95, 1.50), (0.032, 18.90, 0.56), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_AquaCantrail{side_tag}", (sgn * 1.52, 0.95, 3.30), (0.032, 18.90, 0.16), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_AquaSkirt{side_tag}", (sgn * 1.55, 0.95, 0.96), (0.045, 18.90, 0.24), col, mats["tealDeep"], parent=root)

    bands = [("accent", 1.50, 0.56), ("tealDeep", 1.18, 0.06)]
    for i, dy in enumerate([-6.20, -1.60, 3.00, 7.60], start=1):
        add_standard_door_pair(prefix, i, dy, col, mats, root, bands)
    for i, (wy, ww) in enumerate([(-4.00, 2.70), (0.70, 2.70), (5.30, 2.70), (9.45, 1.50)], start=1):
        nb.add_side_window_band(prefix, i, wy, ww, col, mats, root)

    nb.add_aerodynamic_roof_fairings(prefix, -7.80, 10.00, col, mats, root)
    nb.add_gangway_bellows(prefix, "Rear", 10.42, col, mats, root)
    nb.add_bogie(prefix + "_F", -6.80, col, mats, root)
    nb.add_bogie(prefix + "_R", 6.80, col, mats, root)
    nb.add_underframe_skirt(prefix, -4.40, 4.40, col, mats, root)
    return root


def build_aqua_middle(prefix: str, col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """21.20 m CRRC Noida Aqua Line Intermediate Coach w/ 25 kV AC pantograph."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)

    half_b = 10.42
    shell = nb.make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [body_cross_section(-half_b), body_cross_section(half_b)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        nb.make_box(f"SM_{prefix}_AquaBand{side_tag}", (sgn * 1.595, 0.0, 1.50), (0.032, 2 * half_b, 0.56), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_AquaCantrail{side_tag}", (sgn * 1.52, 0.0, 3.30), (0.032, 2 * half_b, 0.16), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_AquaSkirt{side_tag}", (sgn * 1.55, 0.0, 0.96), (0.045, 2 * half_b, 0.24), col, mats["tealDeep"], parent=root)

    bands = [("accent", 1.50, 0.56), ("tealDeep", 1.18, 0.06)]
    for i, dy in enumerate([-7.20, -2.40, 2.40, 7.20], start=1):
        add_standard_door_pair(prefix, i, dy, col, mats, root, bands)
    for i, (wy, ww) in enumerate([(-9.35, 1.65), (-4.80, 2.95), (0.0, 2.95), (4.80, 2.95), (9.35, 1.65)], start=1):
        nb.add_side_window_band(prefix, i, wy, ww, col, mats, root)

    nb.add_aerodynamic_roof_fairings(prefix, -9.60, 4.40, col, mats, root)
    nb.add_pantograph(prefix, 7.00, col, mats, root)
    nb.add_gangway_bellows(prefix, "Front", -half_b, col, mats, root)
    nb.add_gangway_bellows(prefix, "Rear", half_b, col, mats, root)
    nb.add_bogie(prefix + "_F", -6.80, col, mats, root)
    nb.add_bogie(prefix + "_R", 6.80, col, mats, root)
    nb.add_underframe_skirt(prefix, -4.40, 4.40, col, mats, root)
    return root


def build_meerut_cab(prefix: str, col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """21.60 m Alstom Meerut Metro commuter aero cab (-Y nose, lime/orange/cobalt livery)."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)

    # Streamlined ~2.35 m commuter aero nose (Y = -10.80 .. -8.45 m) sharing RRTS visual family.
    nose_tip = [
        (0.0, -10.58, 0.72),
        (0.84, -10.50, 0.74),
        (1.02, -10.72, 0.96),
        (1.10, -10.80, 1.30),
        (1.12, -10.64, 1.66),
        (1.04, -9.45, 3.06),
        (0.92, -8.92, 3.52),
        (0.74, -8.56, 3.74),
        (0.38, -8.42, 3.87),
        (0.0, -8.38, 3.89),
    ]
    nose_shoulder = [
        (0.0, -8.45, 0.80),
        (1.40, -8.45, 0.80),
        (1.54, -8.45, 0.98),
        (1.58, -8.45, 1.18),
        (1.60, -8.45, 1.88),
        (1.54, -8.12, 3.16),
        (1.42, -7.88, 3.58),
        (1.16, -7.72, 3.77),
        (0.60, -7.64, 3.88),
        (0.0, -7.60, 3.90),
    ]
    shell = nb.make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [nose_tip, nose_shoulder, body_cross_section(-7.20), body_cross_section(10.62)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    def y_meerut(z: float) -> float:
        if z <= 1.66:
            return -10.80 + 0.16 * max(0.0, (z - 1.30) / 0.36)
        if z <= 3.06:
            return -10.64 + (1.19 / 1.40) * (z - 1.66)
        return -9.45 + (0.53 / 0.46) * (z - 3.06)

    mask_p = [(y_meerut(1.68) - 0.025, 1.68), (y_meerut(1.68) + 0.14, 1.68), (y_meerut(3.40) + 0.14, 3.40), (y_meerut(3.40) - 0.025, 3.40)]
    nb.make_custom_prism(f"SM_{prefix}_FrontMask", mask_p, -0.92, 0.92, col, mats["dark"], parent=root)
    win_p = [(y_meerut(1.78) - 0.04, 1.78), (y_meerut(1.78) - 0.005, 1.78), (y_meerut(3.04) - 0.005, 3.04), (y_meerut(3.04) - 0.04, 3.04)]
    nb.make_custom_prism(f"SM_{prefix}_Windshield", win_p, -0.84, 0.84, col, mats["glass"], parent=root)
    led_p = [(y_meerut(3.12) - 0.04, 3.12), (y_meerut(3.12) - 0.005, 3.12), (y_meerut(3.32) - 0.005, 3.32), (y_meerut(3.32) - 0.04, 3.32)]
    nb.make_custom_prism(f"SM_{prefix}_DestLED", led_p, -0.64, 0.64, col, mats["warn"], parent=root)

    # Meerut nose tri-tone chin/apron (cobalt blue splitter + orange & lime speed bars)
    nb.make_box(f"SM_{prefix}_NoseFairing", (0.0, -10.60, 0.90), (1.42, 0.40, 0.28), col, mats["cobalt"], parent=root, bevel=0.04)
    nb.make_box(f"SM_{prefix}_NoseLimeBand", (0.0, -10.75, 1.48), (1.36, 0.18, 0.15), col, mats["accent"], parent=root, bevel=0.025)
    nb.make_box(f"SM_{prefix}_NoseOrangeBand", (0.0, -10.77, 1.32), (1.34, 0.18, 0.11), col, mats["orange"], parent=root, bevel=0.025)
    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        yaw_hl = sgn * math.radians(-18.0)
        nb.make_box(f"SM_{prefix}_HLHousing{side_tag}", (sgn * 0.80, -10.75, 1.38), (0.30, 0.22, 0.17), col, mats["dark"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_Headlight{side_tag}", (sgn * 0.77, -10.84, 1.38), (0.19, 0.09, 0.10), col, mats["headlight"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_TailLight{side_tag}", (sgn * 0.93, -10.77, 1.38), (0.10, 0.09, 0.09), col, mats["lensRed"], parent=root, rot=(0.0, 0.0, yaw_hl))
        nb.make_box(f"SM_{prefix}_CabSideWin{side_tag}", (sgn * 1.45, -7.90, 2.50), (0.035, 0.72, 0.84), col, mats["glass"], parent=root, rot=(0.0, 0.0, sgn * math.radians(-8.0)))

    # Saloon tri-tone stripes: fluorescent lime-green, tangerine-orange, cobalt-blue lower skirt
    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        nb.make_box(f"SM_{prefix}_LimeStripe{side_tag}", (sgn * 1.595, 1.70, 1.78), (0.032, 17.82, 0.22), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_OrangeStripe{side_tag}", (sgn * 1.595, 1.70, 1.58), (0.032, 17.82, 0.13), col, mats["orange"], parent=root)
        nb.make_box(f"SM_{prefix}_SteelSkirt{side_tag}", (sgn * 1.56, 1.70, 1.04), (0.042, 17.82, 0.30), col, mats["cobalt"], parent=root)
        nb.make_box(f"SM_{prefix}_CantrailLime{side_tag}", (sgn * 1.53, 1.70, 3.30), (0.032, 17.82, 0.14), col, mats["accent"], parent=root)

    bands = [("accent", 1.78, 0.22), ("orange", 1.58, 0.13), ("cobalt", 1.18, 0.08)]
    for i, dy in enumerate([-5.10, 1.20, 7.50], start=1):
        add_standard_door_pair(prefix, i, dy, col, mats, root, bands)
    for i, (wy, ww) in enumerate([(-6.60, 1.15), (-1.95, 4.30), (4.35, 4.30), (9.45, 1.90)], start=1):
        nb.add_side_window_band(prefix, i, wy, ww, col, mats, root)

    nb.add_aerodynamic_roof_fairings(prefix, -7.10, 10.20, col, mats, root)
    nb.add_gangway_bellows(prefix, "Rear", 10.62, col, mats, root)
    nb.add_bogie(prefix + "_F", -7.00, col, mats, root)
    nb.add_bogie(prefix + "_R", 7.00, col, mats, root)
    nb.add_underframe_skirt(prefix, -4.60, 4.60, col, mats, root)
    return root


def build_meerut_middle(prefix: str, col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """21.60 m Meerut Metro Intermediate Coach w/ 25 kV AC pantograph."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)

    half_b = 10.62
    shell = nb.make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [body_cross_section(-half_b), body_cross_section(half_b)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    for side_tag, sgn in [("L", -1.0), ("R", 1.0)]:
        nb.make_box(f"SM_{prefix}_LimeStripe{side_tag}", (sgn * 1.595, 0.0, 1.78), (0.032, 2 * half_b, 0.22), col, mats["accent"], parent=root)
        nb.make_box(f"SM_{prefix}_OrangeStripe{side_tag}", (sgn * 1.595, 0.0, 1.58), (0.032, 2 * half_b, 0.13), col, mats["orange"], parent=root)
        nb.make_box(f"SM_{prefix}_SteelSkirt{side_tag}", (sgn * 1.56, 0.0, 1.04), (0.042, 2 * half_b, 0.30), col, mats["cobalt"], parent=root)
        nb.make_box(f"SM_{prefix}_CantrailLime{side_tag}", (sgn * 1.53, 0.0, 3.30), (0.032, 2 * half_b, 0.14), col, mats["accent"], parent=root)

    bands = [("accent", 1.78, 0.22), ("orange", 1.58, 0.13), ("cobalt", 1.18, 0.08)]
    for i, dy in enumerate([-6.60, 0.0, 6.60], start=1):
        add_standard_door_pair(prefix, i, dy, col, mats, root, bands)
    for i, (wy, ww) in enumerate([(-9.10, 2.50), (-3.30, 4.70), (3.30, 4.70), (9.10, 2.50)], start=1):
        nb.add_side_window_band(prefix, i, wy, ww, col, mats, root)

    nb.add_aerodynamic_roof_fairings(prefix, -9.80, 4.60, col, mats, root)
    nb.add_pantograph(prefix, 7.20, col, mats, root)
    nb.add_gangway_bellows(prefix, "Front", -half_b, col, mats, root)
    nb.add_gangway_bellows(prefix, "Rear", half_b, col, mats, root)
    nb.add_bogie(prefix + "_F", -7.00, col, mats, root)
    nb.add_bogie(prefix + "_R", 7.00, col, mats, root)
    nb.add_underframe_skirt(prefix, -4.60, 4.60, col, mats, root)
    return root


def build_and_export_fleet(name: str, out_subdir: str, pitch: float, build_cab_fn, build_mid_fn) -> None:
    scene = nb.reset_to_clean_scene()
    scene.name = f"{name}_Studio"
    mats = make_fleet_materials(name)
    out_dir = ROOT / "public" / "models" / out_subdir
    out_dir.mkdir(parents=True, exist_ok=True)

    col_set = nb.make_collection(f"COL_{name}_Trainset")
    col_cab = nb.make_collection(f"COL_{name}_CabFront", col_set)
    col_mid = nb.make_collection(f"COL_{name}_Middle", col_set)
    col_rear = nb.make_collection(f"COL_{name}_CabRear", col_set)
    col_stage = nb.make_collection(f"COL_{name}_Stage")
    col_lights = nb.make_collection(f"COL_{name}_Lights")
    col_cams = nb.make_collection(f"COL_{name}_Cameras")

    cab_root = build_cab_fn(f"{name}_CabF", col_cab, mats)
    mid_root = build_mid_fn(f"{name}_Mid1", col_mid, mats)
    rear_root = build_cab_fn(f"{name}_CabR", col_rear, mats)

    bpy.context.view_layer.update()
    qa = nb.run_geometry_qa([col_cab, col_mid, col_rear])
    assert qa["per_collection_triangles"][f"COL_{name}_CabFront"] < 10_000
    assert qa["per_collection_triangles"][f"COL_{name}_Middle"] < 10_000

    cab_gl = nb.export_collection_glb(col_cab, out_dir / f"{out_subdir}-cab.glb", with_animations=False)
    mid_gl = nb.export_collection_glb(col_mid, out_dir / f"{out_subdir}-middle.glb", with_animations=False)

    cab_root.location = (0.0, -pitch, 0.0)
    mid_root.location = (0.0, 0.0, 0.0)
    rear_root.location = (0.0, pitch, 0.0)
    rear_root.rotation_euler = (0.0, 0.0, math.pi)
    bpy.context.view_layer.update()

    (QA_DIR / f"{out_subdir}-qa.json").write_text(json.dumps({"qa": qa, "exports": [cab_gl, mid_gl]}, indent=2) + "\n", encoding="utf8")

    nb.build_track_and_platform_stage(col_stage, mats)
    cams = nb.setup_lighting_and_cameras(col_lights, col_cams, scene)
    bpy.data.libraries.write(str(OUT_DIR / f"{out_subdir}-metro.blend"), {scene}, fake_user=True, compress=True)

    for cam_key, suffix in [("hero", "hero-3quarter.png"), ("front", "front-nose.png")]:
        scene.camera = cams[cam_key]
        scene.frame_set(1)
        scene.render.filepath = str(RENDER_DIR / f"{out_subdir}-{suffix}")
        bpy.ops.render.render(write_still=True, scene=scene.name)

    print(f"BUILT_{name.upper()}", json.dumps({"cab_tris": cab_gl["triangles"], "mid_tris": mid_gl["triangles"]}))


def main() -> None:
    build_and_export_fleet("aqua", "aqua", 21.60, build_aqua_cab, build_aqua_middle)
    build_and_export_fleet("meerut", "meerut", 22.00, build_meerut_cab, build_meerut_middle)


if __name__ == "__main__":
    main()
