"""Builds the workshop props and the assembly hardware for "how it's built" (task 4) and exports them as GLB.

Run (no window):
  blender --background --factory-startup --python tools/blender/workshop.py -- frontend/models

Outputs two files, each object named so frontend/js/workshop.js can place it:
  workshop.glb  Workbench, ToolWall, LumberStack, Sawhorse, Lamp
  hardware.glb  Drill, Hinge, Screw, Handle
Units are metres; Blender is Z-up and the glTF exporter turns it to Y-up. Low poly on purpose (laptop FPS).
"""
import math
import os
import sys

import bpy

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "."


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgb, metal=0.0, rough=0.7, emit=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if emit:
        p.inputs["Emission Color"].default_value = (*emit, 1)
        p.inputs["Emission Strength"].default_value = 3.0
    return m


def lin(hex_):  # sRGB hex to linear, which is what Blender's colour sockets expect
    c = [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


WOOD = lambda: mat("wood_bench", lin("#b8824a"), rough=0.8)
DARK = lambda: mat("wood_dark", lin("#6e4422"), rough=0.85)
PLY = lambda: mat("plywood", lin("#d9b382"), rough=0.85)
STEEL = lambda: mat("steel", lin("#b9bcc0"), metal=0.9, rough=0.3)
BLACK = lambda: mat("black", lin("#1d1d1f"), rough=0.5)
ORANGE = lambda: mat("drill_orange", lin("#e0702a"), rough=0.45)
RED = lambda: mat("red", lin("#b8402c"), rough=0.5)
BRASS = lambda: mat("brass", lin("#b08d57"), metal=0.8, rough=0.35)
BULB = lambda: mat("bulb", lin("#ffe2a8"), emit=lin("#ffcf80"))


def box(name, size, loc, material, parent=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    o.data.materials.append(material)
    if parent:
        o.parent = parent
    return o


def cyl(name, r, depth, loc, material, parent=None, rot=(0, 0, 0), verts=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(material)
    if parent:
        o.parent = parent
    return o


def empty(name, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    o.location = loc
    bpy.context.scene.collection.objects.link(o)
    return o


# ---------- workshop ----------

def workbench():
    root = empty("Workbench")
    box("top", (1.8, 0.7, 0.06), (0, 0, 0.88), WOOD(), root)
    for x in (-0.82, 0.82):
        for y in (-0.28, 0.28):
            box("leg", (0.08, 0.08, 0.85), (x, y, 0.425), DARK(), root)
    box("shelf", (1.7, 0.6, 0.03), (0, 0, 0.22), PLY(), root)
    box("vice", (0.22, 0.12, 0.1), (0.72, -0.36, 0.86), STEEL(), root)
    # Things lying on the bench: a plank, a square, a pencil, a mallet.
    box("plank", (0.9, 0.18, 0.018), (-0.25, 0.05, 0.92), PLY(), root, rot=(0, 0, 0.08))
    sq = empty("square", (0.35, 0.12, 0.915)); sq.parent = root
    box("sq_a", (0.3, 0.03, 0.006), (0.35, 0.12, 0.915), STEEL(), root)
    box("sq_b", (0.03, 0.2, 0.006), (0.215, 0.22, 0.915), STEEL(), root)
    cyl("pencil", 0.006, 0.17, (0.05, -0.2, 0.917), RED(), root, rot=(0, math.pi / 2, 0.4), verts=6)
    box("mallet_head", (0.14, 0.07, 0.07), (-0.6, -0.18, 0.945), DARK(), root)
    cyl("mallet_handle", 0.014, 0.28, (-0.6, -0.35, 0.945), WOOD(), root, rot=(math.pi / 2, 0, 0), verts=8)
    return root


def tool_wall():
    root = empty("ToolWall")
    box("board", (1.6, 0.03, 0.9), (0, 0, 1.6), PLY(), root)
    for i, x in enumerate((-0.6, -0.35, -0.1, 0.15, 0.4, 0.62)):
        cyl("peg", 0.008, 0.06, (x, -0.04, 1.92), STEEL(), root, rot=(math.pi / 2, 0, 0), verts=6)
    # Hand saw
    box("saw_blade", (0.42, 0.004, 0.12), (-0.48, -0.03, 1.66), STEEL(), root)
    box("saw_grip", (0.1, 0.03, 0.14), (-0.24, -0.03, 1.68), DARK(), root)
    # Hammer
    cyl("hammer_handle", 0.014, 0.32, (-0.1, -0.04, 1.62), WOOD(), root, verts=8)
    box("hammer_head", (0.13, 0.03, 0.04), (-0.1, -0.04, 1.79), BLACK(), root)
    # Chisels
    for k, x in enumerate((0.1, 0.16, 0.22)):
        cyl("chisel_grip", 0.013, 0.1, (x, -0.04, 1.82), WOOD(), root, verts=8)
        box("chisel_blade", (0.012 + k * 0.006, 0.004, 0.12), (x, -0.04, 1.7), STEEL(), root)
    # Clamps
    for x in (0.42, 0.56):
        box("clamp_bar", (0.02, 0.02, 0.36), (x, -0.04, 1.66), STEEL(), root)
        box("clamp_jaw", (0.08, 0.03, 0.03), (x + 0.03, -0.04, 1.83), RED(), root)
        box("clamp_jaw2", (0.08, 0.03, 0.03), (x + 0.03, -0.04, 1.55), RED(), root)
    # Shelf with jars
    box("shelf", (1.5, 0.16, 0.025), (0, -0.09, 1.22), WOOD(), root)
    for x in (-0.55, -0.4, 0.3, 0.45):
        cyl("jar", 0.04, 0.1, (x, -0.09, 1.285), mat("glass", lin("#c9d6d6"), rough=0.15), root, verts=12)
    return root


def lumber_stack():
    root = empty("LumberStack")
    for i in range(7):
        x = -0.24 + i * 0.075
        lean = math.radians(-12 + i * 1.5)
        box("board", (0.06, 0.02 + (i % 3) * 0.01, 2.2), (x + math.sin(lean) * 1.1, 0, math.cos(lean) * 1.1),
            PLY() if i % 2 else WOOD(), root, rot=(0, lean, 0))
    for j in range(4):
        box("flat", (1.2, 0.3, 0.025), (0.9, 0.0, 0.03 + j * 0.03), PLY() if j % 2 else WOOD(), root, rot=(0, 0, 0.03 * j))
    return root


def sawhorse():
    root = empty("Sawhorse")
    box("beam", (1.0, 0.09, 0.09), (0, 0, 0.7), WOOD(), root)
    for x in (-0.4, 0.4):
        for s in (-1, 1):
            box("leg", (0.06, 0.06, 0.78), (x, s * 0.17, 0.36), WOOD(), root, rot=(s * 0.25, 0, 0))
    return root


def lamp():
    root = empty("Lamp")
    cyl("cord", 0.004, 0.8, (0, 0, 0.4), BLACK(), root, verts=6)
    bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=0.2, radius2=0.05, depth=0.16, location=(0, 0, -0.06))
    shade = bpy.context.object
    shade.name = "shade"
    shade.data.materials.append(mat("shade", lin("#2f4a3f"), metal=0.3, rough=0.4))
    shade.parent = root
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.05, location=(0, 0, -0.13))
    bulb = bpy.context.object
    bulb.name = "bulb"
    bulb.data.materials.append(BULB())
    bulb.parent = root
    return root


# ---------- hardware ----------

def drill():
    root = empty("Drill")
    box("body", (0.2, 0.06, 0.08), (0, 0, 0.17), ORANGE(), root)
    box("grip", (0.05, 0.05, 0.15), (-0.03, 0, 0.07), BLACK(), root, rot=(0, 0.25, 0))
    box("battery", (0.1, 0.075, 0.04), (-0.05, 0, 0.0), BLACK(), root)
    cyl("chuck", 0.022, 0.05, (0.125, 0, 0.17), BLACK(), root, rot=(0, math.pi / 2, 0))
    cyl("bit", 0.004, 0.07, (0.18, 0, 0.17), STEEL(), root, rot=(0, math.pi / 2, 0), verts=6)
    return root


def hinge():
    root = empty("Hinge")  # a European cup hinge, as on the cabinet doors
    cyl("cup", 0.0175, 0.012, (0, 0, 0), STEEL(), root, rot=(0, math.pi / 2, 0), verts=20)
    box("arm", (0.01, 0.018, 0.07), (0.008, 0, -0.035), STEEL(), root, rot=(math.pi / 2, 0, 0))
    box("plate", (0.006, 0.02, 0.05), (0.012, 0, -0.07), STEEL(), root, rot=(math.pi / 2, 0, 0))
    return root


def screw():
    root = empty("Screw")
    cyl("head", 0.005, 0.003, (0, 0, 0.0015), BRASS(), root, verts=10)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.0022, radius2=0.0004, depth=0.03, location=(0, 0, -0.015))
    shank = bpy.context.object
    shank.name = "shank"
    shank.data.materials.append(BRASS())
    shank.parent = root
    return root


def handle():
    root = empty("Handle")
    box("bar", (0.012, 0.012, 0.3), (0, 0.02, 0), BLACK(), root)
    for z in (-0.12, 0.12):
        box("post", (0.01, 0.02, 0.01), (0, 0.008, z), BLACK(), root)
    return root


def export(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_yup=True)
    print("wrote", path, os.path.getsize(path), "bytes")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    reset()
    for i, build in enumerate((workbench, tool_wall, lumber_stack, sawhorse, lamp)):
        build().location.x = i * 3  # spread out while modelling; the page places each one
    export(os.path.join(OUT, "workshop.glb"))
    reset()
    for i, build in enumerate((drill, hinge, screw, handle)):
        build().location.x = i * 0.5
    export(os.path.join(OUT, "hardware.glb"))
