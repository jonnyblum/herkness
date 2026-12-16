// Build a staged deployment from a project's source version. Deterministic: same source + same
// layers = same bundle bytes. No model calls.

import type { Store, DeploymentRow } from "../../../packages/core/src/store.ts";
import { buildBundle, DEFAULT_LAYERS, fontIdFor, type Layers } from "../../../packages/builder/src/build.ts";
import { buildReactArtifact } from "./react-build.ts";
import { captureFiles, compare, sanity, type Capture, type Verdict } from "./verify.ts";

/** Layers proposed from the analysis, used until the owner changes them. */
export function proposedLayers(analysis: any): Layers {
  const unloaded = (analysis?.fonts?.requested ?? []).filter((f: string) => !(analysis?.fonts?.loaded ?? []).includes(f));
  // Every requested-but-unloaded font we have in the library gets served.
  return { ...DEFAULT_LAYERS, fonts: [...new Set(unloaded.map((f: string) => fontIdFor(f)).filter(Boolean) as string[])] };
}

export function projectLayers(store: Store, projectId: string): Layers {
  const p = store.getProject(projectId)!;
  if (p.layers_json) return { ...DEFAULT_LAYERS, ...JSON.parse(p.layers_json) };
  const sv = p.latest_source_version_id ? store.getSourceVersion(p.latest_source_version_id) : undefined;
  return proposedLayers(sv?.analysis_json ? JSON.parse(sv.analysis_json) : undefined);
}

/** The servable files for a source version: as is for HTML; compiled for React components. */
export async function servableFiles(store: Store, sourceVersionId: string, title: string) {
  const sv = store.getSourceVersion(sourceVersionId)!;
  const files = store.sourceFiles(sourceVersionId);
  return sv.format === "react-component" ? (await buildReactArtifact(files, title)).files : files;
}

export async function stageDeployment(store: Store, projectId: string, by: string, sourceVersionId?: string): Promise<DeploymentRow> {
  const p = store.getProject(projectId);
  if (!p) throw new Error("Unknown project.");
  const svId = sourceVersionId ?? p.latest_source_version_id;
  if (!svId) throw new Error("Nothing imported yet.");
  const layers = projectLayers(store, p.id);
  const bundle = buildBundle(await servableFiles(store, svId, p.name), layers);
  return store.createDeployment(p.id, svId, layers, bundle.files, by);
}

// ---- verification ----

function filesOf(store: Store, deploymentId: string) {
  const rows = store.db.prepare("SELECT path, content_type, sha256 FROM deployment_files WHERE deployment_id = ?").all(deploymentId) as Array<{ path: string; content_type: string; sha256: string }>;
  return new Map(rows.map(r => [r.path, { bytes: new Uint8Array(store.getBlob(r.sha256)), contentType: r.content_type }]));
}

export interface VerifyReport extends Omit<Verdict, "diffImage"> {
  reference: string;             // what it was compared with
  screenshot: string;            // blob hash of the candidate's screenshot
  diff?: string;                 // blob hash of the diff image
  signature: Capture["signature"];
  settings: Record<string, unknown>;
  at: string;
}

/**
 * Render a deployment and compare it with its reference: the live deployment if there is one,
 * otherwise the artifact's own source rendered without our layer (the original).
 */
export async function verifyDeployment(store: Store, deploymentId: string): Promise<VerifyReport> {
  const d = store.getDeployment(deploymentId)!;
  const p = store.getProject(d.project_id)!;
  const sv = store.getSourceVersion(d.source_version_id)!;
  const frozenTime = sv.acquired_at as string;
  const cand = await captureFiles(filesOf(store, d.id), { frozenTime });

  let ref: Capture, reference: string;
  if (p.live_deployment_id && p.live_deployment_id !== d.id) {
    const live = store.getDeployment(p.live_deployment_id)!;
    const liveSv = store.getSourceVersion(live.source_version_id)!;
    ref = await captureFiles(filesOf(store, live.id), { frozenTime: liveSv.acquired_at });
    reference = `live deployment ${live.id}`;
  } else {
    // The original: the artifact's own files with nothing of ours (React: compiled, with only the sandbox shim).
    const own = await servableFiles(store, d.source_version_id, p.name);
    const original = sv.format === "react-component"
      ? new Map(buildBundle(own, { fonts: [], hide: [], shim: true }).files.map(f => [f.path, { bytes: f.bytes, contentType: f.contentType }]))
      : new Map(own.map(f => [f.path, { bytes: f.bytes, contentType: f.contentType }]));
    ref = await captureFiles(original, { frozenTime });
    reference = "the original artifact, rendered without assignlink's layer";
  }

  // Against the unwrapped original, serving a font is a deliberate change: pixels will differ
  // wherever the original fell back to a system font. Structure must still match exactly.
  const layers = JSON.parse(d.layers_json) as Layers;
  const fontOnly = reference.startsWith("the original") && layers.fonts.length > 0 && layers.hide.length === 0;
  const v = compare(ref, cand, fontOnly ? { visualIsExpected: `expected: assignlink serves ${layers.fonts.join(", ")} where the original used each viewer's system font` } : {});
  const extra = sanity(cand).filter(s => !v.problems.includes(s));
  const problems = [...v.problems, ...extra];
  const status = problems.length ? "fail" : v.status;
  const report: VerifyReport = {
    status, summary: problems.length && v.status !== "fail" ? `Failed: ${problems[0]}` : v.summary,
    problems, changes: v.changes, notes: v.notes, visualDiffRatio: v.visualDiffRatio,
    reference, screenshot: store.putBlob(cand.screenshot), diff: v.diffImage ? store.putBlob(v.diffImage) : undefined,
    signature: cand.signature, settings: cand.settings, at: new Date().toISOString(),
  };
  store.setDeploymentVerification(d.id, status === "fail" ? "failed" : "verified", report);
  store.audit("assignlink", `deployment.verify_${status}`, p.id, { deploymentId: d.id, summary: report.summary });
  return report;
}

/**
 * The re-import path: build, verify, and publish automatically only when nothing changed in a
 * way a person should look at. First publish always waits for the owner.
 */
export async function stageVerifyMaybePromote(store: Store, projectId: string, by: string, sourceVersionId?: string, opts: { allowPromote?: boolean } = {}) {
  const d = await stageDeployment(store, projectId, by, sourceVersionId);
  let report: VerifyReport | undefined, verifyError = "";
  try { report = await withTimeout(verifyDeployment(store, d.id), 90_000); }
  catch (e) { verifyError = (e as Error).message; store.audit("assignlink", "deployment.verify_error", projectId, { deploymentId: d.id, error: verifyError }); }
  const p = store.getProject(projectId)!;
  let promoted = false;
  // One message and it's hosted: a version that passes goes live, whoever it's shared with
  // (access is enforced when it's opened). Anything that differs waits for a person.
  if (report?.status === "pass" && opts.allowPromote !== false) {
    store.promote(projectId, d.id, p.live_deployment_id ? "assignlink (verified re-import)" : "assignlink (verified first publish)");
    promoted = true;
  }
  return { deployment: d, report, verifyError, promoted, wasLive: Boolean(p.live_deployment_id) };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`verification timed out after ${ms / 1000}s`)), ms))]);
}
