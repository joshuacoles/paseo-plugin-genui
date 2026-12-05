// What a Form sends: one user message with a `label: value` line per field.
import { cardOptions } from "../logic/choose-logic";
import { decimals, stepRange, stepperValue } from "../logic/fieldLogic";
import { finiteNumber } from "../logic/values";
import type { ComponentName } from "./catalog";
import type { Binding, UiNode, Value } from "./types";

/** The inputs a Form collects, in any layout inside it. */
const FIELDS: Partial<Record<ComponentName, true>> = {
  Slider: true,
  Stepper: true,
  Toggle: true,
  Choice: true,
  Radio: true,
  Select: true,
  Checklist: true,
  ListEditor: true,
  Input: true,
  TextArea: true,
  DateInput: true,
  Rating: true,
  OptionCards: true,
  // Only a bound Swatches is a field; a palette has no value to send.
  Swatches: true,
  EditableTable: true,
};

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function isNode(value: Value): value is UiNode {
  return typeof value === "object" && value !== null && "kind" in value && value.kind === "node";
}

function isBinding(value: Value | undefined): value is Binding {
  return typeof value === "object" && value !== null && "kind" in value && value.kind === "binding";
}

/** A field value as message text; "" when empty. */
function answer(value: Value): string {
  if (value === null) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isFinite(value) ? NUMBER.format(value) : "";
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(answer).filter((item) => item !== "").join(", ");
  return JSON.stringify(value);
}

/**
 * The value a field shows, which is the one to send: a Slider or Stepper inside its range (an
 * unset Slider from 500 to 5000 shows 500, not 0), a Rating in whole stars (an unrated one, 0, is
 * no answer), OptionCards by their titles rather than their hidden values.
 */
function shownValue(field: UiNode, value: Value): Value {
  const props = field.props;
  switch (field.type) {
    case "Slider": {
      const min = finiteNumber(props.min) ?? 0;
      const max = Math.max(min, finiteNumber(props.max) ?? 100);
      return Math.min(max, Math.max(min, finiteNumber(value) ?? min));
    }
    case "Stepper":
      return stepperValue(value, stepRange(props.min, props.max, props.step));
    case "Rating": {
      const stars = Math.round(finiteNumber(value) ?? 0);
      return stars === 0 ? null : stars;
    }
    case "OptionCards": {
      const options = cardOptions(props.options) ?? [];
      const title = (picked: Value) => options.find((option) => option.value === picked)?.title ?? picked;
      return Array.isArray(value) ? value.map(title) : title(value);
    }
    default:
      return value;
  }
}

/** A number with as many decimals as its field's step has (0.125 with step 0.005, not 0.13). */
function numberAnswer(value: number, field: UiNode): string {
  if (!Number.isFinite(value)) return "—";
  const step = finiteNumber(field.props.step);
  const places = Math.min(10, Math.max(2, step === null ? 0 : decimals(step), decimals(value)));
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: places }).format(value);
}

/** An EditableTable's rows, one line each: `- item: Pizza · price: 24`. */
function tableAnswer(prompt: string, rows: Value): string[] {
  const items = Array.isArray(rows) ? rows.filter((row) => typeof row === "object" && row !== null && !Array.isArray(row)) : [];
  if (items.length === 0) return [`${prompt} —`];
  return [
    prompt,
    ...items.map(
      (row) =>
        `- ${Object.entries(row as Record<string, Value>)
          .map(([key, cell]) => `${key}: ${answer(cell) || "—"}`)
          .join(" · ")}`,
    ),
  ];
}

/** One `label: value` line per field, in document order, at any depth. */
function collect(value: Value, lines: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, lines);
    return;
  }
  if (!isNode(value)) return;
  const binding = value.props.value;
  if (value.type !== "Error" && value.type !== "Loading" && FIELDS[value.type] && isBinding(binding)) {
    const label = typeof value.props.label === "string" ? value.props.label.trim() : "";
    const given = shownValue(value, binding.value);
    const name = label || binding.name;
    // A label that is a question or ends in a colon already reads as a prompt.
    const prompt = `${name}${/[?:]$/.test(name) ? "" : ":"}`;
    if (value.type === "EditableTable") {
      lines.push(...tableAnswer(prompt, given));
      return;
    }
    lines.push(`${prompt} ${typeof given === "number" ? numberAnswer(given, value) : answer(given) || "—"}`);
    return;
  }
  for (const prop of Object.values(value.props)) collect(prop, lines);
}

/** The message a Form's submit sends: `label: value` per field inside it (label, else state name; lists joined; Yes/No; empty "—"). */
export function formMessage(form: UiNode): string {
  const lines: string[] = [];
  collect(form.props.children ?? null, lines);
  return lines.join("\n");
}
