// Build a staged deployment from a project's source version. Deterministic: same source + same
// layers = same bundle bytes. No model calls.

import type { Store, DeploymentRow } from "../../../packages/core/src/store.ts";
import { buildBundle, DEFAULT_LAYERS, type Layers } from "../../../packages/builder/src/build.ts";

/** Layers proposed from the analysis, used until the owner changes them. */
export function proposedLayers(analysis: any): Layers {
  const unloaded = (analysis?.fonts?.requested ?? []).filter((f: string) => !(analysis?.fonts?.loaded ?? []).includes(f));
  return { ...DEFAULT_LAYERS, fonts: unloaded.some((f: string) => /^inter$/i.test(f)) ? ["inter"] : [] };
}

export function projectLayers(store: Store, projectId: string): Layers {
  const p = store.getProject(projectId)!;
  if (p.layers_json) return { ...DEFAULT_LAYERS, ...JSON.parse(p.layers_json) };
  const sv = p.latest_source_version_id ? store.getSourceVersion(p.latest_source_version_id) : undefined;
  return proposedLayers(sv?.analysis_json ? JSON.parse(sv.analysis_json) : undefined);
}

export function stageDeployment(store: Store, projectId: string, by: string, sourceVersionId?: string): DeploymentRow {
  const p = store.getProject(projectId);
  if (!p) throw new Error("Unknown project.");
  const svId = sourceVersionId ?? p.latest_source_version_id;
  if (!svId) throw new Error("Nothing imported yet.");
  const layers = projectLayers(store, p.id);
  const bundle = buildBundle(store.sourceFiles(svId), layers);
  return store.createDeployment(p.id, svId, layers, bundle.files, by);
}
