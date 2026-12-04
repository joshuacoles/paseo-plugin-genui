// What a Table knows about its cells: which columns hold numbers (right-aligned, tabular, with
// thousands separators), and the order of its rows when a column is sorted.
import { formatNumber } from "./values";

/** A cell with nothing in it: sorted last, and no reason to call a column text. */
export function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && /^\s*(|—|–|-|n\/a)\s*$/i.test(value));
}

const NUMERIC_TEXT = /^\s*[$€£¥]?\s*([-+−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[-+−]?\.\d+)\s*(%|[a-zA-Zµ]{1,3})?\s*$/;

/**
 * The number a cell holds: a number, or text that is one as people write it (`1,234`, `$12.50`,
 * `45%`, `−3`, `120 ms`); null for anything else.
 */
export function cellNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const match = NUMERIC_TEXT.exec(value);
  if (!match) return null;
  const parsed = Number(match[1]!.replace(/,/g, "").replace("−", "-"));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Whether each column holds numbers: at least one, and nothing else but blanks. */
export function numericColumns(rows: readonly (readonly unknown[])[], count: number, isText: (value: unknown) => boolean): boolean[] {
  return Array.from({ length: count }, (_, col) => {
    let numbers = 0;
    for (const row of rows) {
      const cell = row[col];
      if (isBlank(cell)) continue;
      // A component in a cell (a Badge, a Sparkline) isn't a number to align or sort by.
      if (!isText(cell) || cellNumber(cell) === null) return false;
      numbers++;
    }
    return numbers > 0;
  });
}

/** A cell as the table prints it: numbers with thousands separators, text as written. */
export function cellText(value: unknown): string {
  if (typeof value === "number") return Number.isFinite(value) ? formatNumber(value) : String(value);
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : String(value);
}

export type SortDirection = "asc" | "desc";

/** The next sort after a tap on a column's header: ascending, then descending, then none. */
export function nextSort(
  current: { column: number; direction: SortDirection } | null,
  column: number,
): { column: number; direction: SortDirection } | null {
  if (current === null || current.column !== column) return { column, direction: "asc" };
  return current.direction === "asc" ? { column, direction: "desc" } : null;
}

/**
 * The order of the rows sorted by `column`: by number in a numeric column, by text (natural,
 * case-insensitive) otherwise; blanks and components last whichever way; ties keep their order.
 */
export function sortedOrder(
  rows: readonly (readonly unknown[])[],
  column: number,
  direction: SortDirection,
  numeric: boolean,
  isText: (value: unknown) => boolean,
): number[] {
  const sign = direction === "asc" ? 1 : -1;
  const key = (row: readonly unknown[]): number | string | null => {
    const cell = row[column];
    if (isBlank(cell) || !isText(cell)) return null;
    return numeric ? cellNumber(cell) : cellText(cell);
  };
  const keys = rows.map(key);
  return rows
    .map((_, index) => index)
    .sort((a, b) => {
      const ka = keys[a] ?? null;
      const kb = keys[b] ?? null;
      if (ka === null || kb === null) return ka === kb ? a - b : ka === null ? 1 : -1;
      const order =
        typeof ka === "number" && typeof kb === "number"
          ? ka - kb
          : String(ka).localeCompare(String(kb), undefined, { numeric: true, sensitivity: "base" });
      return order !== 0 ? order * sign : a - b;
    });
}
