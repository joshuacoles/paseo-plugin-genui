// Syntax colouring for Code and Snippet: a small tokenizer per language family, no grammar
// library (genui ships its sources without runtime dependencies). It knows comments, strings,
// numbers, keywords, type-like names and called functions; anything else stays plain.

export type TokenKind = "plain" | "comment" | "string" | "number" | "keyword" | "type" | "function" | "property";

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
}

interface Family {
  readonly line: readonly string[];
  readonly block: readonly (readonly [string, string])[];
  readonly strings: readonly string[];
  /** Python's and others' """ and ''' strings. */
  readonly triple: boolean;
  readonly keywords: ReadonlySet<string>;
  /** Capitalised names read as types. */
  readonly types: boolean;
  /** `$name` and `@name` are part of a word (shell variables, decorators). */
  readonly sigils: string;
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/).filter(Boolean));

const JS = words(`
  abstract as async await break case catch class const continue debugger declare default delete do
  else enum export extends false finally for from function get if implements import in infer
  instanceof interface is keyof let namespace new null of private protected public readonly return
  satisfies set static super switch this throw true try type typeof undefined var void while with
  yield`);
const PY = words(`
  and as assert async await break class continue def del elif else except False finally for from
  global if import in is lambda match case None nonlocal not or pass raise return self True try while
  with yield`);
const RB = words(`
  alias and begin break case class def defined? do else elsif end ensure false for if in module next
  nil not or redo rescue retry return self super then true undef unless until when while yield
  attr_reader attr_accessor attr_writer private protected public require require_relative`);
const RS = words(`
  as async await break const continue crate dyn else enum extern false fn for if impl in let loop
  match mod move mut pub ref return self Self static struct super trait true type unsafe use where
  while Some None Ok Err`);
const GO = words(`
  break case chan const continue default defer else fallthrough for func go goto if import interface
  map package range return select struct switch type var nil true false`);
const SH = words(`
  if then else elif fi for while until do done case esac in function return local export set unset
  echo cd exit source readonly declare shift trap`);
const SQL = words(`
  select from where and or not insert into values update set delete create table alter drop index
  join left right inner outer full on as group by order having limit offset distinct union all null
  is in exists between like case when then else end primary key foreign references default with
  returning asc desc true false`);
const C_LIKE = words(`
  abstract auto bool boolean break case catch char class const continue default do double else enum
  extends false final finally float for fun func if implements import int interface internal let long
  namespace new null nil object override package private protected public return self short static
  struct super switch this throw throws true try typedef union unsigned val var void volatile when while`);
const YAML = words(`true false null yes no on off`);
const CSS = words(`important`);

const FAMILIES: Readonly<Record<string, Family>> = {
  js: { line: ["//"], block: [["/*", "*/"]], strings: ['"', "'", "`"], triple: false, keywords: JS, types: true, sigils: "$" },
  py: { line: ["#"], block: [], strings: ['"', "'"], triple: true, keywords: PY, types: true, sigils: "@" },
  rb: { line: ["#"], block: [["=begin", "=end"]], strings: ['"', "'"], triple: false, keywords: RB, types: true, sigils: "@$:" },
  rs: { line: ["//"], block: [["/*", "*/"]], strings: ['"'], triple: false, keywords: RS, types: true, sigils: "" },
  go: { line: ["//"], block: [["/*", "*/"]], strings: ['"', "`", "'"], triple: false, keywords: GO, types: true, sigils: "" },
  sh: { line: ["#"], block: [], strings: ['"', "'"], triple: false, keywords: SH, types: false, sigils: "$" },
  sql: { line: ["--"], block: [["/*", "*/"]], strings: ["'", '"'], triple: false, keywords: SQL, types: false, sigils: "" },
  c: { line: ["//"], block: [["/*", "*/"]], strings: ['"', "'"], triple: false, keywords: C_LIKE, types: true, sigils: "@" },
  json: { line: [], block: [], strings: ['"'], triple: false, keywords: YAML, types: false, sigils: "" },
  yaml: { line: ["#"], block: [], strings: ['"', "'"], triple: false, keywords: YAML, types: false, sigils: "" },
  css: { line: [], block: [["/*", "*/"]], strings: ['"', "'"], triple: false, keywords: CSS, types: false, sigils: "@-" },
};

const ALIASES: Readonly<Record<string, string>> = {
  js: "js", jsx: "js", mjs: "js", cjs: "js", javascript: "js", ts: "js", tsx: "js", mts: "js", cts: "js", typescript: "js",
  py: "py", python: "py",
  rb: "rb", ruby: "rb", rake: "rb", erb: "rb",
  rs: "rs", rust: "rs",
  go: "go", golang: "go",
  sh: "sh", bash: "sh", zsh: "sh", shell: "sh", console: "sh", fish: "sh",
  sql: "sql", psql: "sql", postgres: "sql", mysql: "sql", sqlite: "sql",
  c: "c", h: "c", cpp: "c", cc: "c", hpp: "c", java: "c", kt: "c", kotlin: "c", swift: "c", cs: "c", csharp: "c", scala: "c", dart: "c",
  json: "json", jsonc: "json", json5: "json",
  yaml: "yaml", yml: "yaml", toml: "yaml",
  css: "css", scss: "css", less: "css",
};

/** The language a file's extension or a fence's name stands for; null when it isn't one this colours. */
export function languageOf(nameOrPath: string | null | undefined): string | null {
  if (!nameOrPath) return null;
  const raw = nameOrPath.trim().toLowerCase();
  const ext = raw.includes(".") || raw.includes("/") ? (raw.split("/").pop() ?? "").split(".").pop() ?? "" : raw;
  return ALIASES[ext] ?? ALIASES[raw] ?? null;
}

const NUMBER = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)[a-zA-Z]*/;

function push(tokens: Token[], kind: TokenKind, text: string): void {
  if (text === "") return;
  const last = tokens[tokens.length - 1];
  if (last !== undefined && last.kind === kind) tokens[tokens.length - 1] = { kind, text: last.text + text };
  else tokens.push({ kind, text });
}

/** `code` as coloured tokens, in order; their texts join back to `code` exactly. */
export function highlight(code: string, language: string | null): Token[] {
  const family = language === null ? null : FAMILIES[language] ?? null;
  if (family === null) return code === "" ? [] : [{ kind: "plain", text: code }];
  const tokens: Token[] = [];
  const wordChar = new RegExp(`[A-Za-z0-9_${family.sigils.replace(/[-\\]/g, "\\$&")}]`);
  let i = 0;
  while (i < code.length) {
    const rest = code.slice(i, i + 8);
    const lineComment = family.line.find((start) => code.startsWith(start, i));
    if (lineComment !== undefined && !(family === FAMILIES.sh && lineComment === "#" && i > 0 && /\S/.test(code[i - 1]!) && code[i - 1] !== ";")) {
      const end = code.indexOf("\n", i);
      const stop = end === -1 ? code.length : end;
      push(tokens, "comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    const block = family.block.find(([start]) => code.startsWith(start, i));
    if (block !== undefined) {
      const end = code.indexOf(block[1], i + block[0].length);
      const stop = end === -1 ? code.length : end + block[1].length;
      push(tokens, "comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    const quote = family.strings.find((q) => rest.startsWith(q));
    if (quote !== undefined) {
      const delimiter = family.triple && code.startsWith(quote.repeat(3), i) ? quote.repeat(3) : quote;
      let j = i + delimiter.length;
      while (j < code.length && !code.startsWith(delimiter, j)) {
        // A plain quote ends at the line's end; backticks and triple quotes span lines.
        if (code[j] === "\n" && delimiter.length === 1 && quote !== "`") break;
        j += code[j] === "\\" ? 2 : 1;
      }
      const stop = Math.min(code.length, code.startsWith(delimiter, j) ? j + delimiter.length : j);
      const text = code.slice(i, stop);
      // A JSON key, or a YAML one, is a property rather than a value.
      const after = code.slice(stop).match(/^\s*:/);
      push(tokens, after && (language === "json" || language === "yaml") ? "property" : "string", text);
      i = stop;
      continue;
    }
    const prev = i > 0 ? code[i - 1]! : "";
    if (/[0-9.]/.test(code[i]!) && !wordChar.test(prev)) {
      const match = NUMBER.exec(code.slice(i));
      if (match !== null && match[0] !== ".") {
        push(tokens, "number", match[0]);
        i += match[0].length;
        continue;
      }
    }
    if (wordChar.test(code[i]!)) {
      let j = i + 1;
      while (j < code.length && wordChar.test(code[j]!)) j++;
      const word = code.slice(i, j);
      const lookup = language === "sql" ? word.toLowerCase() : word;
      const next = code.slice(j).match(/^\s*(\(|:(?!:))/);
      let kind: TokenKind = "plain";
      if (family.keywords.has(lookup)) kind = "keyword";
      else if (language === "yaml" && next?.[1] === ":" && /^\s*$/.test(code.slice(code.lastIndexOf("\n", i - 1) + 1, i).replace(/^\s*-\s*/, ""))) kind = "property";
      else if (next?.[1] === "(") kind = "function";
      else if (family.types && /^[A-Z][A-Za-z0-9_]*$/.test(word) && /[a-z]/.test(word)) kind = "type";
      push(tokens, kind, word);
      i = j;
      continue;
    }
    push(tokens, "plain", code[i]!);
    i++;
  }
  return tokens;
}

/** `highlight`, split at line breaks: one token list per line, for numbered views. */
export function highlightLines(code: string, language: string | null): Token[][] {
  const lines: Token[][] = [[]];
  for (const token of highlight(code, language)) {
    const parts = token.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part !== "") lines[lines.length - 1]!.push({ kind: token.kind, text: part });
    });
  }
  return lines;
}

/** Token colours, GitHub's, for light and dark surfaces. Plain text keeps the theme's ink. */
export const SYNTAX_LIGHT: Readonly<Record<Exclude<TokenKind, "plain">, string>> = {
  comment: "#6e7781",
  string: "#0a3069",
  number: "#0550ae",
  keyword: "#cf222e",
  type: "#953800",
  function: "#8250df",
  property: "#0550ae",
};

export const SYNTAX_DARK: Readonly<Record<Exclude<TokenKind, "plain">, string>> = {
  comment: "#8b949e",
  string: "#a5d6ff",
  number: "#79c0ff",
  keyword: "#ff7b72",
  type: "#ffa657",
  function: "#d2a8ff",
  property: "#79c0ff",
};
