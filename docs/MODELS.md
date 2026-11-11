# Making NeuroSim look real: importing an anatomical 3D model

NeuroSim shows a **procedural placeholder head** until you import a real anatomical model. The placeholder is anatomically simplified: good for development, not for teaching anatomy.

A model is a folder `public/models/<id>/` containing:

| File | What it is |
|---|---|
| `head.glb` | One glTF binary with separate, **named** meshes: skin, skull, brain, ventricles and deep nuclei. |
| `model.json` | Tells NeuroSim which mesh is which, plus the units, orientation and landmarks. |

The app loads `public/models/default/`, or `?model=<id>` from the URL. `.glb` files are large, so keep them out of git (see below) and check each source's licence before hosting.

---

## Step 1: Get anatomical meshes

| Source | What you get | Licence |
|---|---|---|
| **[BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html)** (DBCLS) | One OBJ per structure, from a real body. Skin, skull, brain, lateral and 3rd ventricles, thalamus, caudate and more, all in one shared coordinate space in mm. | CC BY 4.0 per the [current README](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/README_e.html). Older copies say CC BY-SA 2.1 JP, so re-check. |
| **[Z-Anatomy](https://github.com/Z-Anatomy/The-blend)** | A Blender atlas built on BodyParts3D, already organised and named by structure. Easiest to work with. | CC BY-SA 4.0 (some embedded models have their own terms) |
| Sketchfab / NIH 3D Print Exchange | Photoreal textured brain models | Per model. Use CC BY ones and set `"keepMaterials": true`. |

The **ventricles must be closed meshes** (watertight). NeuroSim tests whether the catheter tip is *inside* them.

## Step 2: Assemble in Blender (free)

1. Import the structures you need (File → Import → Wavefront OBJ):
   - scalp/skin
   - skull
   - cerebrum, cerebellum and brainstem
   - right lateral ventricle, left lateral ventricle, 3rd ventricle
   - thalamus and caudate (both sides)
2. Give each object a clear name, for example `Skin`, `Skull`, `Brain_Cerebrum`, `Ventricle_Lateral_R`, `Ventricle_Lateral_L`, `Ventricle_Third`, `Thalamus_R`, `Caudate_R`.
3. Decimate heavy meshes (Modifiers → Decimate). Aim for about 300k triangles in total so it runs smoothly on student laptops. Keep the ventricles detailed.
4. File → Export → glTF 2.0 (.glb). Keep "+Y Up" ticked, and tick "Apply Modifiers".

## Step 3: Write `model.json`

```json
{
  "title": "Adult head (BodyParts3D)",
  "file": "head.glb",
  "attribution": "BodyParts3D, © The Database Center for Life Science, CC BY 4.0",
  "scale": 1,
  "axes": "gltf",
  "side": "right",
  "parts": {
    "skin": ["Skin*"],
    "skull": ["Skull*"],
    "brain": ["Brain_*"],
    "ventricleRight": ["Ventricle_Lateral_R*"],
    "ventricleLeft": ["Ventricle_Lateral_L*"],
    "ventricleOther": ["Ventricle_Third*"],
    "eloquent": {
      "R thalamus": ["Thalamus_R*"], "L thalamus": ["Thalamus_L*"],
      "R caudate": ["Caudate_R*"], "L caudate": ["Caudate_L*"]
    }
  },
  "landmarks": { "kocher": [0, 0, 0], "target": [0, 0, 0] }
}
```

| Field | Meaning |
|---|---|
| `scale` | Multiplies model units to give **millimetres**. Use `1` if the numbers are already mm (BodyParts3D exported as-is) and `1000` if they are metres. If the head looks tiny or huge, fix this first. |
| `axes` | `"gltf"` means the exported file is +Y up with the face toward +Z (Blender's default glTF export). Use `"ras"` if the file is already in RAS. |
| `rotateDeg`, `translate` | Optional fine adjustments applied after `axes`. Use them if the face points the wrong way. |
| `parts` | Name patterns. `*` is a wildcard and matching ignores case. The browser console (F12) lists every mesh name in the file, so you can see what to match. |
| `keepMaterials` | `true` keeps the model's own textures. `false` (the default) applies NeuroSim's tissue materials. |

## Step 4: Place the landmarks

Run `npm run dev`. While the landmarks are `[0, 0, 0]`, the model opens in **landmark setup mode**: a banner explains it and scoring is off.

- Hover over the model. The footer shows the RAS millimetre coordinates of the surface under the cursor. Use the layer sliders to hide skin, skull and brain as needed.
- `kocher`: the ipsilateral Kocher's point **on the scalp**. That is about 11 cm behind the nasion along the midline and 3 cm lateral (mid-pupillary line), about 1 cm in front of the coronal suture.
- `target`: the ipsilateral foramen of Monro, on the front-inner surface of the lateral ventricle where it meets the 3rd ventricle.
- Enter both in `model.json` and reload.

## Step 5: Validate with a clinician

Ask a neurosurgery resident to check the landmarks, do five passes, and confirm that the hit/miss calls, the 6.5 cm default depth and the feedback match their judgement.

---

### Keeping models out of git

Add this to `.gitignore` if your licence doesn't allow redistribution, or the files are too large:

```
public/models/**/*.glb
```
