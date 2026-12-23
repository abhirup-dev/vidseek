// Offline time and sampling regression tests. bun test • 2026-12-24.
import { test, expect } from "bun:test";
import { seconds, positive, schedule } from "./timeline";
test("half-open ranges chain without overlap", () => {
  expect(schedule(10, 20, 0.5, 5)).toEqual([10, 12, 14, 16, 18]);
  expect(schedule(20, 21, 0.5, 5)).toEqual([20]);
});
test("frame stride and fractional endpoint", () => {
  expect(schedule(0, 1, 30 / 2, 15)).toHaveLength(15);
  expect(schedule(1.1, 1.4, 10, 3)).toHaveLength(3);
  expect(schedule(5, 5.35, 15, 6)).toHaveLength(6);
});
test("clocks", () => {
  expect(seconds("01:02:03.4")).toBe(3723.4);
  for (const bad of ["", "1:60", "-1", "NaN", "Infinity"])
    expect(() => seconds(bad)).toThrow();
});
test("limits and invalid cadence", () => {
  expect(() => schedule(0, 3, 2, 5)).toThrow();
  expect(() => schedule(2, 1, 2, 5)).toThrow();
  expect(() => positive("0")).toThrow();
  expect(() => positive(".5", true)).toThrow();
});
