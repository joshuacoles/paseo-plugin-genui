import { describe, expect, it } from "vitest";
import { rankRuns, readBenchmark } from "./benchmark";

describe("Benchmark direction", () => {
  const rows = (value: unknown) => {
    const result = readBenchmark(value as never);
    if (!result.ok || result.report.kind !== "compare") throw new Error("expected a before/after report");
    return result.report.rows;
  };

  it("reads a rate as better higher, a time as better lower", () => {
    const [throughput, latency, loops] = rows([
      { name: "requests", before: 1000, after: 1300, unit: "ops/s" },
      { name: "p95", before: 120, after: 90, unit: "ms" },
      { name: "event loops", before: 10, after: 12, unit: "ms" },
    ]);
    expect(throughput!.verdict).toBe("better");
    expect(latency!.verdict).toBe("better");
    expect(loops!.verdict).toBe("worse");
  });
});

describe("rankRuns", () => {
  it("never calls a failed run the fastest", () => {
    const run = (name: string, mean: number, failed: boolean) => ({ name, mean, error: null, failed }) as never;
    const ranked = rankRuns([run("broken", 0.1, true), run("a", 2, false), run("b", 4, false)]);
    expect(ranked.map((r) => r.name)).toEqual(["a", "b", "broken"]);
    expect(ranked[0]!.ratio).toBe(1);
  });
});
