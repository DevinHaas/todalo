import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Pricing } from "./pricing";

const html = (foundersLeft: number | null) => renderToString(createElement(Pricing, { foundersLeft }));

describe("Pricing founder offer", () => {
  it("shows the live seats left from Stripe", () => {
    expect(html(13)).toContain("13 of 100 left");
  });
  it("falls back to the full Lifetime price once sold out", () => {
    const out = html(0);
    expect(out).not.toContain("of 100 left");
    expect(out).toContain("One payment, yours for good");
    expect(out).toContain(">149<");
  });
  it("shows yearly Pro with cents and its saving against monthly", () => {
    const out = html(null);
    expect(out).toContain(">2.50<");
    expect(out).toContain("Billed CHF 30 once a year");
    expect(out).toContain("Save 50%");
  });
  it("shows the offer without a count before Stripe is connected", () => {
    expect(html(null)).toContain("−50% for the first 100");
  });
});
