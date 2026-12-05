import { describe, expect, it } from "vitest";
import { highlight, highlightLines, languageOf, type TokenKind } from "./highlight";

const kinds = (code: string, language: string) =>
  highlight(code, language)
    .filter((t) => t.kind !== "plain")
    .map((t) => `${t.kind}:${t.text}`);

describe("languageOf", () => {
  it("reads fence names and file extensions", () => {
    expect(languageOf("ts")).toBe("js");
    expect(languageOf("server/data-source.ts")).toBe("js");
    expect(languageOf("Python")).toBe("py");
    expect(languageOf("app/models/user.rb")).toBe("rb");
    expect(languageOf("notes.md")).toBeNull();
    expect(languageOf(null)).toBeNull();
  });
});

describe("highlight", () => {
  it("joins back to the code exactly", () => {
    const code = 'const x = "a\\"b"; // done\nfoo(1.5e3)';
    expect(highlight(code, "js").map((t) => t.text).join("")).toBe(code);
  });

  it("colours TypeScript", () => {
    expect(kinds('export async function load(id: string): Promise<User> { return fetch(`/u/${id}`); } // ok', "js")).toEqual([
      "keyword:export",
      "keyword:async",
      "keyword:function",
      "function:load",
      "type:Promise",
      "type:User",
      "keyword:return",
      "function:fetch",
      "string:`/u/${id}`",
      "comment:// ok",
    ]);
  });

  it("colours Python, triple quotes and all", () => {
    expect(kinds('def f(x):\n    """Doc."""\n    return None  # nothing', "py")).toEqual([
      "keyword:def",
      "function:f",
      'string:"""Doc."""',
      "keyword:return",
      "keyword:None",
      "comment:# nothing",
    ]);
  });

  it("reads SQL keywords in any case and -- comments", () => {
    expect(kinds("SELECT id FROM users -- all\nwhere id = 3", "sql")).toEqual([
      "keyword:SELECT",
      "keyword:FROM",
      "comment:-- all",
      "keyword:where",
      "number:3",
    ]);
  });

  it("tells JSON keys from values", () => {
    expect(kinds('{"name": "genui", "n": 2, "ok": true}', "json")).toEqual([
      'property:"name"',
      'string:"genui"',
      'property:"n"',
      "number:2",
      'property:"ok"',
      "keyword:true",
    ]);
  });

  it("leaves unknown languages plain", () => {
    expect(highlight("anything at all", null)).toEqual([{ kind: "plain", text: "anything at all" }]);
  });

  it("keeps a block comment's lines apart for a numbered view", () => {
    const lines = highlightLines("/* a\n b */\nx", "js");
    expect(lines.map((line) => line.map((t) => t.kind as TokenKind))).toEqual([["comment"], ["comment"], ["plain"]]);
  });
});
