import { describe, expect, it } from "vitest";
import { formMessage } from "./form";
import type { UiNode, Value } from "./types";

const node = (type: string, props: Record<string, Value>): UiNode =>
  ({ kind: "node", type, key: type, props }) as unknown as UiNode;
const bound = (name: string, value: Value) => ({ kind: "binding", name, value }) as unknown as Value;

describe("formMessage", () => {
  it("sends an EditableTable's rows, one line each", () => {
    const form = node("Form", {
      children: [
        node("EditableTable", {
          value: bound("rows", [
            { item: "Pizza", price: 24 },
            { item: "Wine", price: null },
          ]),
          label: "Items",
        }),
      ],
    });
    expect(formMessage(form)).toBe("Items:\n- item: Pizza · price: 24\n- item: Wine · price: —");
  });

  it("says an empty table is empty", () => {
    const form = node("Form", { children: [node("EditableTable", { value: bound("rows", []) })] });
    expect(formMessage(form)).toBe("rows: —");
  });
});

describe("formMessage sends what the fields show", () => {
  const send = (...fields: UiNode[]) => formMessage(node("Form", { children: fields }));

  it("keeps Slider and Stepper inside their range", () => {
    expect(send(node("Slider", { value: bound("budget", 0), min: 500, max: 5000, label: "Budget" }))).toBe("Budget: 500");
    expect(send(node("Stepper", { value: bound("guests", 0), min: 1, label: "Guests" }))).toBe("Guests: 1");
  });

  it("rounds a Rating to whole stars, and an unrated one is no answer", () => {
    expect(send(node("Rating", { value: bound("r", 3.5), label: "Rating" }))).toBe("Rating: 4");
    expect(send(node("Rating", { value: bound("r", 0), label: "Rating" }))).toBe("Rating: —");
  });

  it("keeps the decimals of a fine step", () => {
    expect(send(node("Slider", { value: bound("x", 0.125), min: 0, max: 1, step: 0.005, label: "X" }))).toBe("X: 0.125");
  });

  it("names OptionCards picks by their titles", () => {
    const options = [{ value: "a", title: "Plan A" }, { value: "b", title: "Plan B" }];
    expect(send(node("OptionCards", { value: bound("plan", "a"), options, label: "Plan" }))).toBe("Plan: Plan A");
    expect(send(node("OptionCards", { value: bound("plans", ["a", "b"]), options, label: "Plans" }))).toBe("Plans: Plan A, Plan B");
  });
});
