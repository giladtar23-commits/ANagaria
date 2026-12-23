"""Builds the models for "how it gets to you": the delivery truck, a pallet, the customer's house and a tree.

Run (no window):
  blender --background --factory-startup --python tools/blender/shipping.py -- frontend/models

Writes shipping.glb with root objects Truck, Pallet, House, Tree (frontend/js/shipping.js places them).
The truck faces +X; its rear doors hang on empties DoorPivotL / DoorPivotR, the wheels are Wheel1..4, and the
cargo floor is 0.8 m up. The house front (with FrontDoor on DoorPivot) faces -Y, which is +Z on the page.
Metres, low poly. Shares the helpers of workshop.py.
"""
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from workshop import BLACK, OUT, STEEL, box, cyl, empty, export, lin, mat, reset  # noqa: E402

WHITE = lambda: mat("truck_white", lin("#f2f1ec"), rough=0.35)
GREEN = lambda: mat("brand_green", lin("#2f5d50"), rough=0.4)
GLASS = lambda: mat("glass_dark", lin("#28343a"), metal=0.2, rough=0.08)
TYRE = lambda: mat("tyre", lin("#202022"), rough=0.9)
LIGHT = lambda: mat("lamp_amber", lin("#ffb347"), emit=lin("#ff9a2a"))
PINE = lambda: mat("pallet_pine", lin("#c9a46c"), rough=0.9)
PLASTER = lambda: mat("house_plaster", lin("#ece4d6"), rough=0.95)
ROOF = lambda: mat("roof_tile", lin("#a4553a"), rough=0.8)
DOOR = lambda: mat("door_wood", lin("#5b3a22"), rough=0.6)
FRAME = lambda: mat("frame_dark", lin("#33302c"), rough=0.5)
STONE = lambda: mat("stone", lin("#b9b2a6"), rough=0.95)
LEAF = lambda: mat("leaf", lin("#4f7a3a"), rough=0.9)
LEAF2 = lambda: mat("leaf_light", lin("#6b9449"), rough=0.9)
BARK = lambda: mat("bark", lin("#5a4030"), rough=0.95)


def truck():
    root = empty("Truck")
    # Cargo box: 3.2 long, 2.0 wide, 2.1 tall, its floor 0.8 up; the rear opening is at x = -2.1.
    box("cargo_floor", (3.2, 2.0, 0.08), (-0.5, 0, 0.8), FRAME(), root)
    box("cargo_roof", (3.2, 2.0, 0.06), (-0.5, 0, 2.87), WHITE(), root)
    for y in (-0.98, 0.98):
        box("cargo_side", (3.2, 0.04, 2.05), (-0.5, y, 1.85), WHITE(), root)
        box("stripe", (3.0, 0.01, 0.16), (-0.5, y * 1.012, 1.2), GREEN(), root)
    box("cargo_front", (0.04, 2.0, 2.05), (1.08, 0, 1.85), WHITE(), root)
    for side, y in (("L", 0.5), ("R", -0.5)):  # rear doors, hinged at the outer edges
        pivot = empty(f"DoorPivot{side}", (-2.1, y * 2 * 0.99, 1.85))
        pivot.parent = root
        # A child's location is relative to its parent (no parent inverse), so these are local offsets.
        d = box(f"Door{side}", (0.04, 0.98, 2.0), (0, -y, 0), WHITE(), pivot)
        box("door_handle", (0.03, 0.04, 0.3), (-0.03, -y * 0.74, -0.25), STEEL(), d)
    # Cab, with a sloped windscreen.
    box("cab", (1.4, 1.96, 1.5), (1.85, 0, 1.45), WHITE(), root)
    box("cab_top", (1.0, 1.9, 0.5), (1.7, 0, 2.35), WHITE(), root)
    box("windscreen", (0.05, 1.8, 0.62), (2.43, 0, 1.92), GLASS(), root, rot=(0, -0.35, 0))
    for y in (-0.99, 0.99):
        box("side_window", (0.8, 0.02, 0.5), (1.85, y, 1.95), GLASS(), root)
    box("grille", (0.04, 1.6, 0.4), (2.56, 0, 1.0), FRAME(), root)
    box("bumper", (0.12, 2.0, 0.18), (2.58, 0, 0.62), FRAME(), root)
    for y in (-0.7, 0.7):
        box("headlight", (0.03, 0.3, 0.14), (2.58, y, 1.12), LIGHT(), root)
        box("taillight", (0.03, 0.14, 0.24), (-2.13, y * 1.3, 1.1), LIGHT(), root)
    box("chassis", (4.6, 1.6, 0.25), (0.2, 0, 0.6), BLACK(), root)
    for i, (x, y) in enumerate(((1.8, 0.9), (1.8, -0.9), (-1.3, 0.9), (-1.3, -0.9)), 1):
        w = cyl(f"Wheel{i}", 0.42, 0.3, (x, y, 0.42), TYRE(), root, rot=(math.pi / 2, 0, 0), verts=20)
        cyl("hub", 0.2, 0.32, (0, 0, 0), STEEL(), w, verts=12)
    return root


def pallet():
    root = empty("Pallet")  # 1.2 x 1.0 x 0.144, stretched on the page to fit the carton
    for y in (-0.45, 0, 0.45):
        box("stringer", (1.2, 0.1, 0.1), (0, y, 0.05), PINE(), root)
    for x in [i * 0.2 - 0.5 for i in range(6)]:
        box("deck", (0.14, 1.0, 0.022), (x, 0, 0.111), PINE(), root)
    for x in (-0.5, 0.5):
        box("bottom", (0.14, 1.0, 0.022), (x, 0, -0.011), PINE(), root)
    return root


def house():
    root = empty("House")  # 7 wide, 5 deep; the front wall is at y = -2.5
    box("walls", (7, 5, 3), (0, 0, 1.5), PLASTER(), root)
    box("plinth", (7.1, 5.1, 0.3), (0, 0, 0.15), STONE(), root)
    for s in (-1, 1):  # gable roof: two slabs meeting at the ridge
        box("roof", (7.6, 3.1, 0.14), (0, s * 1.3, 3.75), ROOF(), root, rot=(-s * math.radians(32), 0, 0))
    box("ridge", (7.6, 0.18, 0.18), (0, 0, 4.55), ROOF(), root)
    box("door_frame", (1.2, 0.1, 2.25), (0, -2.52, 1.12), FRAME(), root)
    pivot = empty("DoorPivot", (-0.5, -2.56, 0.3))
    pivot.parent = root
    door = box("FrontDoor", (1.0, 0.06, 2.0), (0.5, 0, 1.0), DOOR(), pivot)
    cyl("knob", 0.035, 0.08, (0.38, -0.04, 0), STEEL(), door, rot=(math.pi / 2, 0, 0), verts=10)
    for x in (-2.4, 2.4):
        box("window", (1.3, 0.06, 1.1), (x, -2.51, 1.8), GLASS(), root)
        box("sill", (1.45, 0.16, 0.06), (x, -2.58, 1.22), FRAME(), root)
        box("mullion", (0.05, 0.08, 1.1), (x, -2.53, 1.8), FRAME(), root)
    for i in range(3):  # steps up to the door, and a stone path
        box("step", (1.6, 0.35, 0.1), (0, -2.75 - i * 0.35, 0.25 - i * 0.1), STONE(), root)
    box("path", (1.4, 3.0, 0.03), (0, -5.2, 0.015), STONE(), root)
    box("doormat", (0.9, 0.5, 0.02), (0, -2.75, 0.31), GREEN(), root)
    return root


def tree():
    root = empty("Tree")
    cyl("trunk", 0.13, 1.6, (0, 0, 0.8), BARK(), root, verts=8)
    for i, (z, r, m) in enumerate(((1.7, 1.0, LEAF), (2.4, 0.8, LEAF2), (3.0, 0.55, LEAF))):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(0.1 * (i - 1), 0.05 * i, z))
        o = bpy.context.object
        o.name = "crown"
        o.scale = (1, 1, 0.85)
        o.data.materials.append(m())
        o.parent = root
    return root


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    reset()
    for i, build in enumerate((truck, pallet, house, tree)):
        build().location.x = i * 10  # spread out while modelling; the page places each one
    export(os.path.join(OUT, "shipping.glb"))
