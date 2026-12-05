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
