import { loadNifti } from '../core/niftiLoader';
import { generatePhantomCase } from '../core/phantom';
import { type CaseManifest, type LoadedCase, FREESURFER_LABELS } from './caseTypes';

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
      warning: `No case found at public/cases/${caseId}/case.json — showing the synthetic phantom. See docs/DATA.md to import real imaging.`,
    };
  }

  const { fatal, landmarks } = validateManifest(manifest);
  if (fatal.length) throw new Error(`case.json: ${fatal.join('; ')}`);
  const [image, segmentation] = await Promise.all([
    loadNifti(base + manifest.image),
    loadNifti(base + manifest.segmentation, { isLabelMap: true }),
  ]);
  manifest.labels = { ...FREESURFER_LABELS, ...manifest.labels };
  const warning = landmarks.length
    ? `Landmark setup mode: ${landmarks.join('; ')}. Hover over the images to read RAS coordinates, enter them in case.json, then reload. Scoring is off until then.`
    : undefined;
  return { case: { manifest, image, segmentation, isPhantom: false }, warning };
}

export const landmarksSet = (m: CaseManifest) => !isZero(m.landmarks?.kocher) && !isZero(m.landmarks?.target);
const isZero = (v?: readonly number[]) => !v || v.length !== 3 || v.every((c) => c === 0);

/**
 * Catch common case.json mistakes with readable messages.
 * `fatal` problems stop loading; missing `landmarks` only disable scoring,
 * so the app can still be opened to measure them.
 */
export function validateManifest(m: CaseManifest) {
  const fatal: string[] = [];
  if (!m.image) fatal.push('"image" is missing');
  if (!m.segmentation) fatal.push('"segmentation" is missing');
  if (m.side !== 'right' && m.side !== 'left') fatal.push('"side" must be "right" or "left"');
  const landmarks: string[] = [];
  if (isZero(m.landmarks?.kocher)) landmarks.push('landmarks.kocher is not set');
  if (isZero(m.landmarks?.target)) landmarks.push('landmarks.target is not set');
  return { fatal, landmarks };
}
