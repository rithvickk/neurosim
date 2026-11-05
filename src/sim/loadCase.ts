import { loadNifti } from '../core/niftiLoader';
import { generatePhantomCase } from '../core/phantom';
import { type CaseManifest, type LoadedCase, FREESURFER_VENTRICLE_LABELS } from './caseTypes';

/**
 * Load a case from /cases/<id>/case.json. Falls back to the synthetic phantom
 * when no real case has been imported yet (so the app always runs).
 */
export async function loadCase(caseId: string): Promise<{ case: LoadedCase; warning?: string }> {
  const base = `${import.meta.env.BASE_URL}cases/${caseId}/`;
  let manifest: CaseManifest;
  try {
    const res = await fetch(`${base}case.json`);
    if (!res.ok) throw new Error(String(res.status));
    // Vite's dev server returns index.html for missing files, so parse defensively.
    manifest = (await res.json()) as CaseManifest;
  } catch {
    return {
      case: generatePhantomCase(),
      warning: `No case found at public/cases/${caseId}/case.json — showing the synthetic phantom. See docs/DATA.md to import real MRI.`,
    };
  }

  const [image, mask] = await Promise.all([
    loadNifti(base + manifest.image),
    loadNifti(base + manifest.ventricleMask, { isLabelMap: true }),
  ]);
  manifest.ventricleLabels ??= FREESURFER_VENTRICLE_LABELS;
  return { case: { manifest, image, mask, isPhantom: false } };
}
