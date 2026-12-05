import { describe, expect, it } from "vitest";
import { failuresFirst, type TestCase } from "./test-results";

const test = (name: string, status: TestCase["status"]) => ({ name, status }) as unknown as TestCase;

describe("failuresFirst", () => {
  it("puts failures, then skips, before passes, each in report order", () => {
    const tests = [test("a", "passed"), test("b", "failed"), test("c", "skipped"), test("d", "passed"), test("e", "failed")];
    expect(failuresFirst(tests).map((t) => t.name)).toEqual(["b", "e", "c", "a", "d"]);
  });
});
