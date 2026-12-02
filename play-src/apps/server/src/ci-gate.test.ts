import { describe, expect, it } from "vitest";
import { ciGateProblem } from "../scripts/ci-gate";

const sha = "afd95da2f61f23b202af8948358bcb700de4a8a8";
const run = (status: string, conclusion: string | null, headSha = sha) => ({ status, conclusion, headSha });

describe("deploy gate: CI must have passed for this exact commit", () => {
  it("allows a commit with a successful run", () => {
    expect(ciGateProblem([run("completed", "failure"), run("completed", "success")], sha)).toBeNull();
  });
  it("refuses a commit with no run (not pushed yet)", () => {
    expect(ciGateProblem([], sha)).toContain("no BitBlitz CI run");
  });
  it("refuses while CI is still running", () => {
    expect(ciGateProblem([run("in_progress", null)], sha)).toContain("still running");
  });
  it("refuses a failed run", () => {
    expect(ciGateProblem([run("completed", "failure")], sha)).toContain("CI failed");
  });
  it("ignores runs for other commits", () => {
    expect(ciGateProblem([run("completed", "success", "0000000")], sha)).toContain("no BitBlitz CI run");
  });
});
