import { describe, expect, it } from "vitest";
import {
  clampScroll,
  isSpread,
  layoutStrip,
  maxScroll,
  pageAtScroll,
  pageSteps,
  rescaleScroll,
  scrollBackward,
  scrollForPage,
  scrollForward,
  virtualIndexOfPage,
  virtualPages,
  visiblePages,
} from "../src/core/strip";

const page = { width: 4488, height: 6260 };
const spread = { width: 8976, height: 6260 }; // 見開き(2 ページぶん)
const sizes = [page, page, page];
const V = 1080;
const plain = (list = sizes) => layoutStrip(virtualPages(list, { splitSpreads: true }), 1920, 1, 16);
/** 横長でも分けない(画面より低いページの検証用) */
const noSplit = (list: typeof sizes) => layoutStrip(virtualPages(list, { splitSpreads: false }), 1920, 1, 16);
const strip = plain(); // 1 ページ 2678px

describe("virtualPages", () => {
  it("横長のページは 右半分 → 左半分 の 2 つに分ける(それぞれ幅は半分)", () => {
    const v = virtualPages([page, spread, page], { splitSpreads: true });
    expect(v.map((x) => `${x.page}${x.part[0]}`)).toEqual(["0f", "1r", "1l", "2f"]);
    expect(v[1]!.width).toBe(spread.width / 2);
    expect(isSpread(spread)).toBe(true);
    expect(isSpread(page)).toBe(false);
  });
  it("分割を切れば横長もそのまま。飛ばすページは帯に入れない", () => {
    expect(virtualPages([page, spread], { splitSpreads: false }).map((x) => x.part)).toEqual(["full", "full"]);
    expect(virtualPages(sizes, { splitSpreads: true, isHidden: (p) => p === 1 }).map((x) => x.page)).toEqual([0, 2]);
  });
});

describe("layoutStrip", () => {
  it("ページを縦に並べ、間に gap を空ける", () => {
    expect(strip.tops[0]).toBe(0);
    expect(strip.tops[1]).toBeCloseTo(strip.heights[0]! + 16);
    expect(strip.total).toBeCloseTo(strip.heights[0]! * 3 + 32);
  });
  it("ページが無ければ高さ 0", () => {
    expect(plain([]).total).toBe(0);
  });
  it("見開きの半分は、ふつうのページと同じ横幅フィットで描かれる", () => {
    const l = plain([page, spread]);
    expect(l.widths[1]).toBeCloseTo(1920);
    expect(l.heights[1]).toBeCloseTo(l.heights[0]!);
    expect(l.pages.length).toBe(3);
  });
});

describe("スクロール", () => {
  it("forward は 1 画面(重なりを除く)進み、末尾で止まって次は null", () => {
    const y1 = scrollForward(0, strip, V, 0.15)!;
    expect(y1).toBeCloseTo(V * 0.85);
    const max = maxScroll(strip, V);
    expect(scrollForward(max - 10, strip, V, 0.15)).toBe(max);
    expect(scrollForward(max, strip, V, 0.15)).toBeNull();
  });
  it("backward は先頭で null", () => {
    expect(scrollBackward(0, V, 0.15)).toBeNull();
    expect(scrollBackward(100, V, 0.15)).toBe(0);
  });
  it("clampScroll は Infinity を末尾にする", () => {
    expect(clampScroll(Number.POSITIVE_INFINITY, strip, V)).toBe(maxScroll(strip, V));
    expect(clampScroll(-5, strip, V)).toBe(0);
  });
});

describe("ページとの対応", () => {
  it("画面中央にかかるページ(元の番号)を返す", () => {
    expect(pageAtScroll(strip, 0, V)).toBe(0);
    expect(pageAtScroll(strip, strip.tops[1]!, V)).toBe(1);
    expect(pageAtScroll(strip, strip.tops[1]! - V / 2 - 1, V)).toBe(0);
    const l = plain([page, spread]);
    expect(pageAtScroll(l, l.tops[2]!, V)).toBe(1); // 左半分も元のページ 1
  });
  it("scrollForPage はページの最初の仮想ページの上端。範囲外は端に丸める", () => {
    expect(scrollForPage(strip, 1, V)).toBe(strip.tops[1]);
    expect(scrollForPage(strip, 99, V)).toBe(strip.tops[2]);
    expect(scrollForPage(strip, -1, V)).toBe(0);
  });
  it("飛ばしたページを指定したら、その次にあるページ", () => {
    const l = layoutStrip(virtualPages(sizes, { splitSpreads: true, isHidden: (p) => p === 1 }), 1920, 1, 16);
    expect(virtualIndexOfPage(l, 1)).toBe(1);
    expect(l.pages[virtualIndexOfPage(l, 1)]!.page).toBe(2);
    expect(virtualIndexOfPage(plain([]), 0)).toBe(-1);
  });
  it("最後のページが画面より低ければ、その上端は末尾に丸められる", () => {
    const short = noSplit([page, { width: 4488, height: 1000 }]);
    expect(scrollForPage(short, 1, V)).toBe(maxScroll(short, V));
  });
  it("visiblePages は画面にかかる仮想ページだけ", () => {
    expect(visiblePages(strip, 0, V, 0)).toEqual([0]);
    expect(visiblePages(strip, strip.tops[1]! - 100, V, 0)).toEqual([0, 1]);
  });
});

describe("pageSteps(ページ送りの各ステップ)", () => {
  it("B5 ページは 3 ステップ。最初はページ上端、最後はページ下端が画面下端", () => {
    const s = pageSteps(strip, 1, V, 0.15);
    expect(s).toHaveLength(3);
    expect(s[0]).toBe(strip.tops[1]);
    expect(s[2]).toBeCloseTo(strip.tops[1]! + strip.heights[1]! - V);
  });
  it("見開きは右半分の 3 ステップ → 左半分の 3 ステップ", () => {
    const l = plain([page, spread]);
    const s = pageSteps(l, 1, V, 0.15);
    expect(s).toHaveLength(6);
    expect(s[0]).toBe(l.tops[1]);
    expect(s[3]).toBe(l.tops[2]);
  });
  it("画面に収まる短いページは 1 ステップ。末尾は丸められる", () => {
    const short = noSplit([page, { width: 4488, height: 1000 }]);
    expect(pageSteps(short, 1, V, 0.15)).toEqual([maxScroll(short, V)]);
  });
  it("飛ばしたページを指定しても 1 つは返す", () => {
    const l = layoutStrip(virtualPages(sizes, { splitSpreads: true, isHidden: (p) => p === 1 }), 1920, 1, 16);
    expect(pageSteps(l, 1, V, 0.15)).toEqual([l.tops[1]]);
  });
});

describe("rescaleScroll", () => {
  it("拡大してもページ内の相対位置を保つ", () => {
    const zoomed = layoutStrip(virtualPages(sizes, { splitSpreads: true }), 1920, 2, 16);
    const y = strip.tops[1]! + strip.heights[1]! * 0.5;
    const y2 = rescaleScroll(strip, zoomed, y, V);
    expect(y2).toBeCloseTo(zoomed.tops[1]! + zoomed.heights[1]! * 0.5);
  });
});
