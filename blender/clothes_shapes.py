"""Shapes that let loose clothes move in the NFSU2 Reloaded Avatar Driver widget.

For Blender 4.2 or newer. Open this file in the Text Editor and press Run. In the 3D view press N and open the tab "Clothes".
Select the pants or the jacket (one mesh, with an Armature modifier), choose which it is, and press "Make the shapes".
A cloth simulation runs for each position; it takes a few minutes. Your mesh keeps its look: only shape keys are added, all at 0.
Then export as GLB or FBX with shape keys, and drop the file into the converter page.
"""
bl_info = {"name": "Clothes shapes for the Avatar Driver", "author": "DangerDook & Claude", "version": (1, 0, 0), "blender": (4, 2, 0), "category": "Object", "location": "3D view > N > Clothes"}
import bpy, bmesh, math, re
import numpy as np
from mathutils import Matrix, Vector, kdtree

LEGS = ("UpperLeg", "LowerLeg", "Foot")
ARMS = ("UpperArm", "LowerArm")
NOT = re.compile(r"twist|roll|ik|pole|target|ctrl|helper|end$|nub|toe|finger|thumb|index|shoulder|clav|sleeve|skirt|armature|prop", re.I)
NAMES = {  # first match wins
    "UpperLeg": r"upper.?leg|up.?leg|thigh|leg", "LowerLeg": r"lower.?leg|low.?leg|shin|calf|knee|leg", "Foot": r"foot|ankle",
    "UpperArm": r"upper.?arm|up.?arm|arm", "LowerArm": r"lower.?arm|low.?arm|fore.?arm|elbow"}


class Stop(Exception):
    pass


def side(name):
    if re.search(r"left", name, re.I) or re.search(r"(^|[._\- ])l([._\- ]|$)", name, re.I): return "L"
    if re.search(r"right", name, re.I) or re.search(r"(^|[._\- ])r([._\- ]|$)", name, re.I): return "R"


def find_bones(arm):
    out = {}
    for s in "LR":
        pool = [b.name for b in arm.data.bones if side(b.name) == s and not NOT.search(b.name)]
        for part in ("LowerLeg", "UpperLeg", "Foot", "LowerArm", "UpperArm"):
            for alt in NAMES[part].split("|"):
                hit = [n for n in pool if re.search(alt, n, re.I) and n not in out.values()]
                if hit:
                    out[part + "." + s] = min(hit, key=len)
                    break
    return out


def armature_of(o):
    for m in o.modifiers:
        if m.type == "ARMATURE" and m.object: return m.object


def soft(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Work:
    def __init__(self, context, o, kind, bones, log=print):
        self.c, self.o, self.kind, self.log, self.made = context, o, kind, log, []
        self.A = armature_of(o)
        if not self.A: raise Stop("This mesh has no Armature modifier.")
        self.bones = {**find_bones(self.A), **{k: v for k, v in bones.items() if v}}
        need = [p + "." + s for p in (LEGS if kind == "PANTS" else ARMS + ("UpperLeg",)) for s in "LR"]
        gone = [n for n in need if self.bones.get(n) not in self.A.data.bones]
        if gone: raise Stop("Bones not found: " + ", ".join(gone) + ". Choose them in the panel.")
        self.at = {k: self.A.matrix_world @ self.A.data.bones[v].head_local for k, v in self.bones.items() if v in self.A.data.bones}
        mid = lambda p: (self.at[p + ".L"] + self.at[p + ".R"]) / 2
        self.mid = mid
        pair = "UpperLeg" if kind == "PANTS" else "UpperArm"
        left = self.at[pair + ".L"] - self.at[pair + ".R"]; left.z = 0
        self.left = left.normalized(); self.ahead = self.left.cross(Vector((0, 0, 1)))
        size = (self.at["UpperLeg.L"] - self.at["Foot.L"]).length if kind == "PANTS" else mid("UpperArm").z - mid("UpperLeg").z
        if not .12 < size < 1.6: raise Stop("The character has to stand upright and be about as big as a person, in metres. Scale it, and apply the scale.")
        self.size = size

    def copy(self, o, name):
        n = o.copy(); n.data = o.data.copy(); n.name = name; n.animation_data_clear(); self.made.append(n)
        self.c.scene.collection.objects.link(n); n.hide_set(False); n.hide_viewport = False; n.hide_render = True
        return n

    def prepare(self):
        A = self.A
        R = A.copy(); R.animation_data_clear(); self.made.append(R); self.c.scene.collection.objects.link(R); R.data = A.data.copy(); R.data.pose_position = "POSE"
        for b in R.pose.bones:
            for q in list(b.constraints): b.constraints.remove(q)
            b.matrix_basis = Matrix()
            b.rotation_mode = "QUATERNION"
        self.R = R
        o = self.copy(self.o, "cloth_work")
        if o.data.shape_keys: o.shape_key_clear()
        base = self.o.data.shape_keys.key_blocks[0].data if self.o.data.shape_keys else self.o.data.vertices
        X = np.empty(len(base) * 3, "f4"); base.foreach_get("co", X); o.data.vertices.foreach_set("co", X); o.data.update()
        for m in list(o.modifiers): o.modifiers.remove(m)
        o.modifiers.new("a", "ARMATURE").object = R
        self.sim = o; self.M = np.array(o.matrix_world); self.X0 = self.world(X.reshape(-1, 3).astype(float))
        # the body and the other clothes hold it up
        lo, hi = self.X0.min(0) - .22 * self.size, self.X0.max(0) + .22 * self.size
        for q in list(self.c.scene.objects):
            if q.type != "MESH" or q is self.o or q in self.made or armature_of(q) is not A or q.hide_get() or q.hide_viewport: continue
            k = self.copy(q, "hold_work")
            for m in list(k.modifiers):
                if m.type != "ARMATURE": k.modifiers.remove(m)
                else: m.object = R
            if k.data.shape_keys: k.shape_key_add(name="now", from_mix=True); v = np.empty(len(k.data.vertices) * 3, "f4"); k.data.shape_keys.key_blocks[-1].data.foreach_get("co", v); k.shape_key_clear(); k.data.vertices.foreach_set("co", v); k.data.update()
            bm = bmesh.new(); bm.from_mesh(k.data); W = k.matrix_world
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if any(c < a or c > b for c, a, b in zip(W @ f.calc_center_median(), lo, hi))], context="FACES"); bm.to_mesh(k.data); left = len(bm.faces); bm.free()
            if not left: continue
            self.pick(k); k.modifiers.new("hold", "COLLISION"); k.collision.thickness_outer = .0035; k.collision.thickness_inner = .01; k.collision.cloth_friction = 8; k.collision.use_culling = False
        # what is held: the top of it, and sleeves below the elbow
        z = self.X0[:, 2]
        if self.kind == "PANTS":
            knee = self.mid("LowerLeg").z; shin = knee - self.mid("Foot").z; pin = np.clip((z - knee + .2 * shin) / (.4 * shin), 0, 1)
        else:
            top = self.mid("UpperArm").z; pin = np.clip((z - top + .08 * self.size) / (.11 * self.size), 0, 1)
            names = {g.index: g.name for g in o.vertex_groups}; arms = {self.bones["LowerArm.L"], self.bones["LowerArm.R"]}; below = {c.name for n in arms for c in [A.data.bones[n], *A.data.bones[n].children_recursive]}
            pin = np.maximum(pin, [min(1, sum(g.weight for g in v.groups if names.get(g.group) in below) * 2) for v in o.data.vertices])
        if (pin < .5).sum() < 20: raise Stop("Nothing of it hangs loose: " + ("it ends above the knee." if self.kind == "PANTS" else "it ends at the shoulders."))
        # one piece of cloth: seams are joined, and loose parts that hang on nothing (buttons, stitches, pockets) go with the cloth beside them
        bm = bmesh.new(); bm.from_mesh(o.data); lay = bm.verts.layers.float.new("pin_work"); bm.verts.ensure_lookup_table()
        for v in bm.verts: v[lay] = pin[v.index]
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4 / max(1e-6, self.sim.matrix_world.median_scale)); seen, parts = set(), []
        for v in bm.verts:
            if v in seen: continue
            part, todo = [], [v]; seen.add(v)
            while todo:
                q = todo.pop(); part.append(q)
                for k in q.link_edges:
                    w = k.other_vert(q)
                    if w not in seen: seen.add(w); todo.append(w)
            parts.append(part)
        held = [q for q in parts if sum(v[lay] > .9 for v in q) >= 3 and any(v[lay] < .5 for v in q)]; most = max(map(len, held), default=0); keep = {v for q in held if len(q) > most * .12 for v in q}
        if not keep: raise Stop("The loose part isn't joined to the top. Join the pieces of it with Merge by Distance.")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context="VERTS"); bm.to_mesh(o.data); bm.free(); o.data.update()
        full = self.X0; v = np.empty(len(o.data.vertices) * 3, "f4"); o.data.vertices.foreach_get("co", v); self.X0 = self.world(v.reshape(-1, 3).astype(float)); pin = np.empty(len(self.X0), "f4"); o.data.attributes["pin_work"].data.foreach_get("value", pin)
        tree = kdtree.KDTree(len(self.X0)); [tree.insert(q, i) for i, q in enumerate(self.X0)]; tree.balance(); self.near = np.empty((len(full), 4), int); self.part = np.empty((len(full), 4))
        for i, q in enumerate(full): f = tree.find_n(q, 4); self.near[i] = [h[1] for h in f]; w = np.array([1 / (h[2] + 1e-5) ** 2 for h in f]); self.part[i] = w / w.sum()
        self.pin = pin; g = o.vertex_groups.new(name="held_work")
        for i, p in enumerate(pin): g.add([i], float(p), "REPLACE")
        e = np.empty(len(o.data.edges) * 2, "i4"); o.data.edges.foreach_get("vertices", e); self.E = e.reshape(-1, 2)

    def world(self, X): return X @ self.M[:3, :3].T + self.M[:3, 3]

    def pick(self, o):
        for q in self.c.selected_objects: q.select_set(False)
        o.select_set(True); self.c.view_layer.objects.active = o

    def turn(self, name, T, frame):  # T: a turn about the axes of the world
        p = self.R.pose.bones[self.bones[name]]; m = (self.R.matrix_world.to_3x3() @ p.bone.matrix_local.to_3x3()).normalized()
        p.rotation_quaternion = (m.inverted() @ T.to_3x3() @ m).to_quaternion(); p.keyframe_insert("rotation_quaternion", frame=frame)

    def arm(self, s, to):  # the turn that points the upper arm there
        d = (self.at["LowerArm." + s] - self.at["UpperArm." + s]).normalized(); return d.rotation_difference(to.normalized()).to_matrix()

    def run(self, foot=0, lean=None, arm=None, end=100):
        o, S = self.sim, self.c.scene; self.R.animation_data_clear(); S.animation_data_clear()
        for b in self.R.pose.bones: b.matrix_basis = Matrix()
        for m in [m for m in o.modifiers if m.type == "CLOTH"]: o.modifiers.remove(m)
        self.pick(o); m = o.modifiers.new("cloth", "CLOTH"); c = m.settings; c.quality = 8; c.mass = .35; c.air_damping = 3; c.tension_stiffness = c.compression_stiffness = 25; c.shear_stiffness = 12; c.bending_stiffness = 3; c.tension_damping = c.compression_damping = 10; c.bending_damping = 4; c.vertex_group_mass = "held_work"
        q = m.collision_settings; q.use_collision = True; q.collision_quality = 4; q.distance_min = .002; q.use_self_collision = False
        S.frame_start, S.frame_end = 1, end; m.point_cache.frame_start, m.point_cache.frame_end = 1, end
        for s, k in (("L", 1), ("R", -1)):
            if self.kind == "PANTS":
                for f, a in ((40, 0), (68, foot)): self.turn("Foot." + s, Matrix.Rotation(math.radians(a), 3, self.left), f)
            else:
                out = self.left * k; self.turn("UpperArm." + s, self.arm(s, out), 1); self.turn("UpperArm." + s, self.arm(s, out), 40)
                for i in range(1, 8):
                    a = math.radians((arm[1] if arm else 0) * i / 7); to = out * math.cos(a) + (Vector((0, 0, -1)) if arm and arm[0] == "down" else self.ahead) * math.sin(a); self.turn("UpperArm." + s, self.arm(s, to), 40 + 4 * i)
        for f, a in ((40, 0), (68, lean[1] if lean else 0)):
            a = math.radians(a); S.gravity = (lean[0] if lean else self.ahead) * 9.81 * math.sin(a) + Vector((0, 0, -9.81 * math.cos(a))); S.keyframe_insert("gravity", frame=f)
        got = []
        for f in range(1, end + 1):
            S.frame_set(f)
            if f > end - 8: e = o.evaluated_get(self.c.evaluated_depsgraph_get()).data; v = np.empty(len(e.vertices) * 3, "f4"); e.vertices.foreach_get("co", v); got.append(v.reshape(-1, 3).astype(float))
        X = self.world(np.mean(got, 0)); W = self.R.matrix_world; Wi = W.inverted()
        mats = {b.name: np.array(W @ b.matrix @ b.bone.matrix_local.inverted() @ Wi) for b in self.R.pose.bones}; names = {g.index: g.name for g in o.vertex_groups}; out = X.copy()
        for v in o.data.vertices:  # back to the rest pose: undo what the bones do
            B, t = np.zeros((4, 4)), 0
            for g in v.groups:
                n = names[g.group]
                if n in mats: B += mats[n] * g.weight; t += g.weight
            if t > 1e-6 and abs(np.linalg.det(B[:3, :3] / t)) > .05: out[v.index] = (np.linalg.inv(B / t) @ np.append(X[v.index], 1))[:3]
        return out

    def calm(self, d, n=3):  # small wrinkles in the movement go, the top stays where it is
        deg = np.zeros(len(d)); np.add.at(deg, self.E.ravel(), 1)
        for _ in range(n): a = np.zeros_like(d); np.add.at(a, self.E[:, 0], d[self.E[:, 1]]); np.add.at(a, self.E[:, 1], d[self.E[:, 0]]); d = .5 * d + .5 * a / np.maximum(deg, 1)[:, None]
        return d * (1 - self.pin)[:, None]

    def shapes(self):
        x = (self.X0 - np.array((self.mid("UpperLeg")))) @ np.array(self.left); jobs = []
        if self.kind == "PANTS":
            jobs = [("rest", {}), ("up", dict(foot=-28)), ("down", dict(foot=45)), ("out", dict(lean=(-self.ahead, 70))), ("outdown", dict(foot=45, lean=(-self.ahead, 70))), ("half", dict(lean=(-self.ahead, 35)))]
        else:
            jobs = [("rest", {}), ("down", dict(arm=("down", 64))), ("fwd", dict(arm=("ahead", 62))), ("SwingForward", dict(lean=(self.ahead, 30))), ("SwingBack", dict(lean=(-self.ahead, 30))), ("SwingLeft", dict(lean=(self.left, 30))), ("SwingRight", dict(lean=(-self.left, 30)))]
        R = {}
        for i, (n, k) in enumerate(jobs): self.log(f"{i + 1} of {len(jobs)}: {n}"); yield i / len(jobs); R[n] = self.run(**k)
        D = {n: self.calm(R[n] - R["rest"]) for n in R if n != "rest"}; out = {}
        for s, k in (("L", 1), ("R", -1)):
            if self.kind == "PANTS":
                w = (x * k > 0).astype(float)[:, None]
                for n, d in (("FootUp", D["up"]), ("FootDown", D["down"]), ("ShinOut", D["out"]), ("ShinOutFootDown", D["outdown"] - D["out"] - D["down"]), ("ShinOutHalf", D["half"] - D["out"] / 2)): out[f"{n}_{s}"] = d * w
            else:
                w = soft(-.08 * self.size, .08 * self.size, x * k)[:, None]; out["ArmDown_" + s] = D["down"] * w; out["ArmForward_" + s] = D["fwd"] * w
        if self.kind != "PANTS": out.update({n: d for n, d in D.items() if n.startswith("Swing")})
        out = {n: (d[self.near] * self.part[:, :, None]).sum(1) for n, d in out.items()}
        big = max(np.linalg.norm(d, axis=1).max() for d in out.values())
        if not np.isfinite(big) or big > .8 * self.size: raise Stop("The cloth flew away. Check that the body is visible and inside the clothes.")
        o = self.o; Mi = np.linalg.inv(self.M[:3, :3])
        if not o.data.shape_keys: o.shape_key_add(name="Basis", from_mix=False)
        K = o.data.shape_keys.key_blocks; base = np.empty(len(o.data.vertices) * 3, "f4"); K[0].data.foreach_get("co", base)
        for n, d in out.items():
            name = f"{o.name}_{n}"
            if name in K: o.shape_key_remove(K[name])
            q = o.shape_key_add(name=name, from_mix=False); q.value = 0; q.data.foreach_set("co", (base.reshape(-1, 3) + d @ Mi.T).astype("f4").ravel())
        o.data.update(); self.says = f"{len(out)} shapes made. The farthest moves {big * 100:.0f} cm."

    def clean(self):
        for o in self.made:
            d = o.data; bpy.data.objects.remove(o)
            if d and not d.users: (bpy.data.armatures if isinstance(d, bpy.types.Armature) else bpy.data.meshes).remove(d)


def make(context, o, kind, bones=None, log=print):
    """Also usable from a script: make(bpy.context, bpy.data.objects['Jeans'], 'PANTS') or 'JACKET'"""
    S = context.scene; was = (S.frame_current, S.frame_start, S.frame_end, S.gravity.copy(), S.use_gravity, S.render.fps, S.render.fps_base); act = S.animation_data.action if S.animation_data else None
    if context.mode != "OBJECT": bpy.ops.object.mode_set(mode="OBJECT")
    W = Work(context, o, kind, bones or {}, log); S.use_gravity = True; S.render.fps = 24; S.render.fps_base = 1
    try:
        W.prepare(); wm = context.window_manager; wm.progress_begin(0, 1)
        for p in W.shapes(): wm.progress_update(p)
        wm.progress_end()
    finally:
        W.clean(); S.animation_data_clear()
        if act: S.animation_data_create().action = act
        S.frame_start, S.frame_end, S.gravity, S.use_gravity, S.render.fps, S.render.fps_base = was[1:]; S.frame_set(was[0])
        W.pick(o)
    return W.says


class ClothesSettings(bpy.types.PropertyGroup):
    kind: bpy.props.EnumProperty(name="It is", items=[("PANTS", "Pants", "Long pants: the legs below the knee move"), ("JACKET", "Jacket or vest", "Open jacket, vest or coat: it moves below the shoulders")])


for _p in LEGS + ARMS:
    for _s in "LR": ClothesSettings.__annotations__[f"{_p}_{_s}"] = bpy.props.StringProperty(name=f"{_p} {_s}", description="Empty: found by its name")


class OBJECT_OT_clothes_shapes(bpy.types.Operator):
    bl_idname = "object.clothes_shapes"; bl_label = "Make the shapes"; bl_options = {"REGISTER", "UNDO"}; bl_description = "Runs the cloth simulations. Blender doesn't respond for a few minutes"

    @classmethod
    def poll(cls, c): return c.object and c.object.type == "MESH" and armature_of(c.object)

    def execute(self, c):
        s = c.scene.clothes_shapes
        try: self.report({"INFO"}, make(c, c.object, s.kind, {f"{p}.{k}": getattr(s, f"{p}_{k}") for p in LEGS + ARMS for k in "LR"}))
        except Stop as e: self.report({"ERROR"}, str(e)); return {"CANCELLED"}
        return {"FINISHED"}


class VIEW3D_PT_clothes_shapes(bpy.types.Panel):
    bl_label = "Clothes shapes"; bl_category = "Clothes"; bl_space_type = "VIEW_3D"; bl_region_type = "UI"

    def draw(self, c):
        l, s, o = self.layout, c.scene.clothes_shapes, c.object; A = o and o.type == "MESH" and armature_of(o)
        if not A: l.label(text="Select the pants or the jacket."); return
        l.prop(s, "kind"); found = find_bones(A); box = l.box(); box.label(text="Bones")
        for p in LEGS if s.kind == "PANTS" else ARMS + ("UpperLeg",):
            for k in "LR": n = f"{p}_{k}"; box.prop_search(s, n, A.data, "bones", text=f"{p} {k}" + ("" if getattr(s, n) else f": {found.get(p + '.' + k, '?')}"))
        l.operator("object.clothes_shapes"); l.label(text="Takes a few minutes. Save first.")


CLASSES = (ClothesSettings, OBJECT_OT_clothes_shapes, VIEW3D_PT_clothes_shapes)


def register():
    for k in CLASSES: bpy.utils.register_class(k)
    bpy.types.Scene.clothes_shapes = bpy.props.PointerProperty(type=ClothesSettings)


def unregister():
    del bpy.types.Scene.clothes_shapes
    for k in reversed(CLASSES): bpy.utils.unregister_class(k)


if __name__ == "__main__": register()
