import { describe, expect, it } from "vitest";
import { atEnd, fitsScreen, rangeOfSteps, smoothJump, stepAtOrBefore } from "../src/core/smooth";

const V = 1000;
const range = { start: 100, end: 2100 };

describe("なめらか送り", () => {
  it("範囲はステップの最初〜最後。画面に収まるページは流さない", () => {
    expect(rangeOfSteps([100, 900, 2100])).toEqual(range);
    expect(fitsScreen(rangeOfSteps([300]))).toBe(true);
    expect(fitsScreen(range)).toBe(false);
  });

  it("端の判定", () => {
    expect(atEnd(2100, range)).toBe(true);
    expect(atEnd(2000, range)).toBe(false);
  });

  it("手で進む / 戻ると画面 1 つぶん飛び、端にいれば null", () => {
    expect(smoothJump(100, range, V, 0.2, 1)).toBe(900);
    expect(smoothJump(1800, range, V, 0.2, 1)).toBe(2100);
    expect(smoothJump(2100, range, V, 0.2, 1)).toBeNull();
    expect(smoothJump(500, range, V, 0.2, -1)).toBe(100);
    expect(smoothJump(100, range, V, 0.2, -1)).toBeNull();
  });

  it("段送りに戻すときは、今の位置を越えない最後のステップ", () => {
    const steps = [100, 900, 2100];
    expect(stepAtOrBefore(steps, 100)).toBe(0);
    expect(stepAtOrBefore(steps, 1500)).toBe(1);
    expect(stepAtOrBefore(steps, 2100)).toBe(2);
  });
});
