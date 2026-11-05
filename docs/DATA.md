# Importing real imaging

NeuroSim runs on a synthetic phantom until you add a real case. The phantom is for development only. Students should only ever train on real scans.

A case is a folder in `public/cases/<id>/` containing:

| File | What it is |
|---|---|
| `image.nii.gz` | The head scan, **not skull-stripped** (the scalp must be visible so the entry point snaps to the skin). |
| `ventricles.nii.gz` | Label mask of the ventricles in the same space (FreeSurfer/SynthSeg labels). |
| `case.json` | Landmarks, side and display defaults. See the template below. |

The app loads `public/cases/default/` unless the URL says otherwise (`?case=<id>`). Imaging files are git-ignored. Check each dataset's licence before you host it publicly.

## 1. Get a scan

| Source | Why use it | Licence |
|---|---|---|
| **MNI Colin27** (single subject, scanned 27 times and averaged) | One real brain with very low noise and full scalp. Good first case. | Free with copyright notice (McConnell Brain Imaging Centre) |
| **MNI ICBM152 2009c** (non-skull-stripped T1) | Population average, so it looks smooth and less like a real patient. Ships with CSF probability maps. | Free with copyright notice |
| **IXI dataset** (about 600 normal T1s) | Real individual patients, scanner noise included | CC BY-SA 3.0 |
| **OpenNeuro** (search for T1w with hydrocephalus or ventriculomegaly) | Enlarged ventricles look like the patients who actually get EVDs | Mostly CC0 |
| **CQ500** (head CT) | EVDs are planned on **non-contrast CT** at the bedside. CT is the most realistic modality. | CC BY-NC-SA 4.0 |

## 2. Segment the ventricles

```bash
mri_synthseg --i t1_raw.nii.gz --o seg.nii.gz     # FreeSurfer >= 7.3. Works on MRI and CT.
```

## 3. Package the case

```bash
pip install nibabel numpy
python scripts/prepare_case.py t1_raw.nii.gz seg.nii.gz public/cases/default
```

## 4. Place the landmarks

Run `npm run dev`. The footer shows RAS mm coordinates as you hover. Enter them in `case.json`:

- **kocher**: the ipsilateral Kocher's point **on the scalp surface**. That is about 11 cm posterior to the nasion and 3 cm lateral to midline, at the mid-pupillary line, about 1 cm anterior to the coronal suture.
- **target**: the ipsilateral foramen of Monro.
- **nasion**: optional for now. Used later for landmark-based hints.
- **views**: default slice positions. A good sagittal x passes through the ipsilateral frontal horn. A good coronal y passes through the foramen.

Have a neurosurgery resident check these coordinates. The scoring is only as good as the landmarks.

## case.json template

```json
{
  "id": "default",
  "title": "Adult, normal ventricles",
  "modality": "MRI T1",
  "image": "image.nii.gz",
  "ventricleMask": "ventricles.nii.gz",
  "side": "right",
  "midlineX": 0,
  "landmarks": {
    "kocher": [30, 15, 70],
    "target": [4, -2, 8],
    "nasion": [0, 85, -10]
  },
  "views": { "sagittalX": 14, "coronalY": 4 },
  "scalpThreshold": 60,
  "attribution": "Colin27 © McConnell Brain Imaging Centre"
}
```
