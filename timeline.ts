// Timeline helpers for vidseek. Run bun test in this directory. 2026-12-24.
export function seconds(value: string) {
  if (!/^(?:\d+:){0,2}(?:\d+\.?\d*|\.\d+)$/.test(value))
    throw Error("Invalid time: " + value);
  const n = value.split(":").reduce((a, b, i) => {
    if (i && +b >= 60) throw Error("Invalid clock: " + value);
    return a * 60 + +b;
  }, 0);
  if (!Number.isFinite(n)) throw Error("Invalid time");
  return n;
}
export function positive(s: string, integer = false) {
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || (integer && !Number.isSafeInteger(n)))
    throw Error(
      "Expected positive " + (integer ? "integer" : "number") + ": " + s,
    );
  return n;
}
export function schedule(
  start: number,
  end: number,
  fps: number,
  limit: number,
) {
  if (!(end > start && start >= 0 && fps > 0))
    throw Error("Empty or reversed range");
  const count = Math.max(1, Math.ceil((end - start) * fps - 1e-9));
  if (count > limit || count > 100000)
    throw Error(
      count + " shots exceed limit. Reduce range or set --limit (max 100000)",
    );
  return Array.from({ length: count }, (_, i) => start + i / fps);
}
