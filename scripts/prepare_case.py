"""
Prepare a NeuroSim case from a raw head scan and a SynthSeg/FreeSurfer segmentation.

    pip install nibabel numpy
    python scripts/prepare_case.py <scan.nii.gz> <seg.nii.gz> public/cases/default [--ct] [--voxel 1.0]

    --voxel 1.0 resamples to 1 mm isotropic (needs: pip install scipy). Use it for
    high-res sources such as Colin27 2008 (0.5 mm, about 290 MB): 8x smaller, still sharp in the viewer.

What it does:
  1. Reorients both images to RAS+ (what the browser viewer assumes for screen orientation).
  2. MRI: rescales intensities to uint8 (0.5-99.5 percentiles), about 4x smaller to download.
     CT (--ct): keeps true Hounsfield units as int16, so the Brain/Subdural/Bone presets are correct.
  3. Writes the whole segmentation as uint8 (labels <= 255). Scoring uses all of it:
     ventricles (hit), deep nuclei/brainstem (eloquent), extra-axial CSF, and brain vs outside.
  4. Writes image.nii.gz, segmentation.nii.gz and a case.json with TODO landmarks
     (an existing case.json is never overwritten).

Then place the landmarks by hovering in the app (RAS mm coordinates are shown in the footer).
"""
import argparse
import json
from pathlib import Path

import nibabel as nib
import numpy as np

LATERAL_VENTRICLES = [4, 43]


def save(data: np.ndarray, affine: np.ndarray, path: Path) -> None:
    out = nib.Nifti1Image(data, affine)
    out.set_qform(affine, code=1)
    out.set_sform(affine, code=1)
    nib.save(out, path)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("scan")
    ap.add_argument("segmentation")
    ap.add_argument("out_dir")
    ap.add_argument("--ct", action="store_true", help="input is CT in Hounsfield units: keep HU")
    ap.add_argument("--voxel", type=float, default=None, help="resample to this isotropic voxel size in mm")
    args = ap.parse_args()

    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)

    img = nib.as_closest_canonical(nib.load(args.scan))
    seg = nib.as_closest_canonical(nib.load(args.segmentation))
    if img.ndim == 4:
        img = img.slicer[..., 0]
    if args.voxel:
        from nibabel.processing import resample_to_output  # requires scipy
        img = resample_to_output(img, voxel_sizes=args.voxel, order=1)
        seg = resample_to_output(seg, voxel_sizes=args.voxel, order=0)  # nearest: keep labels intact
    data = img.get_fdata(dtype=np.float32)

    if args.ct:
        save(np.clip(data, -1024, 3071).astype(np.int16), img.affine, out / "image.nii.gz")
        scalp_threshold = -200.0  # HU: air is about -1000, skin about 0
    else:
        nz = data[data > 0]
        lo, hi = np.percentile(nz, [0.5, 99.5])
        scaled = np.clip((data - lo) / (hi - lo), 0, 1) * 254 + 1  # 1..255, 0 = background
        scaled[data <= 0] = 0
        save(scaled.astype(np.uint8), img.affine, out / "image.nii.gz")
        # Otsu-like guess: halfway between background and median head intensity.
        head = scaled[scaled > 10]
        scalp_threshold = float(np.median(head) * 0.5) if head.size else 60.0

    labels = np.asarray(seg.dataobj)
    if labels.max() > 255:
        raise SystemExit("Segmentation has labels > 255 (did you run SynthSeg with --parc?). Run without --parc.")
    save(labels.astype(np.uint8), seg.affine, out / "segmentation.nii.gz")

    ijk = np.argwhere(np.isin(labels, LATERAL_VENTRICLES))
    midline_x = float(nib.affines.apply_affine(seg.affine, ijk).mean(axis=0)[0]) if len(ijk) else 0.0

    case = {
        "id": out.name,
        "title": "TODO: case title",
        "modality": "CT" if args.ct else "MRI T1",
        "image": "image.nii.gz",
        "segmentation": "segmentation.nii.gz",
        "side": "right",
        "midlineX": round(midline_x, 1),
        "landmarks": {"kocher": [0, 0, 0], "target": [0, 0, 0], "nasion": [0, 0, 0]},
        "views": {"sagittalX": round(midline_x + 15, 1), "coronalY": 0},
        "scalpThreshold": round(scalp_threshold, 1),
        "attribution": "TODO: dataset licence/attribution",
    }
    case_path = out / "case.json"
    if case_path.exists():
        print(f"{case_path} exists; leaving it unchanged.")
    else:
        case_path.write_text(json.dumps(case, indent=2))
    print(f"Wrote {out}. Shape {data.shape}, voxel size {tuple(round(float(z), 2) for z in img.header.get_zooms()[:3])} mm")
    print(f"Estimated midline x = {midline_x:.1f} mm. Next: set landmarks.kocher and landmarks.target in case.json.")


if __name__ == "__main__":
    main()
