"""Procedural Blender 5.3.0 generator for the Indian Metro (DMRC flat-front RS-style) fleet.

Researched DMRC broad-gauge rolling stock (Hyundai Rotem RS1 / Bombardier Movia):
- Flat-front & flat-back double-ended cab profile (upright ~5 deg windshield mask,
  rounded vertical corner pillars, crisp horizontal line-color livery bands).
- Dimensions: 3.20 m body width, 3.86 m body roof apex (4.14 m w/ HVAC, 4.58 m w/ pantograph),
  21.20 m car length (-10.60 .. +10.60 m, matching 21.60 m formation pitch w/ 0.40 m gap).
- Axis convention: Blender Z-up, -Y forward nose (exports to glTF +Y up, +Z forward nose),
  wheel treads resting cleanly at Z = 0.000 m (rail head level) with no protrusion below Z = 0.
- Material slot names compatible with `src/components/scene3d/trainFleet.ts`:
  `shell`, `accent` (dynamically recolored per metro line), `dark`, `glass`, `rubber`,
  `warn`, `lensRed`, `headlight`, `steel`, `trimWhite`.

Outputs:
  - `public/models/dmrc/dmrc-cab.glb` & `dmrc-middle.glb` (runtime Three.js fleet, < 6k tris/car)
  - `assets/trains/indian-metro.blend` (editable studio scene w/ 3-car rake & viaduct)
  - `assets/trains/indian-metro-trainset.glb` (animated 3-car showcase rake)
  - `assets/trains/qa/*` & `assets/trains/renders/*.png`

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/model-indian-metro.py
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
PUBLIC_DMRC = ROOT / "public" / "models" / "dmrc"
QA_DIR = OUT_DIR / "qa"
RENDER_DIR = OUT_DIR / "renders"
for d in (OUT_DIR, PUBLIC_DMRC, QA_DIR, RENDER_DIR):
    d.mkdir(parents=True, exist_ok=True)

SCENE_NAME = "IndianMetro_FlatFront_DMRC"

# Real DMRC broad-gauge nominal dimensions (metres)
CAR_WIDTH = 3.20
CAR_LENGTH = 21.20  # -10.60 .. +10.60 m (fits 21.60 m coupled pitch)
COUPLED_PITCH = 21.60
HALF_GAUGE = 0.75  # aligns with STRUCTURE.railHalfGauge in src/constants/scene.ts
WHEEL_RADIUS = 0.42
WHEEL_WIDTH = 0.135
BOGIE_Y = 7.00
AXLE_OFFSET = 1.15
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
    """Build a watertight lofted solid from symmetric cross-section half-profiles."""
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
    """Use trainFleet.ts material slot names directly (`shell`, `accent`, `dark`, `glass`, etc.)."""
    return {
        "shell": make_material("shell", (0.78, 0.81, 0.84), metallic=0.80, roughness=0.30),
        "accent": make_material("accent", (0.85, 0.11, 0.13), metallic=0.08, roughness=0.32),
        "trimWhite": make_material("trimWhite", (0.94, 0.95, 0.96), metallic=0.04, roughness=0.35),
        "dark": make_material("dark", (0.09, 0.10, 0.12), metallic=0.40, roughness=0.52),
        "steel": make_material("steel", (0.48, 0.51, 0.54), metallic=0.85, roughness=0.30),
        "rubber": make_material("rubber", (0.04, 0.042, 0.046), metallic=0.0, roughness=0.85),
        "glass": make_material("glass", (0.04, 0.075, 0.10), metallic=0.15, roughness=0.08),
        "headlight": make_material(
            "headlight",
            (0.99, 0.97, 0.90),
            metallic=0.0,
            roughness=0.15,
            emission=(1.0, 0.96, 0.85),
            emission_strength=4.0,
        ),
        "lensRed": make_material(
            "lensRed",
            (0.92, 0.08, 0.08),
            metallic=0.0,
            roughness=0.20,
            emission=(0.95, 0.08, 0.06),
            emission_strength=2.2,
        ),
        "warn": make_material(
            "warn",
            (0.98, 0.62, 0.10),
            metallic=0.0,
            roughness=0.25,
            emission=(1.0, 0.56, 0.08),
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
    """Compact low-poly bogie with wheel treads resting cleanly at Z = 0.000 m."""
    for side_tag, sx in [("L", -0.96), ("R", 0.96)]:
        make_box(
            f"SM_{prefix}_BogieSide{side_tag}",
            (sx, y_center, 0.45),
            (0.15, 2.75, 0.28),
            col,
            mats["dark"],
            parent=parent,
        )
    make_box(
        f"SM_{prefix}_BogieBolster",
        (0.0, y_center, 0.66),
        (2.02, 0.60, 0.22),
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
        # 16-segment cylinder rotated pi/2 puts vertices at exact Z = 0.000 m!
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
                0.27,
                0.055,
                col,
                mats["dark"],
                parent=parent,
                vertices=12,
                rot=(0.0, math.pi / 2.0, 0.0),
            )


def add_underframe_equipment(
    prefix: str,
    y_min: float,
    y_max: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    y_mid = 0.5 * (y_min + y_max)
    make_box(
        f"SM_{prefix}_UnderframeFrame",
        (0.0, y_mid, 0.88),
        (2.36, y_max - y_min, 0.22),
        col,
        mats["dark"],
        parent=parent,
    )
    for idx, (ay, sx, size) in enumerate(
        [
            (y_mid - 2.3, -0.92, (0.76, 2.25, 0.42)),
            (y_mid + 2.3, -0.92, (0.76, 2.05, 0.42)),
            (y_mid - 2.1, 0.92, (0.74, 2.30, 0.42)),
            (y_mid + 2.2, 0.92, (0.74, 1.95, 0.42)),
        ],
        start=1,
    ):
        make_box(
            f"SM_{prefix}_EquipBox{idx}",
            (sx, ay, 0.66),
            size,
            col,
            mats["dark"],
            parent=parent,
        )
    for idx, rx in enumerate([-0.26, 0.26], start=1):
        make_cylinder(
            f"SM_{prefix}_AirTank{idx}",
            (rx, y_mid, 0.62),
            0.17,
            2.10,
            col,
            mats["steel"],
            parent=parent,
            vertices=12,
            rot=(math.pi / 2.0, 0.0, 0.0),
        )


def add_hvac_pod(
    name: str,
    y_center: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    make_box(
        name + "_Body",
        (0.0, y_center, 3.98),
        (1.86, 3.10, 0.28),
        col,
        mats["shell"],
        parent=parent,
        bevel=0.035,
    )
    for side_tag, sx in [("L", -0.92), ("R", 0.92)]:
        make_box(
            name + f"_Grille{side_tag}",
            (sx, y_center, 3.98),
            (0.04, 2.55, 0.14),
            col,
            mats["dark"],
            parent=parent,
        )
    for idx, dy in enumerate([-0.82, 0.82], start=1):
        make_cylinder(
            name + f"_Fan{idx}",
            (0.0, y_center + dy, 4.125),
            0.33,
            0.028,
            col,
            mats["dark"],
            parent=parent,
            vertices=14,
        )


def add_animated_door_pair(
    prefix: str,
    door_idx: int,
    y_center: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
    door_pivots: list[tuple[bpy.types.Object, float, float]],
) -> None:
    for side_tag, side_sign in [("L", -1.0), ("R", 1.0)]:
        make_box(
            f"SM_{prefix}_DoorFrame{door_idx}{side_tag}",
            (side_sign * 1.592, y_center, 2.11),
            (0.032, 1.42, 1.98),
            col,
            mats["rubber"],
            parent=parent,
        )
        for leaf_tag, leaf_sign in [("F", -1.0), ("B", 1.0)]:
            leaf_y = y_center + leaf_sign * 0.325
            pivot = bpy.data.objects.new(f"EMPTY_{prefix}_Door{door_idx}{side_tag}{leaf_tag}", None)
            col.objects.link(pivot)
            pivot.location = (side_sign * 1.602, leaf_y, 2.11)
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
                (side_sign * 1.604, leaf_y, 2.11),
                (0.034, 0.63, 1.91),
                col,
                mats["shell"],
                parent=pivot,
            )
            make_box(
                f"SM_{prefix}_DoorStripe{door_idx}{side_tag}{leaf_tag}",
                (side_sign * 1.612, leaf_y, 1.72),
                (0.024, 0.625, 0.28),
                col,
                mats["accent"],
                parent=pivot,
            )
            make_box(
                f"SM_{prefix}_DoorGlass{door_idx}{side_tag}{leaf_tag}",
                (side_sign * 1.614, leaf_y, 2.52),
                (0.024, 0.36, 0.88),
                col,
                mats["glass"],
                parent=pivot,
            )


def add_side_window(
    prefix: str,
    win_idx: int,
    y_center: float,
    width: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    for side_tag, side_sign in [("L", -1.0), ("R", 1.0)]:
        make_box(
            f"SM_{prefix}_WinFrame{win_idx}{side_tag}",
            (side_sign * 1.592, y_center, 2.54),
            (0.034, width, 1.06),
            col,
            mats["dark"],
            parent=parent,
        )
        make_box(
            f"SM_{prefix}_WinGlass{win_idx}{side_tag}",
            (side_sign * 1.600, y_center, 2.54),
            (0.024, width - 0.08, 0.96),
            col,
            mats["glass"],
            parent=parent,
        )


def add_body_stripes_and_ribs(
    prefix: str,
    y_front: float,
    y_rear: float,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    parent: bpy.types.Object,
) -> None:
    length = y_rear - y_front
    y_mid = 0.5 * (y_front + y_rear)
    for side_tag, side_sign in [("L", -1.0), ("R", 1.0)]:
        # Primary line-color belt stripe (dynamically recolored per metro line)
        make_box(
            f"SM_{prefix}_BodyStripe{side_tag}",
            (side_sign * 1.595, y_mid, 1.72),
            (0.032, length, 0.28),
            col,
            mats["accent"],
            parent=parent,
        )
        # Upper cantrail line-color band (makes line colors pop from aerial 3D camera too)
        make_box(
            f"SM_{prefix}_CantrailStripe{side_tag}",
            (side_sign * 1.535, y_mid, 3.33),
            (0.036, length, 0.16),
            col,
            mats["accent"],
            parent=parent,
        )
        # White accent pinstripe
        make_box(
            f"SM_{prefix}_BodyWhiteTrim{side_tag}",
            (side_sign * 1.595, y_mid, 1.88),
            (0.028, length, 0.045),
            col,
            mats["trimWhite"],
            parent=parent,
        )
        # Lower stainless steel corrugation ribs
        for rib_idx, rz in enumerate([1.24, 1.36, 1.48], start=1):
            make_box(
                f"SM_{prefix}_Rib{rib_idx}{side_tag}",
                (side_sign * 1.590, y_mid, rz),
                (0.022, length, 0.032),
                col,
                mats["steel"],
                parent=parent,
            )
        # Lower side skirt trim
        make_box(
            f"SM_{prefix}_LowerSkirt{side_tag}",
            (side_sign * 1.56, y_mid, 0.99),
            (0.042, length, 0.16),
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
    make_box(
        f"SM_{prefix}_Gangway{end_tag}",
        (0.0, y_pos, 2.24),
        (1.94, 0.36, 2.15),
        col,
        mats["rubber"],
        parent=parent,
    )
    make_box(
        f"SM_{prefix}_GangwayFrame{end_tag}",
        (0.0, y_pos, 2.24),
        (2.02, 0.09, 2.22),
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
    make_box(
        f"SM_{prefix}_PantoPad",
        (0.0, y_center, 3.86),
        (1.56, 1.80, 0.075),
        col,
        mats["dark"],
        parent=parent,
    )
    for ix, iy in [(-0.54, -0.60), (0.54, -0.60), (-0.54, 0.60), (0.54, 0.60)]:
        tag = f"{ix:.1f}_{iy:.1f}".replace("-", "m").replace(".", "p")
        make_cylinder(
            f"SM_{prefix}_PantoInsulator_{tag}",
            (ix, y_center + iy, 3.96),
            0.07,
            0.15,
            col,
            mats["trimWhite"],
            parent=parent,
            vertices=10,
        )
    make_box(
        f"SM_{prefix}_PantoBase",
        (0.0, y_center, 4.05),
        (1.20, 1.34, 0.065),
        col,
        mats["accent"],
        parent=parent,
    )

    def add_strut(name: str, p0: Vector, p1: Vector, wx: float, tz: float, mat: bpy.types.Material) -> None:
        mid = (p0 + p1) * 0.5
        delta = p1 - p0
        rot_e = delta.to_track_quat("Y", "Z").to_euler()
        make_box(name, (mid.x, mid.y, mid.z), (wx, delta.length, tz), col, mat, parent=parent, rot=tuple(rot_e))

    p_base = Vector((0.0, y_center + 0.42, 4.09))
    p_knee = Vector((0.0, y_center - 0.52, 4.38))
    add_strut(f"SM_{prefix}_PantoLowerArm", p_base, p_knee, 0.085, 0.065, mats["accent"])
    make_cylinder(
        f"SM_{prefix}_PantoKneeJoint",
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
            Vector((sx, y_center + 0.32, 4.58)),
            0.042,
            0.045,
            mats["steel"],
        )
    make_box(
        f"SM_{prefix}_PantoBowFrame",
        (0.0, y_center + 0.34, 4.59),
        (1.34, 0.32, 0.042),
        col,
        mats["steel"],
        parent=parent,
    )
    for idx, dy in enumerate([-0.08, 0.08], start=1):
        make_box(
            f"SM_{prefix}_PantoContactStrip{idx}",
            (0.0, y_center + 0.34 + dy, 4.62),
            (1.14, 0.055, 0.03),
            col,
            mats["warn"],
            parent=parent,
        )


def build_cab_car(
    prefix: str,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> tuple[bpy.types.Object, list[tuple[bpy.types.Object, float, float]]]:
    """Build a 21.20 m flat-front Delhi Metro Cab Car (-Y nose -> glTF +Z)."""
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)
    door_pivots: list[tuple[bpy.types.Object, float, float]] = []

    def body_station(y: float) -> list[tuple[float, float, float]]:
        return [
            (0.0, y, 0.80),
            (1.42, y, 0.80),
            (1.54, y, 0.98),
            (1.58, y, 1.12),
            (1.60, y, 1.85),
            (1.58, y, 3.16),
            (1.46, y, 3.56),
            (1.18, y, 3.74),
            (0.62, y, 3.84),
            (0.0, y, 3.86),
        ]

    # Classic DMRC Hyundai Rotem / Bombardier Movia FLAT-FRONT cab:
    # Vertical lower fascia at Y = -10.42 m, gentle ~5.5 deg upper windshield rake,
    # crisp rounded corner pillars (X narrowing slightly from 1.60 -> 1.38 m).
    front_face = [
        (0.0, -10.42, 0.80),
        (1.24, -10.40, 0.80),
        (1.34, -10.42, 0.98),
        (1.38, -10.42, 1.12),
        (1.40, -10.42, 1.86),
        (1.36, -10.28, 3.16),
        (1.24, -10.16, 3.54),
        (1.00, -10.02, 3.73),
        (0.52, -9.96, 3.84),
        (0.0, -9.94, 3.86),
    ]
    front_corner = [
        (0.0, -10.15, 0.80),
        (1.39, -10.15, 0.80),
        (1.51, -10.15, 0.98),
        (1.55, -10.15, 1.12),
        (1.57, -10.15, 1.85),
        (1.54, -10.08, 3.16),
        (1.42, -10.00, 3.55),
        (1.15, -9.90, 3.74),
        (0.60, -9.86, 3.84),
        (0.0, -9.84, 3.86),
    ]

    shell = make_loft_solid(
        f"SM_{prefix}_BodyShell",
        [front_face, front_corner, body_station(-9.75), body_station(10.42)],
        col,
        mats["shell"],
        parent=root,
        smooth=True,
    )
    wn = shell.modifiers.new("WeightedNormal_Crisp", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"

    # Exact flat-front mask slope: (Y=-10.42, Z=1.86) to (Y=-10.28, Z=3.16), then to (Y=-10.16, Z=3.54)
    def y_front(z: float) -> float:
        if z <= 1.86:
            return -10.42
        if z <= 3.16:
            return -10.42 + (0.14 / 1.30) * (z - 1.86)
        return -10.28 + (0.12 / 0.38) * (z - 3.16)

    # Gloss-black upright flat-front windshield mask
    mask_profile = [
        (y_front(1.88) - 0.028, 1.88),
        (y_front(1.88) + 0.060, 1.88),
        (y_front(3.16) + 0.060, 3.16),
        (y_front(3.44) + 0.060, 3.44),
        (y_front(3.44) - 0.028, 3.44),
        (y_front(3.16) - 0.028, 3.16),
    ]
    make_custom_prism(f"SM_{prefix}_FrontMask", mask_profile, -1.18, 1.18, col, mats["dark"], parent=root)

    # Twin-pane panoramic front windshield
    windshield_profile = [
        (y_front(1.96) - 0.042, 1.96),
        (y_front(1.96) - 0.010, 1.96),
        (y_front(3.10) - 0.010, 3.10),
        (y_front(3.10) - 0.042, 3.10),
    ]
    make_custom_prism(f"SM_{prefix}_FrontWindshield", windshield_profile, -1.08, 1.08, col, mats["glass"], parent=root)

    # Central emergency-exit door mullion + twin wipers
    mullion_profile = [
        (y_front(1.94) - 0.052, 1.94),
        (y_front(1.94) - 0.020, 1.94),
        (y_front(3.12) - 0.020, 3.12),
        (y_front(3.12) - 0.052, 3.12),
    ]
    make_custom_prism(f"SM_{prefix}_WindshieldMullion", mullion_profile, -0.026, 0.026, col, mats["dark"], parent=root)
    for side_tag, wx, ang in [("L", -0.48, -7.0), ("R", 0.48, 7.0)]:
        make_box(
            f"SM_{prefix}_WiperArm{side_tag}",
            (wx, y_front(2.02) - 0.054, 2.02),
            (0.48, 0.028, 0.026),
            col,
            mats["dark"],
            parent=root,
            rot=(0.0, math.radians(ang), 0.0),
        )

    # Glowing Amber LED Destination Board centered in upper brow
    led_profile = [
        (y_front(3.18) - 0.040, 3.18),
        (y_front(3.18) - 0.010, 3.18),
        (y_front(3.37) - 0.010, 3.37),
        (y_front(3.37) - 0.040, 3.37),
    ]
    make_custom_prism(f"SM_{prefix}_DestinationLED", led_profile, -0.82, 0.82, col, mats["warn"], parent=root)

    # Upper brow line-color accent band across the flat cab header
    brow_profile = [
        (y_front(3.48) - 0.025, 3.48),
        (y_front(3.48) + 0.060, 3.48),
        (y_front(3.64) + 0.060, 3.64),
        (y_front(3.64) - 0.025, 3.64),
    ]
    make_custom_prism(f"SM_{prefix}_FrontBrowStripe", brow_profile, -1.18, 1.18, col, mats["accent"], parent=root)

    # Flat-front lower beltline livery wrap connecting seamlessly into the side stripes
    make_box(
        f"SM_{prefix}_FrontBeltStripe",
        (0.0, -10.422, 1.72),
        (2.76, 0.032, 0.28),
        col,
        mats["accent"],
        parent=root,
    )
    make_box(
        f"SM_{prefix}_FrontWhiteTrim",
        (0.0, -10.422, 1.88),
        (2.76, 0.028, 0.045),
        col,
        mats["trimWhite"],
        parent=root,
    )
    for side_tag, sign in [("L", -1.0), ("R", 1.0)]:
        # Wrap corners cleanly between X=1.38 @ Y=-10.435 and X=1.60 @ Y=-9.75
        pts = [(1.38, -10.435), (1.57, -10.15), (1.60, -9.75)]
        verts_c: list[tuple[float, float, float]] = []
        faces_c: list[tuple[int, ...]] = []
        for xh, yy in pts:
            verts_c.extend([
                (sign * (xh - 0.08), yy, 1.58),
                (sign * (xh + 0.015), yy, 1.58),
                (sign * (xh + 0.015), yy, 1.86),
                (sign * (xh - 0.08), yy, 1.86),
            ])
        for k in range(len(pts) - 1):
            a, b = k * 4, (k + 1) * 4
            for i in range(4):
                ni = (i + 1) % 4
                faces_c.append((a + i, a + ni, b + ni, b + i))
        faces_c.append((0, 3, 2, 1))
        faces_c.append((8, 9, 10, 11))
        m_c = bpy.data.meshes.new(f"SM_{prefix}_CornerStripe{side_tag}_Mesh")
        m_c.from_pydata(verts_c, [], faces_c)
        m_c.update()
        o_c = bpy.data.objects.new(f"SM_{prefix}_CornerStripe{side_tag}", m_c)
        col.objects.link(o_c)
        finalize_mesh_obj(o_c, col, mats["accent"], parent=root)

    # Headlights, red tail lights, DMRC circular emblem, lower skirt & Scharfenberg coupler
    for side_tag, sx in [("L", -0.96), ("R", 0.96)]:
        make_box(f"SM_{prefix}_LampPod{side_tag}", (sx, -10.42, 1.22), (0.40, 0.07, 0.20), col, mats["dark"], parent=root)
        make_cylinder(
            f"SM_{prefix}_Headlight{side_tag}",
            (sx - math.copysign(0.08, sx), -10.45, 1.22),
            0.065,
            0.035,
            col,
            mats["headlight"],
            parent=root,
            vertices=12,
            rot=(math.pi / 2.0, 0.0, 0.0),
        )
        make_cylinder(
            f"SM_{prefix}_TailLight{side_tag}",
            (sx + math.copysign(0.10, sx), -10.45, 1.22),
            0.044,
            0.035,
            col,
            mats["lensRed"],
            parent=root,
            vertices=12,
            rot=(math.pi / 2.0, 0.0, 0.0),
        )

    # DMRC-style circular emblem (line-colored disc + white bar)
    make_cylinder(
        f"SM_{prefix}_EmblemDisc",
        (0.0, -10.44, 1.38),
        0.13,
        0.03,
        col,
        mats["accent"],
        parent=root,
        vertices=16,
        rot=(math.pi / 2.0, 0.0, 0.0),
    )
    make_box(f"SM_{prefix}_EmblemBar", (0.0, -10.455, 1.38), (0.21, 0.025, 0.04), col, mats["trimWhite"], parent=root)

    # Front skirt + yellow bumper warning strips + Scharfenberg coupler (ends at Y = -10.60)
    make_box(f"SM_{prefix}_FrontSkirt", (0.0, -10.30, 0.90), (2.56, 0.28, 0.24), col, mats["dark"], parent=root)
    for side_tag, sx in [("L", -0.80), ("R", 0.80)]:
        make_box(f"SM_{prefix}_BumperWarn{side_tag}", (sx, -10.44, 0.91), (0.56, 0.03, 0.085), col, mats["warn"], parent=root)
    make_box(f"SM_{prefix}_CouplerShaft", (0.0, -10.36, 0.72), (0.15, 0.42, 0.13), col, mats["dark"], parent=root)
    make_box(f"SM_{prefix}_CouplerHead", (0.0, -10.52, 0.72), (0.30, 0.16, 0.22), col, mats["steel"], parent=root)

    # Cab side windows & crew doors (flush on X = ±1.59)
    for side_tag, sign in [("L", -1.0), ("R", 1.0)]:
        make_box(f"SM_{prefix}_CabSideWinFrame{side_tag}", (sign * 1.592, -9.28, 2.52), (0.034, 0.76, 0.92), col, mats["dark"], parent=root)
        make_box(f"SM_{prefix}_CabSideWinGlass{side_tag}", (sign * 1.600, -9.28, 2.52), (0.024, 0.66, 0.82), col, mats["glass"], parent=root)
        make_box(f"SM_{prefix}_CabDoorFrame{side_tag}", (sign * 1.592, -8.32, 2.08), (0.034, 0.72, 1.94), col, mats["rubber"], parent=root)
        make_box(f"SM_{prefix}_CabDoorPanel{side_tag}", (sign * 1.598, -8.32, 2.08), (0.028, 0.65, 1.87), col, mats["shell"], parent=root)
        make_box(f"SM_{prefix}_CabDoorGlass{side_tag}", (sign * 1.606, -8.32, 2.54), (0.020, 0.38, 0.76), col, mats["glass"], parent=root)

    add_body_stripes_and_ribs(prefix, -9.75, 10.42, col, mats, root)

    cab_door_ys = [-5.40, -1.20, 3.00, 7.20]
    for i, dy in enumerate(cab_door_ys, start=1):
        add_animated_door_pair(prefix, i, dy, col, mats, root, door_pivots)

    cab_windows = [(-6.95, 1.25), (-3.30, 2.25), (0.90, 2.25), (5.10, 2.25), (9.12, 1.95)]
    for i, (wy, ww) in enumerate(cab_windows, start=1):
        add_side_window(prefix, i, wy, ww, col, mats, root)

    add_hvac_pod(f"SM_{prefix}_HVAC1", -3.40, col, mats, root)
    add_hvac_pod(f"SM_{prefix}_HVAC2", 4.90, col, mats, root)
    add_gangway_bellows(prefix, "Rear", 10.42, col, mats, root)
    add_bogie(prefix + "_Front", -BOGIE_Y, col, mats, root)
    add_bogie(prefix + "_Rear", BOGIE_Y, col, mats, root)
    add_underframe_equipment(prefix, -4.60, 4.60, col, mats, root)

    return root, door_pivots


def build_middle_car(
    prefix: str,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    with_pantograph: bool = True,
) -> tuple[bpy.types.Object, list[tuple[bpy.types.Object, float, float]]]:
    root = bpy.data.objects.new(f"EMPTY_{prefix}_Root", None)
    col.objects.link(root)
    door_pivots: list[tuple[bpy.types.Object, float, float]] = []

    def body_station(y: float) -> list[tuple[float, float, float]]:
        return [
            (0.0, y, 0.80),
            (1.42, y, 0.80),
            (1.54, y, 0.98),
            (1.58, y, 1.12),
            (1.60, y, 1.85),
            (1.58, y, 3.16),
            (1.46, y, 3.56),
            (1.18, y, 3.74),
            (0.62, y, 3.84),
            (0.0, y, 3.86),
        ]

    half_body = 10.42  # gangways extend to +-10.60 m -> exact 21.20 m total length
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

    add_body_stripes_and_ribs(prefix, -half_body, half_body, col, mats, root)

    mid_door_ys = [-6.90, -2.30, 2.30, 6.90]
    for i, dy in enumerate(mid_door_ys, start=1):
        add_animated_door_pair(prefix, i, dy, col, mats, root, door_pivots)

    mid_windows = [(-9.05, 1.95), (-4.60, 2.45), (0.0, 2.45), (4.60, 2.45), (9.05, 1.95)]
    for i, (wy, ww) in enumerate(mid_windows, start=1):
        add_side_window(prefix, i, wy, ww, col, mats, root)

    add_hvac_pod(f"SM_{prefix}_HVAC1", -4.60, col, mats, root)
    add_hvac_pod(f"SM_{prefix}_HVAC2", 1.80, col, mats, root)
    if with_pantograph:
        add_pantograph(prefix, 6.80, col, mats, root)

    add_gangway_bellows(prefix, "Front", -10.42, col, mats, root)
    add_gangway_bellows(prefix, "Rear", 10.42, col, mats, root)
    add_bogie(prefix + "_Front", -BOGIE_Y, col, mats, root)
    add_bogie(prefix + "_Rear", BOGIE_Y, col, mats, root)
    add_underframe_equipment(prefix, -4.60, 4.60, col, mats, root)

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
    make_box("SM_Stage_ViaductDeck", (2.2, 0.0, -0.58), (11.5, 92.0, 0.48), col, concrete)
    make_box("SM_Stage_ViaductGirder", (2.2, 0.0, -1.55), (5.6, 92.0, 1.50), col, concrete)
    make_box("SM_Stage_TrackPlinth", (0.0, 0.0, -0.26), (2.9, 92.0, 0.16), col, ballast)
    make_box("SM_Stage_ParapetL", (-3.45, 0.0, 0.25), (0.28, 92.0, 1.20), col, concrete)

    for side_tag, rx in [("L", -HALF_GAUGE), ("R", HALF_GAUGE)]:
        make_box(f"SM_Stage_RailHead{side_tag}", (rx, 0.0, -0.055), (0.075, 92.0, 0.11), col, mats["steel"])
        make_box(f"SM_Stage_RailFoot{side_tag}", (rx, 0.0, -0.13), (0.14, 92.0, 0.04), col, mats["dark"])

    for idx, sy in enumerate([-43.0 + i * 0.75 for i in range(115)]):
        make_box(f"SM_Stage_Sleeper{idx}", (0.0, sy, -0.175), (2.45, 0.24, 0.09), col, sleeper_mat)

    make_box("SM_Stage_PlatformSlab", (4.50, 0.0, 0.52), (5.40, 88.0, 1.16), col, concrete)
    make_box("SM_Stage_TactileStrip", (2.06, 0.0, 1.105), (0.34, 88.0, 0.02), col, tactile_mat)


def setup_lighting_and_cameras(
    lights_col: bpy.types.Collection,
    cams_col: bpy.types.Collection,
    scene: bpy.types.Scene,
) -> dict[str, bpy.types.Object]:
    world = bpy.data.worlds.new("World_IndianMetroStudio")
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
        "hero": ("CAM_Metro_Hero3Q", (-17.5, -43.5, 6.2), (0.2, -18.5, 2.0), 42.0),
        "front": ("CAM_Metro_FrontCab", (-4.4, -41.2, 2.5), (0.0, -31.8, 1.9), 48.0),
        "rear": ("CAM_Metro_RearCab", (-4.4, 41.2, 2.5), (0.0, 31.8, 1.9), 48.0),
        "doors": ("CAM_Metro_DoorsOpen", (-8.5, -24.5, 2.3), (-1.5, -21.2, 2.1), 42.0),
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

    col_trainset = make_collection("COL_Metro_Trainset")
    col_cab = make_collection("COL_Metro_CabFront", col_trainset)
    col_mid = make_collection("COL_Metro_Middle", col_trainset)
    col_rear = make_collection("COL_Metro_CabRear", col_trainset)
    col_stage = make_collection("COL_Metro_Stage")
    col_lights = make_collection("COL_Metro_Lights")
    col_cams = make_collection("COL_Metro_Cameras")

    cab_root, cab_doors = build_cab_car("CabF", col_cab, mats)
    mid_root, mid_doors = build_middle_car("Mid1", col_mid, mats, with_pantograph=True)
    rear_root, rear_doors = build_cab_car("CabR", col_rear, mats)

    bpy.context.view_layer.update()
    qa_report = run_geometry_qa([col_cab, col_mid, col_rear])
    assert qa_report["per_collection_triangles"]["COL_Metro_CabFront"] < 10_000
    assert qa_report["per_collection_triangles"]["COL_Metro_Middle"] < 10_000

    # Export static runtime GLBs for the Three.js web app (doors closed at pose 0, rail bottom Z=0.000)
    cab_runtime = export_collection_glb(col_cab, PUBLIC_DMRC / "dmrc-cab.glb", with_animations=False)
    mid_runtime = export_collection_glb(col_mid, PUBLIC_DMRC / "dmrc-middle.glb", with_animations=False)

    # Add working DoorCycle NLA animation, couple 3-car rake on viaduct, and export showcase GLB
    animate_car("CabF", cab_doors)
    animate_car("Mid1", mid_doors)
    animate_car("CabR", rear_doors)
    cab_root.location = (0.0, -COUPLED_PITCH, 0.0)
    mid_root.location = (0.0, 0.0, 0.0)
    rear_root.location = (0.0, COUPLED_PITCH, 0.0)
    rear_root.rotation_euler = (0.0, 0.0, math.pi)
    bpy.context.view_layer.update()

    trainset_export = export_collection_glb(col_trainset, OUT_DIR / "indian-metro-trainset.glb", with_animations=True)

    (QA_DIR / "geometry-qa.json").write_text(json.dumps(qa_report, indent=2) + "\n", encoding="utf8")
    (QA_DIR / "export-settings.json").write_text(
        json.dumps({"exports": [cab_runtime, mid_runtime, trainset_export]}, indent=2) + "\n",
        encoding="utf8",
    )

    build_track_and_platform_stage(col_stage, mats)
    cams = setup_lighting_and_cameras(col_lights, col_cams, scene)
    bpy.data.libraries.write(str(OUT_DIR / "indian-metro.blend"), {scene}, fake_user=True, compress=True)

    for cam_key, frame, filename in [
        ("hero", 1, "hero-3quarter.png"),
        ("front", 1, "front-cab.png"),
        ("rear", 1, "rear-cab.png"),
        ("doors", 36, "doors-open.png"),
    ]:
        scene.camera = cams[cam_key]
        scene.frame_set(frame)
        scene.render.filepath = str(RENDER_DIR / filename)
        bpy.ops.render.render(write_still=True, scene=scene.name)

    print("FLAT_FRONT_INDIAN_METRO_COMPLETE")
    print(json.dumps({"qa": qa_report, "exports": [cab_runtime, mid_runtime, trainset_export]}, indent=2))


if __name__ == "__main__":
    main()
