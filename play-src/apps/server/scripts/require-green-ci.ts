import { execFileSync } from "node:child_process";
import { ciGateProblem, type WorkflowRun } from "./ci-gate";

// Run by `deploy:production` before `wrangler deploy`: production only gets a commit whose
// BitBlitz CI run on GitHub passed (SHIP_READINESS gate A for S2). Needs the `gh` CLI, signed in.
// Rollback does not go through this gate, so going back is never blocked.

const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
let runs: WorkflowRun[];
try {
  const out = execFileSync(
    "gh",
    ["run", "list", "--repo", "amalikrigger/think_in_bits", "--workflow", "BitBlitz", "--commit", sha, "--json", "status,conclusion,headSha", "--limit", "20"],
    { encoding: "utf8" },
  );
  runs = JSON.parse(out) as WorkflowRun[];
} catch {
  console.error("Deploy stopped: couldn't ask GitHub about CI (is `gh` installed and signed in?).");
  process.exit(1);
}

const problem = ciGateProblem(runs, sha);
if (problem) {
  console.error(`Deploy stopped: ${problem}.`);
  process.exit(1);
}
console.log(`CI passed for ${sha.slice(0, 7)}.`);
