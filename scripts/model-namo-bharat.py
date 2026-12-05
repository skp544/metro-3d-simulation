"""Procedural Blender 5.3.0 generator for the Namo Bharat (Delhi-Meerut RRTS) trainset.

Researched Alstom / NCRTC Namo Bharat RRTS exterior design (inspired by Lotus Temple):
- Sleek bullet-style aerodynamic nose cone (~3.5 m tapered front cab, raked panoramic
  windshield, continuous wraparound gloss-black visor mask, swept LED headlight blades).
- Dimensions: 3.20 m width, 3.90 m body roof crown (4.15 m roof shrouds, 4.62 m w/ pantograph),
  21.60 m car length (-10.80 .. +10.80 m, matching 22.00 m coupled pitch w/ 0.40 m gap).
- Authentic Namo Bharat livery: metallic silver stainless body (`shell`), dual crimson-red
  (`accent`) + saffron-orange (`orange`) dynamic stripes, dark aerodynamic side skirts (`dark`),
  3 double-leaf plug-sliding doors per side (6 doors/coach) with large panoramic seated windows.
- Axis convention: Blender Z-up, -Y forward nose (exports to glTF +Y up, +Z forward nose),
  wheel treads resting cleanly at Z = 0.000 m (rail head level).

Outputs:
  - `public/models/rrts/rrts-cab.glb` & `rrts-middle.glb` (runtime Three.js fleet, < 6k tris/car)
  - `assets/trains/namo-bharat.blend` (editable studio scene w/ 3-car rake & viaduct)
  - `assets/trains/namo-bharat-trainset.glb` (animated 3-car showcase rake)
  - `assets/trains/qa/namo-bharat-*.json` & `assets/trains/renders/rrts-*.png`

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/model-namo-bharat.py
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "trains"
PUBLIC_RRTS = ROOT / "public" / "models" / "rrts"
QA_DIR = OUT_DIR / "qa"
RENDER_DIR = OUT_DIR / "renders"
for d in (OUT_DIR, PUBLIC_RRTS, QA_DIR, RENDER_DIR):
    d.mkdir(parents=True, exist_ok=True)

SCENE_NAME = "NamoBharat_RRTS_Studio"

# Namo Bharat RRTS real-world dimensions (metres)
CAR_WIDTH = 3.20
CAR_LENGTH = 21.60  # -10.80 .. +10.80 m (fits 22.00 m coupled pitch w/ 0.40 m gap)
COUPLED_PITCH = 22.00
HALF_GAUGE = 0.75  # matches STRUCTURE.railHalfGauge in src/constants/scene.ts
WHEEL_RADIUS = 0.43
WHEEL_WIDTH = 0.135
BOGIE_Y = 7.20
AXLE_OFFSET = 1.25
FPS = 24
FRAME_END = 72


def reset_to_clean_scene() -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = SCENE_NAME
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


def make_collection(name: str, parent: bpy.types.Collection | None = None) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def make_material(
    name: str,
    color: tuple[float, float, float],
    metallic: float = 0.0,
    roughness: float = 0.45,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    mat.diffuse_color = (*color, 1.0)
    return mat


def add_planar_uvs(mesh: bpy.types.Mesh) -> None:
    uv_layer = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
    verts = mesh.vertices
    loops = mesh.loops
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            co = verts[loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer.data[li].uv = (co.x * 0.25 + 0.5, co.y * 0.05 + 0.5)
            elif ax >= ay:
                uv_layer.data[li].uv = (co.y * 0.05 + 0.5, co.z * 0.25)
            else:
                uv_layer.data[li].uv = (co.x * 0.25 + 0.5, co.z * 0.25)


def parent_keep(obj: bpy.types.Object, parent: bpy.types.Object) -> None:
    bpy.context.view_layer.update()
    world_mat = obj.matrix_world.copy()
    obj.parent = parent
    obj.matrix_world = world_mat


def finalize_mesh_obj(
    obj: bpy.types.Object,
    col: bpy.types.Collection,
    mat: bpy.types.Material | None = None,
    parent: bpy.types.Object | None = None,
    smooth: bool = False,
    bevel_width: float = 0.0,
) -> bpy.types.Object:
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    if mat is not None and mat.name not in [m.name for m in obj.data.materials]:
        obj.data.materials.append(mat)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.select_set(False)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()

    add_planar_uvs(obj.data)
    for poly in obj.data.polygons:
        poly.use_smooth = smooth

    if bevel_width > 0.0:
        mod = obj.modifiers.new("Bevel_Edge", "BEVEL")
        mod.width = bevel_width
        mod.segments = 1
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32.0)
        mod.use_clamp_overlap = True

    if parent is not None:
        parent_keep(obj, parent)
    return obj


def make_box(
    name: str,
    loc: tuple[float, float, float],
    size: tuple[float, float, float],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    bevel: float = 0.0,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size
    return finalize_mesh_obj(obj, col, mat, parent=parent, smooth=False, bevel_width=bevel)


def make_cylinder(
    name: str,
    loc: tuple[float, float, float],
    radius: float,
    depth: float,
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    vertices: int = 16,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.object
    obj.name = name
    return finalize_mesh_obj(obj, col, mat, parent=parent, smooth=smooth)


def make_loft_solid(
    name: str,
    stations: list[list[tuple[float, float, float]]],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    smooth: bool = True,
) -> bpy.types.Object:
    """Watertight symmetric loft from half-profiles (x >= 0 from bottom-center to roof-center)."""
    p_count = len(stations[0])
    ring_len = 2 * p_count - 2
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []

    for st in stations:
        assert len(st) == p_count
        verts.append((0.0, st[0][1], st[0][2]))
        for j in range(1, p_count - 1):
            verts.append(st[j])
        verts.append((0.0, st[-1][1], st[-1][2]))
        for j in range(p_count - 2, 0, -1):
            verts.append((-st[j][0], st[j][1], st[j][2]))

    for s in range(len(stations) - 1):
        b0 = s * ring_len
        b1 = (s + 1) * ring_len
        for i in range(ring_len):
            ni = (i + 1) % ring_len
            faces.append((b0 + i, b0 + ni, b1 + ni, b1 + i))

    faces.append((0, 1, ring_len - 1))
    for j in range(1, p_count - 2):
        faces.append((j, j + 1, ring_len - (j + 1), ring_len - j))
    faces.append((p_count - 2, p_count - 1, p_count))

    rear = (len(stations) - 1) * ring_len
    faces.append((rear + 0, rear + ring_len - 1, rear + 1))
    for j in range(1, p_count - 2):
        faces.append((rear + j, rear + ring_len - j, rear + ring_len - (j + 1), rear + j + 1))
    faces.append((rear + p_count - 2, rear + p_count, rear + p_count - 1))

    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    return finalize_mesh_obj(obj, col, mat, parent=parent, smooth=smooth)


def make_custom_prism(
    name: str,
    profile_yz: list[tuple[float, float]],
    x_min: float,
    x_max: float,
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
) -> bpy.types.Object:
    n = len(profile_yz)
    verts = [(x_min, y, z) for y, z in profile_yz] + [(x_max, y, z) for y, z in profile_yz]
    faces: list[tuple[int, ...]] = [
        tuple(range(n - 1, -1, -1)),
        tuple(range(n, 2 * n)),
    ]
    for i in range(n):
        ni = (i + 1) % n
        faces.append((i, ni, n + ni, n + i))
    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    return finalize_mesh_obj(obj, col, mat, parent=parent, smooth=False)


def build_materials() -> dict[str, bpy.types.Material]:
    """Authentic Namo Bharat silver + crimson-red + saffron-orange + gloss-black visor."""
    return {
        "shell": make_material("shell", (0.82, 0.85, 0.88), metallic=0.72, roughness=0.26),
        "accent": make_material("accent", (0.80, 0.12, 0.14), metallic=0.10, roughness=0.30),  # RRTS Red
        "orange": make_material("orange", (0.94, 0.39, 0.12), metallic=0.08, roughness=0.32),  # RRTS Saffron Orange
        "trimWhite": make_material("trimWhite", (0.95, 0.96, 0.97), metallic=0.05, roughness=0.35),
        "dark": make_material("dark", (0.07, 0.08, 0.10), metallic=0.35, roughness=0.45),
        "steel": make_material("steel", (0.48, 0.51, 0.55), metallic=0.85, roughness=0.30),
        "rubber": make_material("rubber", (0.035, 0.038, 0.042), metallic=0.0, roughness=0.85),
        "glass": make_material("glass", (0.03, 0.06, 0.09), metallic=0.18, roughness=0.06),
        "headlight": make_material(
            "headlight",
            (0.99, 0.98, 0.92),
            metallic=0.0,
            roughness=0.12,
            emission=(1.0, 0.98, 0.88),
            emission_strength=4.5,
        ),
        "lensRed": make_material(
            "lensRed",
            (0.94, 0.08, 0.08),
            metallic=0.0,
            roughness=0.18,
            emission=(0.95, 0.08, 0.06),
            emission_strength=2.4,
        ),
        "warn": make_material(
            "warn",
            (0.98, 0.56, 0.10),
            metallic=0.0,
            roughness=0.25,
            emission=(1.0, 0.52, 0.08),
            emission_strength=3.0,
        ),
    }


def setup_nla_action(obj: bpy.types.Object, action_name: str, track_name: str) -> None:
    if not obj.animation_data or not obj.animation_data.action:
        return
    action = obj.animation_data.action
    action.name = action_name
    curves = []
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                curves.extend(bag.fcurves)
    for curve in curves:
        for pt in curve.keyframe_points:
            pt.interpolation = "BEZIER"
            pt.handle_left_type = "AUTO_CLAMPED"
            pt.handle_right_type = "AUTO_CLAMPED"
    track = obj.animation_data.nla_tracks.new()
    track.name = track_name
    strip = track.strips.new(action.name, 1, action)
    strip.action_slot = obj.animation_data.action_slot
    obj.animation_data.action = None


def add_bogie(
    prefix: str,
    y_center: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    for side_tag, sx in [("L", -0.96), ("R", 0.96)]:
        make_box(
            f"SM_{prefix}_BogieSide{side_tag}",
            (sx, y_center, 0.46),
            (0.16, 2.90, 0.30),
            col,
            mats["dark"],
            parent=parent,
        )
    make_box(
        f"SM_{prefix}_BogieBolster",
        (0.0, y_center, 0.68),
        (2.04, 0.62, 0.22),
        col,
        mats["dark"],
        parent=parent,
    )
    for ax_tag, ay in [("F", y_center - AXLE_OFFSET), ("R", y_center + AXLE_OFFSET)]:
        make_cylinder(
            f"SM_{prefix}_Axle{ax_tag}",
            (0.0, ay, WHEEL_RADIUS),
            0.075,
            1.96,
            col,
            mats["dark"],
            parent=parent,
            vertices=12,
            rot=(0.0, math.pi / 2.0, 0.0),
        )
        for side_tag, sx in [("L", -HALF_GAUGE), ("R", HALF_GAUGE)]:
            make_cylinder(
                f"SM_{prefix}_Wheel{ax_tag}{side_tag}",
                (sx, ay, WHEEL_RADIUS),
                WHEEL_RADIUS,
                WHEEL_WIDTH,
                col,
                mats["steel"],
                parent=parent,
                vertices=16,
                rot=(0.0, math.pi / 2.0, 0.0),
            )
            make_cylinder(
                f"SM_{prefix}_BrakeDisc{ax_tag}{side_tag}",
                (sx * 0.65, ay, WHEEL_RADIUS),
                0.28,
                0.055,
                col,
                mats["dark"],
                parent=parent,
                vertices=12,
                rot=(0.0, math.pi / 2.0, 0.0),
            )


def add_underframe_skirt(
    prefix: str,
    y_min: float,
    y_max: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    """High-speed RRTS aerodynamic enclosed underbody equipment fairing."""
    y_mid = 0.5 * (y_min + y_max)
    length = y_max - y_min
    make_box(
        f"SM_{prefix}_UnderframeChassis",
        (0.0, y_mid, 0.86),
        (2.44, length, 0.24),
        col,
        mats["dark"],
        parent=parent,
    )
    # Sleek enclosed equipment skirts between bogies
    for side_tag, sx in [("L", -1.44), ("R", 1.44)]:
        make_box(
            f"SM_{prefix}_AeroSkirt{side_tag}",
            (sx, y_mid, 0.66),
            (0.16, length, 0.36),
            col,
            mats["dark"],
            parent=parent,
        )
    make_box(
        f"SM_{prefix}_EquipBelly",
        (0.0, y_mid, 0.64),
        (2.58, length - 0.6, 0.36),
        col,
        mats["dark"],
        parent=parent,
    )


def add_aerodynamic_roof_fairings(
    prefix: str,
    y_start: float,
    y_end: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    """Streamlined continuous roof equipment shrouds characteristic of Namo Bharat RRTS."""
    y_mid = 0.5 * (y_start + y_end)
    length = y_end - y_start
    # Side aerodynamic roof cowling strips
    for side_tag, sx in [("L", -0.96), ("R", 0.96)]:
        make_box(
            f"SM_{prefix}_RoofShroud{side_tag}",
            (sx, y_mid, 3.96),
            (0.24, length, 0.22),
            col,
            mats["shell"],
            parent=parent,
            bevel=0.03,
        )
    # Two flush integrated HVAC pods nestled between shrouds
    for idx, hy in enumerate([y_mid - 3.6, y_mid + 2.4], start=1):
        make_box(
            f"SM_{prefix}_HVAC{idx}",
            (0.0, hy, 3.98),
            (1.68, 3.00, 0.24),
            col,
            mats["shell"],
            parent=parent,
            bevel=0.03,
        )
        make_box(
            f"SM_{prefix}_HVACGrille{idx}",
            (0.0, hy, 4.105),
            (1.26, 2.20, 0.02),
            col,
            mats["dark"],
            parent=parent,
        )


def add_pantograph(
    prefix: str,
    y_center: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    make_box(f"SM_{prefix}_PantoPad", (0.0, y_center, 3.90), (1.52, 1.80, 0.08), col, mats["dark"], parent=parent)
    for ix, iy in [(-0.52, -0.60), (0.52, -0.60), (-0.52, 0.60), (0.52, 0.60)]:
        tag = f"{ix:.1f}_{iy:.1f}".replace("-", "m").replace(".", "p")
        make_cylinder(
            f"SM_{prefix}_PantoIns_{tag}",
            (ix, y_center + iy, 3.99),
            0.07,
            0.15,
            col,
            mats["trimWhite"],
            parent=parent,
            vertices=10,
        )
    make_box(f"SM_{prefix}_PantoBase", (0.0, y_center, 4.08), (1.18, 1.30, 0.065), col, mats["accent"], parent=parent)

    def add_strut(name: str, p0: Vector, p1: Vector, wx: float, tz: float, mat: bpy.types.Material) -> None:
        mid = (p0 + p1) * 0.5
        delta = p1 - p0
        rot_e = delta.to_track_quat("Y", "Z").to_euler()
        make_box(name, (mid.x, mid.y, mid.z), (wx, delta.length, tz), col, mat, parent=parent, rot=tuple(rot_e))

    p_base = Vector((0.0, y_center + 0.42, 4.12))
    p_knee = Vector((0.0, y_center - 0.52, 4.40))
    add_strut(f"SM_{prefix}_PantoLowerArm", p_base, p_knee, 0.085, 0.065, mats["accent"])
    make_cylinder(
        f"SM_{prefix}_PantoKnee",
        (0.0, p_knee.y, p_knee.z),
        0.045,
        0.40,
        col,
        mats["dark"],
        parent=parent,
        vertices=10,
        rot=(0.0, math.pi / 2.0, 0.0),
    )
    for side_tag, sx in [("L", -0.17), ("R", 0.17)]:
        add_strut(
            f"SM_{prefix}_PantoUpperArm{side_tag}",
            Vector((sx, p_knee.y, p_knee.z)),
            Vector((sx, y_center + 0.32, 4.60)),
            0.042,
            0.045,
            mats["steel"],
        )
    make_box(f"SM_{prefix}_PantoBow", (0.0, y_center + 0.34, 4.61), (1.36, 0.32, 0.042), col, mats["steel"], parent=parent)
    for idx, dy in enumerate([-0.08, 0.08], start=1):
        make_box(f"SM_{prefix}_PantoStrip{idx}", (0.0, y_center + 0.34 + dy, 4.64), (1.16, 0.055, 0.03), col, mats["warn"], parent=parent)


def add_animated_door_pair(
    prefix: str,
    door_idx: int,
    y_center: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
    door_pivots: list[tuple[bpy.types.Object, float, float]],
) -> None:
    """RRTS flush plug-in sliding doors (3 pairs per side per coach)."""
    for side_tag, side_sign in [("L", -1.0), ("R", 1.0)]:
        make_box(
            f"SM_{prefix}_DoorFrame{door_idx}{side_tag}",
            (side_sign * 1.592, y_center, 2.13),
            (0.030, 1.46, 2.02),
            col,
            mats["rubber"],
            parent=parent,
        )
        for leaf_tag, leaf_sign in [("F", -1.0), ("B", 1.0)]:
            leaf_y = y_center + leaf_sign * 0.335
            pivot = bpy.data.objects.new(f"EMPTY_{prefix}_Door{door_idx}{side_tag}{leaf_tag}", None)
            col.objects.link(pivot)
            pivot.location = (side_sign * 1.600, leaf_y, 2.13)
            parent_keep(pivot, parent)

            lim = pivot.constraints.new("LIMIT_LOCATION")
            lim.name = "Door_SlideLimit"
            lim.owner_space = "LOCAL"
            lim.use_min_x = lim.use_max_x = True
            if side_sign < 0:
                lim.min_x, lim.max_x = pivot.location.x - 0.065, pivot.location.x
            else:
                lim.min_x, lim.max_x = pivot.location.x, pivot.location.x + 0.065
            lim.use_min_y = lim.use_max_y = True
            if leaf_sign < 0:
                lim.min_y, lim.max_y = pivot.location.y - 0.66, pivot.location.y
            else:
                lim.min_y, lim.max_y = pivot.location.y, pivot.location.y + 0.66
            lim.use_min_z = lim.use_max_z = True
            lim.min_z = lim.max_z = pivot.location.z

            door_pivots.append((pivot, side_sign, leaf_sign))

            make_box(
                f"SM_{prefix}_DoorLeaf{door_idx}{side_tag}{leaf_tag}",
                (side_sign * 1.602, leaf_y, 2.13),
                (0.032, 0.65, 1.94),
                col,
                mats["shell"],
                parent=pivot,
            )
            # Namo Bharat dual red + saffron-orange stripe continuation on door leaf
            make_box(
                f"SM_{prefix}_DoorRed{door_idx}{side_tag}{leaf_tag}",
                (side_sign * 1.610, leaf_y, 1.82),
                (0.022, 0.645, 0.19),
                col,
                mats["accent"],
                parent=pivot,
            )
            make_box(
                f"SM_{prefix}_DoorOrange{door_idx}{side_tag}{leaf_tag}",
                (side_sign * 1.610, leaf_y, 1.66),
                (0.022, 0.645, 0.11),
                col,
                mats["orange"],
                parent=pivot,
            )
            make_box(
                f"SM_{prefix}_DoorGlass{door_idx}{side_tag}{leaf_tag}",
                (side_sign * 1.612, leaf_y, 2.54),
                (0.022, 0.38, 0.88),
                col,
                mats["glass"],
                parent=pivot,
            )


def add_side_window_band(
    prefix: str,
    win_idx: int,
    y_center: float,
    width: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    """Continuous dark-masked panoramic passenger windows between RRTS doors."""
    for side_tag, side_sign in [("L", -1.0), ("R", 1.0)]:
        make_box(
            f"SM_{prefix}_WinMask{win_idx}{side_tag}",
            (side_sign * 1.592, y_center, 2.56),
            (0.032, width, 1.08),
            col,
            mats["dark"],
            parent=parent,
        )
        make_box(
            f"SM_{prefix}_WinGlass{win_idx}{side_tag}",
            (side_sign * 1.600, y_center, 2.56),
            (0.022, width - 0.10, 0.96),
            col,
            mats["glass"],
            parent=parent,
        )


def add_rrts_livery_stripes(
    prefix: str,
    y_front: float,
    y_rear: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    """Signature Namo Bharat crimson-red + saffron-orange speed bands & roof accent."""
    length = y_rear - y_front
    y_mid = 0.5 * (y_front + y_rear)
    for side_tag, side_sign in [("L", -1.0), ("R", 1.0)]:
        # Upper red band directly beneath windows
        make_box(
            f"SM_{prefix}_StripeRed{side_tag}",
            (side_sign * 1.595, y_mid, 1.82),
            (0.030, length, 0.19),
            col,
            mats["accent"],
            parent=parent,
        )
        # Saffron-orange stripe directly below red
        make_box(
            f"SM_{prefix}_StripeOrange{side_tag}",
            (side_sign * 1.595, y_mid, 1.66),
            (0.030, length, 0.11),
            col,
            mats["orange"],
            parent=parent,
        )
        # Upper cantrail accent pinstripe along roofline
        make_box(
            f"SM_{prefix}_CantrailRed{side_tag}",
            (side_sign * 1.535, y_mid, 3.30),
            (0.032, length, 0.12),
            col,
            mats["accent"],
            parent=parent,
        )
        # Lower aerodynamic dark sill
        make_box(
            f"SM_{prefix}_LowerSkirt{side_tag}",
            (side_sign * 1.55, y_mid, 0.98),
            (0.045, length, 0.22),
            col,
            mats["dark"],
            parent=parent,
        )


def add_gangway_bellows(
    prefix: str,
    end_tag: str,
    y_pos: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    make_box(f"SM_{prefix}_Gangway{end_tag}", (0.0, y_pos, 2.25), (1.96, 0.36, 2.18), col, mats["rubber"], parent=parent)
    make_box(f"SM_{prefix}_GangwayFrame{end_tag}", (0.0, y_pos, 2.25), (2.04, 0.09, 2.24), col, mats["dark"], parent=parent)


def build_cab_car(
    prefix: str,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> tuple[bpy.types.Object, list[tuple[bpy.types.Object, float, float]]]:
    """Build 21.60 m sleek bullet-nose Namo Bharat RRTS Driving Cab Car (-Y nose -> glTF +Z)."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)
    door_pivots: list[tuple[bpy.types.Object, float, float]] = []

    def body_station(y: float) -> list[tuple[float, float, float]]:
        return [
            (0.0, y, 0.80),
            (1.42, y, 0.80),
            (1.54, y, 0.98),
            (1.58, y, 1.14),
            (1.60, y, 1.88),
            (1.58, y, 3.18),
            (1.46, y, 3.58),
            (1.18, y, 3.77),
            (0.62, y, 3.88),
            (0.0, y, 3.90),
        ]

    # Lotus-temple inspired bullet nose loft (3.7 m aerodynamic nose taper!)
    # Nose tip reaches Y = -10.80 m at lower bumper/chin, windshield sweeps cleanly back to Y = -7.65 m
    nose_tip = [
        (0.0, -10.45, 0.68),
        (0.62, -10.35, 0.72),
        (0.84, -10.62, 0.94),
        (0.92, -10.80, 1.24),
        (0.96, -10.58, 1.56),
        (0.86, -8.85, 3.06),
        (0.76, -8.20, 3.50),
        (0.60, -7.80, 3.73),
        (0.32, -7.62, 3.86),
        (0.0, -7.58, 3.88),
    ]
    nose_mid = [
        (0.0, -9.85, 0.75),
        (1.06, -9.80, 0.76),
        (1.24, -9.96, 0.96),
        (1.30, -10.06, 1.20),
        (1.34, -9.92, 1.72),
        (1.28, -8.58, 3.12),
        (1.16, -8.04, 3.54),
        (0.92, -7.72, 3.75),
        (0.48, -7.56, 3.87),
        (0.0, -7.52, 3.89),
    ]
    nose_shoulder = [
        (0.0, -8.85, 0.79),
        (1.36, -8.85, 0.80),
        (1.50, -8.85, 0.98),
        (1.54, -8.85, 1.14),
        (1.56, -8.85, 1.84),
        (1.52, -8.12, 3.16),
        (1.40, -7.76, 3.57),
        (1.14, -7.52, 3.76),
        (0.58, -7.42, 3.88),
        (0.0, -7.38, 3.90),
    ]

    shell = make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [nose_tip, nose_mid, nose_shoulder, body_station(-6.90), body_station(10.62)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    # Exact sloped aerodynamic nose windshield plane from (Y=-10.58, Z=1.56) -> (Y=-8.85, Z=3.06) -> (Y=-8.20, Z=3.50)
    def y_aero(z: float) -> float:
        if z <= 1.56:
            return -10.80 + 0.22 * max(0.0, (z - 1.24) / 0.32)
        if z <= 3.06:
            return -10.58 + (1.73 / 1.50) * (z - 1.56)
        return -8.85 + (0.65 / 0.44) * (z - 3.06)

    # Continuous sleek black aerodynamic visor mask
    mask_profile = [
        (y_aero(1.60) - 0.025, 1.60),
        (y_aero(1.60) + 0.140, 1.60),
        (y_aero(3.06) + 0.140, 3.06),
        (y_aero(3.38) + 0.140, 3.38),
        (y_aero(3.38) - 0.025, 3.38),
        (y_aero(3.06) - 0.025, 3.06),
    ]
    make_custom_prism(f"SM_{prefix}_FrontMask", mask_profile, -0.84, 0.84, col, mats["dark"], parent=root)

    # Swept panoramic aerodynamic windshield glass
    wind_profile = [
        (y_aero(1.68) - 0.040, 1.68),
        (y_aero(1.68) - 0.005, 1.68),
        (y_aero(3.02) - 0.005, 3.02),
        (y_aero(3.02) - 0.040, 3.02),
    ]
    make_custom_prism(f"SM_{prefix}_Windshield", wind_profile, -0.76, 0.76, col, mats["glass"], parent=root)

    # LED Destination Display integrated in top windshield brow
    led_profile = [
        (y_aero(3.10) - 0.040, 3.10),
        (y_aero(3.10) - 0.005, 3.10),
        (y_aero(3.30) - 0.005, 3.30),
        (y_aero(3.30) - 0.040, 3.30),
    ]
    make_custom_prism(f"SM_{prefix}_DestLED", led_profile, -0.58, 0.58, col, mats["warn"], parent=root)

    # Nose tip dark aerodynamic splitter chin & contoured red/orange nose band
    make_box(f"SM_{prefix}_NoseConeFairing", (0.0, -10.48, 0.88), (1.16, 0.44, 0.28), col, mats["dark"], parent=root, bevel=0.04)
    make_box(f"SM_{prefix}_NoseRedAccent", (0.0, -10.74, 1.42), (1.08, 0.18, 0.12), col, mats["accent"], parent=root, bevel=0.025)
    make_box(f"SM_{prefix}_NoseOrangeAccent", (0.0, -10.77, 1.28), (1.06, 0.18, 0.095), col, mats["orange"], parent=root, bevel=0.025)

    for side_tag, sign in [("L", -1.0), ("R", 1.0)]:
        # Swept-back LED headlight blades flanking the nose tip (clearly visible on front face)
        yaw_hl = sign * math.radians(-22.0)
        make_box(
            f"SM_{prefix}_HeadlightBlade{side_tag}",
            (sign * 0.78, -10.56, 1.38),
            (0.32, 0.22, 0.17),
            col,
            mats["dark"],
            parent=root,
            bevel=0.015,
            rot=(0.0, 0.0, yaw_hl),
        )
        make_box(
            f"SM_{prefix}_HeadlightLED{side_tag}",
            (sign * 0.74, -10.65, 1.38),
            (0.20, 0.08, 0.095),
            col,
            mats["headlight"],
            parent=root,
            rot=(0.0, 0.0, yaw_hl),
        )
        make_box(
            f"SM_{prefix}_TailMarker{side_tag}",
            (sign * 0.90, -10.58, 1.38),
            (0.11, 0.08, 0.085),
            col,
            mats["lensRed"],
            parent=root,
            rot=(0.0, 0.0, yaw_hl),
        )

        # Swept red + orange dynamic cheek stripes hugging the exact tapered nose flanks
        pts_cheek = [(0.94, -10.22), (1.33, -9.84), (1.55, -8.85), (1.60, -6.90)]
        for mat_key, z0, z1 in [("accent", 1.68, 1.87), ("orange", 1.56, 1.68)]:
            verts_c: list[tuple[float, float, float]] = []
            faces_c: list[tuple[int, ...]] = []
            for xh, yy in pts_cheek:
                verts_c.extend([
                    (sign * (xh - 0.12), yy, z0),
                    (sign * (xh + 0.018), yy, z0),
                    (sign * (xh + 0.018), yy, z1),
                    (sign * (xh - 0.12), yy, z1),
                ])
            for k in range(len(pts_cheek) - 1):
                a, b = k * 4, (k + 1) * 4
                for i in range(4):
                    ni = (i + 1) % 4
                    faces_c.append((a + i, a + ni, b + ni, b + i))
            faces_c.append((0, 3, 2, 1))
            e = (len(pts_cheek) - 1) * 4
            faces_c.append((e, e + 1, e + 2, e + 3))
            m_c = bpy.data.meshes.new(f"SM_{prefix}_Cheek_{mat_key}_{side_tag}_Mesh")
            m_c.from_pydata(verts_c, [], faces_c)
            m_c.update()
            o_c = bpy.data.objects.new(f"SM_{prefix}_Cheek_{mat_key}_{side_tag}", m_c)
            col.objects.link(o_c)
            finalize_mesh_obj(o_c, col, mats[mat_key], parent=root)

        # Cab side visor window tucked flush onto the cab shoulder (Y = -7.65, X = ±1.55)
        yaw_cab = sign * math.radians(-5.5)
        make_box(
            f"SM_{prefix}_CabSideWin{side_tag}",
            (sign * 1.545, -7.65, 2.48),
            (0.036, 0.88, 0.88),
            col,
            mats["dark"],
            parent=root,
            rot=(0.0, 0.0, yaw_cab),
        )
        make_box(
            f"SM_{prefix}_CabSideGlass{side_tag}",
            (sign * 1.555, -7.65, 2.48),
            (0.024, 0.78, 0.78),
            col,
            mats["glass"],
            parent=root,
            rot=(0.0, 0.0, yaw_cab),
        )

    # Saloon side stripes, 3 double-leaf doors, and large RRTS seated passenger windows
    add_rrts_livery_stripes(prefix, -6.90, 10.62, col, mats, root)

    cab_door_ys = [-4.90, 1.30, 7.50]  # 3 doors per side (6.2 m bay pitch)
    for i, dy in enumerate(cab_door_ys, start=1):
        add_animated_door_pair(prefix, i, dy, col, mats, root, door_pivots)

    cab_windows = [(-6.35, 1.25), (-1.80, 4.30), (4.40, 4.30), (9.45, 1.95)]
    for i, (wy, ww) in enumerate(cab_windows, start=1):
        add_side_window_band(prefix, i, wy, ww, col, mats, root)

    add_aerodynamic_roof_fairings(prefix, -6.40, 10.20, col, mats, root)
    add_gangway_bellows(prefix, "Rear", 10.62, col, mats, root)
    add_bogie(prefix + "_Front", -BOGIE_Y, col, mats, root)
    add_bogie(prefix + "_Rear", BOGIE_Y, col, mats, root)
    add_underframe_skirt(prefix, -4.60, 4.60, col, mats, root)

    return root, door_pivots


def build_middle_car(
    prefix: str,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    with_pantograph: bool = True,
) -> tuple[bpy.types.Object, list[tuple[bpy.types.Object, float, float]]]:
    """Build 21.60 m Namo Bharat RRTS Intermediate Coach (3 doors/side + roof pantograph)."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)
    door_pivots: list[tuple[bpy.types.Object, float, float]] = []

    def body_station(y: float) -> list[tuple[float, float, float]]:
        return [
            (0.0, y, 0.80),
            (1.42, y, 0.80),
            (1.54, y, 0.98),
            (1.58, y, 1.14),
            (1.60, y, 1.88),
            (1.58, y, 3.18),
            (1.46, y, 3.58),
            (1.18, y, 3.77),
            (0.62, y, 3.88),
            (0.0, y, 3.90),
        ]

    half_body = 10.62  # gangways extend to +-10.80 m -> exact 21.60 m (carLength - 0.4)
    shell = make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [body_station(-half_body), body_station(half_body)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    add_rrts_livery_stripes(prefix, -half_body, half_body, col, mats, root)

    mid_door_ys = [-6.60, 0.0, 6.60]  # 3 wide doors symmetrically spaced
    for i, dy in enumerate(mid_door_ys, start=1):
        add_animated_door_pair(prefix, i, dy, col, mats, root, door_pivots)

    mid_windows = [(-9.10, 2.50), (-3.30, 4.70), (3.30, 4.70), (9.10, 2.50)]
    for i, (wy, ww) in enumerate(mid_windows, start=1):
        add_side_window_band(prefix, i, wy, ww, col, mats, root)

    add_aerodynamic_roof_fairings(prefix, -9.80, 4.60, col, mats, root)
    if with_pantograph:
        add_pantograph(prefix, 7.20, col, mats, root)

    add_gangway_bellows(prefix, "Front", -10.62, col, mats, root)
    add_gangway_bellows(prefix, "Rear", 10.62, col, mats, root)
    add_bogie(prefix + "_Front", -BOGIE_Y, col, mats, root)
    add_bogie(prefix + "_Rear", BOGIE_Y, col, mats, root)
    add_underframe_skirt(prefix, -4.60, 4.60, col, mats, root)

    return root, door_pivots


def animate_car(prefix: str, door_pivots: list[tuple[bpy.types.Object, float, float]]) -> None:
    for idx, (pivot, side_sign, leaf_sign) in enumerate(door_pivots):
        base = pivot.location.copy()
        plug_dx = side_sign * 0.05
        slide_dy = leaf_sign * 0.62
        poses = [
            (1, (0.0, 0.0)),
            (10, (0.0, 0.0)),
            (16, (plug_dx, 0.0)),
            (28, (plug_dx, slide_dy)),
            (46, (plug_dx, slide_dy)),
            (58, (plug_dx, 0.0)),
            (64, (0.0, 0.0)),
            (73, (0.0, 0.0)),
        ]
        for f, (dx, dy) in poses:
            pivot.location = (base.x + dx, base.y + dy, base.z)
            pivot.keyframe_insert(data_path="location", frame=f)
        setup_nla_action(pivot, f"AN_{prefix}_DoorSlide_{idx}", "DoorCycle")


def build_track_and_platform_stage(col: bpy.types.Collection, mats: dict[str, bpy.types.Material]) -> None:
    concrete = make_material("MAT_Stage_ConcreteDeck", (0.78, 0.76, 0.72), metallic=0.0, roughness=0.82)
    ballast = make_material("MAT_Stage_TrackBed", (0.58, 0.54, 0.48), metallic=0.0, roughness=0.90)
    sleeper_mat = make_material("MAT_Stage_Sleeper", (0.45, 0.43, 0.40), metallic=0.0, roughness=0.85)
    tactile_mat = make_material("MAT_Stage_TactileYellow", (0.89, 0.70, 0.11), metallic=0.0, roughness=0.55)
    floor_mat = make_material("MAT_Stage_Backdrop", (0.14, 0.19, 0.24), metallic=0.0, roughness=0.85)

    make_box("SM_Stage_Ground", (0.0, 0.0, -3.5), (220.0, 220.0, 0.4), col, floor_mat)
    make_box("SM_Stage_ViaductDeck", (2.2, 0.0, -0.58), (11.5, 96.0, 0.48), col, concrete)
    make_box("SM_Stage_ViaductGirder", (2.2, 0.0, -1.55), (5.6, 96.0, 1.50), col, concrete)
    make_box("SM_Stage_TrackPlinth", (0.0, 0.0, -0.26), (2.9, 96.0, 0.16), col, ballast)
    make_box("SM_Stage_ParapetL", (-3.45, 0.0, 0.25), (0.28, 96.0, 1.20), col, concrete)

    for side_tag, rx in [("L", -HALF_GAUGE), ("R", HALF_GAUGE)]:
        make_box(f"SM_Stage_RailHead{side_tag}", (rx, 0.0, -0.055), (0.075, 96.0, 0.11), col, mats["steel"])
        make_box(f"SM_Stage_RailFoot{side_tag}", (rx, 0.0, -0.13), (0.14, 96.0, 0.04), col, mats["dark"])

    for idx, sy in enumerate([-45.0 + i * 0.75 for i in range(120)]):
        make_box(f"SM_Stage_Sleeper{idx}", (0.0, sy, -0.175), (2.45, 0.24, 0.09), col, sleeper_mat)

    make_box("SM_Stage_PlatformSlab", (4.50, 0.0, 0.52), (5.40, 92.0, 1.16), col, concrete)
    make_box("SM_Stage_TactileStrip", (2.06, 0.0, 1.105), (0.34, 92.0, 0.02), col, tactile_mat)


def setup_lighting_and_cameras(
    lights_col: bpy.types.Collection,
    cams_col: bpy.types.Collection,
    scene: bpy.types.Scene,
) -> dict[str, bpy.types.Object]:
    world = bpy.data.worlds.new("World_NamoBharatStudio")
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.76, 0.85, 0.91, 1.0)
    bg.inputs["Strength"].default_value = 0.85
    scene.world = world

    def point_at(obj: bpy.types.Object, target: tuple[float, float, float]) -> None:
        obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()

    sun_data = bpy.data.lights.new("LGT_Sun_Key", "SUN")
    sun_data.energy = 3.6
    sun_data.angle = math.radians(2.2)
    sun_data.color = (1.0, 0.96, 0.90)
    sun = bpy.data.objects.new("LGT_Sun_Key", sun_data)
    lights_col.objects.link(sun)
    sun.location = (-28.0, -35.0, 42.0)
    point_at(sun, (0.0, -5.0, 2.0))

    for name, loc, energy, size, color in [
        ("LGT_Fill_Sky", (26.0, -24.0, 18.0), 1200.0, 16.0, (0.72, 0.86, 1.0)),
        ("LGT_Rim_Back", (-18.0, 28.0, 16.0), 1800.0, 12.0, (0.95, 0.98, 1.0)),
    ]:
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.shape = "DISK"
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lights_col.objects.link(lo)
        lo.location = loc
        point_at(lo, (0.0, 0.0, 2.0))

    cams: dict[str, bpy.types.Object] = {}
    cam_specs = {
        "hero": ("CAM_RRTS_Hero3Q", (-17.5, -44.0, 6.2), (0.2, -18.5, 2.0), 42.0),
        "front": ("CAM_RRTS_FrontNose", (-4.6, -41.5, 2.4), (0.0, -31.5, 1.8), 48.0),
        "doors": ("CAM_RRTS_DoorsOpen", (-8.5, -23.5, 2.3), (-1.5, -20.5, 2.1), 42.0),
    }
    for key, (cname, loc, target, lens) in cam_specs.items():
        cd = bpy.data.cameras.new(cname)
        cd.lens = lens
        cd.clip_start = 0.1
        cd.clip_end = 500.0
        cam = bpy.data.objects.new(cname, cd)
        cams_col.objects.link(cam)
        cam.location = loc
        point_at(cam, target)
        cams[key] = cam

    scene.camera = cams["hero"]
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = FRAME_END
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "AgX"
    scene.frame_set(1)
    return cams


def run_geometry_qa(collections: list[bpy.types.Collection]) -> dict:
    dg = bpy.context.evaluated_depsgraph_get()
    rows = []
    for col in collections:
        for obj in col.all_objects:
            if obj.type != "MESH":
                continue
            ev = obj.evaluated_get(dg)
            mesh = ev.to_mesh()
            mesh.calc_loop_triangles()
            bm = bmesh.new()
            bm.from_mesh(mesh)
            nonmanifold = sum(1 for e in bm.edges if not e.is_manifold)
            loose = sum(1 for v in bm.verts if not v.link_edges)
            dups = len(bmesh.ops.find_doubles(bm, verts=bm.verts, dist=1e-7)["targetmap"])
            tris = len(mesh.loop_triangles)
            bm.free()
            ev.to_mesh_clear()

            assert nonmanifold == 0, f"{obj.name} has {nonmanifold} non-manifold edges"
            assert loose == 0, f"{obj.name} has {loose} loose vertices"
            assert dups == 0, f"{obj.name} has {dups} duplicate vertices"
            assert len(obj.data.uv_layers) >= 1, f"{obj.name} missing UV layer"
            assert all(abs(v - 1.0) < 1e-6 for v in obj.scale), f"{obj.name} unapplied scale: {list(obj.scale)}"
            rows.append(
                {
                    "name": obj.name,
                    "collection": col.name,
                    "triangles": tris,
                    "materials": [m.name for m in obj.data.materials],
                }
            )
    return {
        "verdict": "PASS",
        "mesh_objects": len(rows),
        "total_triangles": sum(r["triangles"] for r in rows),
        "per_collection_triangles": {
            col.name: sum(r["triangles"] for r in rows if r["collection"] == col.name)
            for col in collections
        },
        "materials": sorted({m for r in rows for m in r["materials"]}),
        "topology_valid": True,
        "scale_applied": True,
        "uv_present": True,
    }


def export_collection_glb(col: bpy.types.Collection, filepath: Path, with_animations: bool) -> dict:
    for o in list(bpy.context.selected_objects):
        o.select_set(False)
    for o in col.all_objects:
        o.select_set(True)
    roots = [o for o in col.all_objects if o.name.endswith("_Root")]
    if roots:
        bpy.context.view_layer.objects.active = roots[0]

    bpy.ops.export_scene.gltf(
        filepath=str(filepath),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_apply=True,
        export_animations=with_animations,
        export_force_sampling=with_animations,
        export_frame_range=with_animations,
        export_animation_mode="NLA_TRACKS",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
    raw = filepath.read_bytes()
    chunk_len, _ = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + chunk_len])
    tris = sum(
        gltf["accessors"][prim["indices"]]["count"] // 3
        for mesh in gltf["meshes"]
        for prim in mesh["primitives"]
    )
    return {
        "file": str(filepath.relative_to(ROOT)),
        "bytes": filepath.stat().st_size,
        "nodes": len(gltf["nodes"]),
        "meshes": len(gltf["meshes"]),
        "materials": len(gltf.get("materials", [])),
        "animations": len(gltf.get("animations", [])),
        "triangles": tris,
    }


def main() -> None:
    scene = reset_to_clean_scene()
    mats = build_materials()

    col_trainset = make_collection("COL_RRTS_Trainset")
    col_cab = make_collection("COL_RRTS_CabFront", col_trainset)
    col_mid = make_collection("COL_RRTS_Middle", col_trainset)
    col_rear = make_collection("COL_RRTS_CabRear", col_trainset)
    col_stage = make_collection("COL_RRTS_Stage")
    col_lights = make_collection("COL_RRTS_Lights")
    col_cams = make_collection("COL_RRTS_Cameras")

    cab_root, cab_doors = build_cab_car("RRTS_CabF", col_cab, mats)
    mid_root, mid_doors = build_middle_car("RRTS_Mid1", col_mid, mats, with_pantograph=True)
    rear_root, rear_doors = build_cab_car("RRTS_CabR", col_rear, mats)

    bpy.context.view_layer.update()
    qa_report = run_geometry_qa([col_cab, col_mid, col_rear])
    assert qa_report["per_collection_triangles"]["COL_RRTS_CabFront"] < 10_000
    assert qa_report["per_collection_triangles"]["COL_RRTS_Middle"] < 10_000

    cab_runtime = export_collection_glb(col_cab, PUBLIC_RRTS / "rrts-cab.glb", with_animations=False)
    mid_runtime = export_collection_glb(col_mid, PUBLIC_RRTS / "rrts-middle.glb", with_animations=False)

    animate_car("RRTS_CabF", cab_doors)
    animate_car("RRTS_Mid1", mid_doors)
    animate_car("RRTS_CabR", rear_doors)
    cab_root.location = (0.0, -COUPLED_PITCH, 0.0)
    mid_root.location = (0.0, 0.0, 0.0)
    rear_root.location = (0.0, COUPLED_PITCH, 0.0)
    rear_root.rotation_euler = (0.0, 0.0, math.pi)
    bpy.context.view_layer.update()

    trainset_export = export_collection_glb(col_trainset, OUT_DIR / "namo-bharat-trainset.glb", with_animations=True)

    (QA_DIR / "namo-bharat-qa.json").write_text(json.dumps(qa_report, indent=2) + "\n", encoding="utf8")
    (QA_DIR / "namo-bharat-export.json").write_text(
        json.dumps({"exports": [cab_runtime, mid_runtime, trainset_export]}, indent=2) + "\n",
        encoding="utf8",
    )

    build_track_and_platform_stage(col_stage, mats)
    cams = setup_lighting_and_cameras(col_lights, col_cams, scene)
    bpy.data.libraries.write(str(OUT_DIR / "namo-bharat.blend"), {scene}, fake_user=True, compress=True)

    for cam_key, frame, filename in [
        ("hero", 1, "rrts-hero-3quarter.png"),
        ("front", 1, "rrts-front-nose.png"),
        ("doors", 36, "rrts-doors-open.png"),
    ]:
        scene.camera = cams[cam_key]
        scene.frame_set(frame)
        scene.render.filepath = str(RENDER_DIR / filename)
        bpy.ops.render.render(write_still=True, scene=scene.name)

    print("NAMO_BHARAT_RRTS_COMPLETE")
    print(json.dumps({"qa": qa_report, "exports": [cab_runtime, mid_runtime, trainset_export]}, indent=2))


if __name__ == "__main__":
    main()
