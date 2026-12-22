import assert from "node:assert/strict";
import test from "node:test";
import { quotePrice } from "../src/pricing.ts";

test("free tier keeps the list price", () => {
  assert.equal(quotePrice(1999, "free"), 1999);
});

test("pro tier applies 10% off", () => {
  assert.equal(quotePrice(2000, "pro"), 1800);
});

test("enterprise tier applies 25% off", () => {
  assert.equal(quotePrice(1999, "enterprise"), 1499);
});

test("rejects negative prices", () => {
  assert.throws(() => quotePrice(-1, "free"), /non-negative/);
});
