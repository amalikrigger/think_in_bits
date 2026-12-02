// The deploy gate's rule, kept free of side effects so it can be unit-tested.

export type WorkflowRun = { status: string; conclusion: string | null; headSha: string };

/** Why a commit may not be deployed, or null when CI passed for exactly this commit. */
export function ciGateProblem(runs: WorkflowRun[], sha: string): string | null {
  const forCommit = runs.filter((r) => r.headSha === sha);
  if (forCommit.length === 0) return `no BitBlitz CI run for ${sha.slice(0, 7)} yet: push the commit and wait for CI`;
  if (forCommit.some((r) => r.status === "completed" && r.conclusion === "success")) return null;
  if (forCommit.some((r) => r.status !== "completed")) return `CI for ${sha.slice(0, 7)} is still running: wait for it to finish`;
  return `CI failed for ${sha.slice(0, 7)}: fix it before deploying`;
}
