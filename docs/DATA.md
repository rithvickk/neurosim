# Making NeuroSim realistic: importing real imaging

NeuroSim runs on a synthetic phantom until you import a real case. The phantom is for development only. Students should only ever train on real scans.

A case is a folder `public/cases/<id>/` containing:

| File | What it is |
|---|---|
| `image.nii.gz` | The head scan, **not skull-stripped**. The scalp must be visible so the entry point snaps to skin. |
| `segmentation.nii.gz` | Whole-brain label map in the same physical space (SynthSeg / FreeSurfer labels). |
| `case.json` | Landmarks, side and display defaults. |

The app loads `public/cases/default/`, or `?case=<id>` from the URL. Imaging files are git-ignored. Check each dataset's licence before hosting it publicly.

---

## Step 1: Download a scan

**Start with MNI Colin27 (2008).** It is one real person scanned 27 times and averaged, so it has real anatomy and almost no noise.

- Download the **NIfTI** version from the [McGill BIC Colin 27 2008 page](https://www.bic.mni.mcgill.ca/ServicesAtlases/Colin27Highres). Use the T1 full-head image, not a brain-only image.
- Licence: free for any purpose with the copyright notice. Put it in `attribution`.
- The file is 0.5 mm and about 290 MB. Step 3 resamples it to 1 mm.

Later cases, for more realism:

| Source | Why use it | Licence |
|---|---|---|
| IXI dataset | Real individual patients with real scanner noise | CC BY-SA 3.0 |
| OpenNeuro (search for hydrocephalus or ventriculomegaly) | **Enlarged ventricles**, like the patients who actually get EVDs | Mostly CC0 |
| CQ500 head CT | EVDs are planned on **non-contrast CT** at the bedside | CC BY-NC-SA 4.0 (non-commercial) |

## Step 2: Segment the brain with SynthSeg

SynthSeg labels the ventricles, deep nuclei, brainstem and CSF, and it works on both MRI and CT. **Do not use `--parc`**: its labels don't fit in uint8 and the extra cortical regions aren't needed yet.

FreeSurfer runs on Linux and macOS only. On Windows, pick one of these:

- **WSL (recommended).** Install Ubuntu with `wsl --install`, install FreeSurfer 7.4 inside it, then run:
  ```bash
  mri_synthseg --i colin27_t1.nii.gz --o seg.nii.gz --robust
  ```
  On first run it asks you to install TensorFlow. Choose CPU.
- **Standalone Python.** Follow the setup in the [BBillot/SynthSeg repo](https://github.com/BBillot/SynthSeg): a Python 3.8 venv with its pinned TensorFlow version. Then run `python scripts/commands/SynthSeg_predict.py --i ... --o ... --robust`.

Check the output by eye, for example in FSLeyes or ITK-SNAP. The ventricles should be labelled 4 (left) and 43 (right).

## Step 3: Package the case

```bash
pip install nibabel numpy scipy
python scripts/prepare_case.py colin27_t1.nii.gz seg.nii.gz public/cases/default --voxel 1.0
#   add --ct for CT scans (keeps Hounsfield units so the Brain/Subdural/Bone presets work)
```

This writes `image.nii.gz`, `segmentation.nii.gz` and a `case.json` with TODO landmarks. It also estimates the midline and a scalp threshold.

## Step 4: Place the landmarks

Run `npm run dev` and open http://localhost:5173. While the landmarks are still `[0, 0, 0]`, the case opens in **landmark setup mode**: a banner lists what's missing and scoring is off. Hover over the images and read the RAS millimetre coordinates in the footer. Scroll to change slice, ctrl+scroll to zoom, and right-drag for contrast. Enter the values in `case.json` and reload.

| Landmark | Where it is |
|---|---|
| `kocher` | Ipsilateral Kocher's point **on the scalp surface**: about 11 cm posterior to the nasion and 3 cm lateral to midline (mid-pupillary line), about 1 cm anterior to the coronal suture. |
| `target` | Ipsilateral foramen of Monro. |
| `nasion` | Optional. Reserved for landmark-based hints. |
| `views` | Default slices. Sagittal x through the ipsilateral frontal horn, coronal y through the foramen. |

## Step 5: Validate with a clinician

Ask a neurosurgery resident to:

1. confirm the Kocher's point and target coordinates;
2. do five passes and judge whether the hit/miss calls and the feedback match their judgement;
3. check that the default depth (6.5 cm) and the scoring thresholds (`DEFAULT_SCORING` in `src/sim/scoring.ts`) are reasonable.

The scoring is only as good as these landmarks and thresholds.

---

## case.json reference

```json
{
  "id": "default",
  "title": "Adult, normal ventricles (Colin27)",
  "modality": "MRI T1",
  "image": "image.nii.gz",
  "segmentation": "segmentation.nii.gz",
  "side": "right",
  "midlineX": 0.5,
  "landmarks": {
    "kocher": [30, 15, 70],
    "target": [4, -2, 8],
    "nasion": [0, 85, -10]
  },
  "views": { "sagittalX": 15, "coronalY": 0 },
  "scalpThreshold": 60,
  "attribution": "Colin27 © 1993–2009 Louis Collins, McConnell Brain Imaging Centre, MNI"
}
```

The coordinates above are illustrative only. Measure them on your own scan.

Label scheme: the defaults match SynthSeg / FreeSurfer (`FREESURFER_LABELS` in `src/sim/caseTypes.ts`). Override `labels` in case.json only if you use a different segmentation tool.
