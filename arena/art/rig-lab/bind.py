"""Bind the Sculta arm in Blender's Z-up space; export for Bevy."""
import bpy
import resource
import sys
from math import radians
from pathlib import Path

source, target = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.armature_add(enter_editmode=True)
rig = bpy.context.object
rig.name = "Courier"
bones = rig.data.edit_bones
upper = bones[0]
upper.name = "UpperArm"
upper.head, upper.tail = (0, 0, 0.27), (0, 0, 0)


def connect(name, parent, end):
    bone = bones.new(name)
    bone.head, bone.tail = parent.tail, (0, 0, end)
    bone.parent = parent
    bone.use_connect = True
    return bone


forearm = connect("Forearm", upper, -0.27)
connect("Hand", forearm, -0.39)
bpy.ops.object.mode_set(mode="OBJECT")

for obj in parts:
    obj.parent = rig
    obj.modifiers.new("Armature", "ARMATURE").object = rig
    groups = {b.name: obj.vertex_groups.new(name=b.name) for b in rig.data.bones}
    if obj.name == "sleeve":
        for vertex in obj.data.vertices:
            weight = max(0, min(1, 0.5 + vertex.co.z / 0.1))
            groups["UpperArm"].add([vertex.index], weight, "REPLACE")
            groups["Forearm"].add([vertex.index], 1 - weight, "REPLACE")
    else:
        joint = {"mantle": "UpperArm", "hem": "UpperArm",
                 "braid": "Forearm", "cuff": "Forearm"}.get(obj.name, "Hand")
        groups[joint].add(list(range(len(obj.data.vertices))), 1, "REPLACE")

scene = bpy.context.scene
scene.frame_start, scene.frame_end = 1, 49
scene.render.fps = 24
for frame, bend, wrist in [(1, 5, 0), (21, 76, -22), (29, 76, -22), (49, 5, 0)]:
    for name, angle in [("Forearm", bend), ("Hand", wrist)]:
        bone = rig.pose.bones[name]
        bone.rotation_mode = "XYZ"
        bone.rotation_euler.x = radians(-angle)
        bone.keyframe_insert("rotation_euler", frame=frame)
rig.animation_data.action.name = "RaiseWand"
Path(target).parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", export_yup=True,
                          export_animation_mode="ACTIVE_ACTIONS", export_force_sampling=True)
print("peak KiB", resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
