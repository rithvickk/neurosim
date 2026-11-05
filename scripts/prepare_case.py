"""
Prepare a NeuroSim case from a raw T1 MRI (or CT) and a SynthSeg/FreeSurfer segmentation.

    pip install nibabel numpy
    mri_synthseg --i t1_raw.nii.gz --o seg.nii.gz            # FreeSurfer 7.3+  (or FastSurfer)
    python scripts/prepare_case.py t1_raw.nii.gz seg.nii.gz public/cases/default

What it does:
  1. Reorients both images to RAS+ (what the browser viewer assumes for screen orientation).
  2. Rescales the image to uint8 (0-255) using 0.5-99.5 percentiles -> ~4x smaller download.
  3. Keeps only ventricle labels in the mask (4,5,43,44,14,15) -> tiny, gzip-friendly file.
  4. Writes image.nii.gz, ventricles.nii.gz and a case.json with TODO landmarks.

You must then place the landmarks (Kocher's point, foramen of Monro target, nasion)
by hovering in the app (coordinates shown in the footer) and ideally have them
checked by a neurosurgery resident.
"""
import json
import sys
from pathlib import Path

import nibabel as nib
import numpy as np

VENTRICLE_LABELS = [4, 5, 43, 44, 14, 15]


def main(image_path: str, seg_path: str, out_dir: str) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)

    img = nib.as_closest_canonical(nib.load(image_path))
    seg = nib.as_closest_canonical(nib.load(seg_path))

    data = img.get_fdata(dtype=np.float32)
    nz = data[data > 0]
    lo, hi = np.percentile(nz, [0.5, 99.5])
    scaled = np.clip((data - lo) / (hi - lo), 0, 1) * 254 + 1  # 1..255, 0 reserved for background
    scaled[data <= 0] = 0
    out_img = nib.Nifti1Image(scaled.astype(np.uint8), img.affine)
    out_img.set_qform(img.affine, code=1)
    out_img.set_sform(img.affine, code=1)
    nib.save(out_img, out / "image.nii.gz")

    labels = np.asarray(seg.dataobj).astype(np.int16)
    labels[~np.isin(labels, VENTRICLE_LABELS)] = 0
    out_seg = nib.Nifti1Image(labels.astype(np.uint8), seg.affine)
    out_seg.set_qform(seg.affine, code=1)
    out_seg.set_sform(seg.affine, code=1)
    nib.save(out_seg, out / "ventricles.nii.gz")

    # Midline estimate: centre of mass in x of the lateral ventricles
    ijk = np.argwhere(np.isin(labels, [4, 43]))
    midline_x = float(nib.affines.apply_affine(seg.affine, ijk).mean(axis=0)[0]) if len(ijk) else 0.0

    case = {
        "id": out.name,
        "title": "TODO: case title",
        "modality": "MRI T1",
        "image": "image.nii.gz",
        "ventricleMask": "ventricles.nii.gz",
        "side": "right",
        "midlineX": round(midline_x, 1),
        "landmarks": {
            "kocher": [0, 0, 0],
            "target": [0, 0, 0],
            "nasion": [0, 0, 0],
        },
        "views": {"sagittalX": 0, "coronalY": 0},
        "attribution": "TODO: dataset licence/attribution",
    }
    case_path = out / "case.json"
    if case_path.exists():
        print(f"{case_path} exists; not overwriting landmarks.")
    else:
        case_path.write_text(json.dumps(case, indent=2))
    print(f"Wrote case to {out}. Image shape {data.shape}, voxel size {img.header.get_zooms()[:3]}")
    print(f"Estimated midline x = {midline_x:.1f} mm. Now set landmarks in case.json.")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print(__doc__)
        sys.exit(1)
    main(*sys.argv[1:])
