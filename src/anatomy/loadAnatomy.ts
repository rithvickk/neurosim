import { type ModelManifest, loadGltfAnatomy } from './gltfModel';
import { loadProceduralAnatomy } from './procedural';
import type { AnatomyModel } from './types';

/**
 * Load public/models/<id>/model.json (a real anatomical model). Falls back to
 * the procedural placeholder head when none has been imported yet.
 */
export async function loadAnatomy(id: string): Promise<{ anatomy: AnatomyModel; warning?: string }> {
  const base = `${import.meta.env.BASE_URL}models/${id}/`;
  let manifest: ModelManifest | null = null;
  try {
    const res = await fetch(`${base}model.json`);
    // Vite's dev server answers missing files with index.html, so parse defensively.
    if (res.ok) manifest = (await res.json()) as ModelManifest;
  } catch {
    manifest = null;
  }
  if (!manifest) {
    return {
      anatomy: await loadProceduralAnatomy(),
      warning: `Placeholder anatomy: no model at public/models/${id}/model.json. See docs/MODELS.md to import a real anatomical model.`,
    };
  }
  const { anatomy, warnings } = await loadGltfAnatomy(base, manifest);
  return { anatomy, warning: warnings.length ? `Model loaded with issues: ${warnings.join('; ')}.` : undefined };
}
