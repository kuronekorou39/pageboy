import { SPREAD_RATIO } from "./settings";
import { stepOffsets } from "./steps";
import type { Size } from "./types";

/**
 * 作品の全ページを縦に 1 本につなげた「帯」。ページ送りも連続スクロールもこの帯の上を動く。
 * 帯の要素は「仮想ページ」。ふつうのページは 1 つ、見開き(横長)のページは
 * 右半分 → 左半分 の 2 つに分けて縦に並べる(右綴じ)。飛ばすページは帯に入れない。
 */
export type PagePart = "full" | "right" | "left";

export interface VirtualPage {
  /** 元のページ番号 */
  page: number;
  part: PagePart;
  /** 画像 px(半分なら幅は元の半分) */
  width: number;
  height: number;
}

export interface VirtualPageOptions {
  /** 横長のページを右半分 → 左半分に分けるか */
  splitSpreads: boolean;
  /** 帯に入れないページ */
  isHidden?: (page: number) => boolean;
}

/** 横 / 縦 が SPREAD_RATIO 以上なら見開きとみなす */
export function isSpread(size: Size): boolean {
  return size.height > 0 && size.width / size.height >= SPREAD_RATIO;
}

export function virtualPages(sizes: Size[], opts: VirtualPageOptions): VirtualPage[] {
  const out: VirtualPage[] = [];
  sizes.forEach((s, page) => {
    if (opts.isHidden?.(page)) return;
    if (opts.splitSpreads && isSpread(s)) {
      const half = { page, width: s.width / 2, height: s.height };
      out.push({ ...half, part: "right" }, { ...half, part: "left" });
    } else {
      out.push({ page, part: "full", width: s.width, height: s.height });
    }
  });
  return out;
}

export interface StripLayout {
  pages: VirtualPage[];
  /** 各仮想ページの帯の中での上端(画面 px) */
  tops: number[];
  heights: number[];
  widths: number[];
  /** 帯全体の高さ */
  total: number;
}

/** 各仮想ページを横幅フィット × zoom で描き、間に gap(画面 px)を空けて縦に並べる */
export function layoutStrip(pages: VirtualPage[], viewportWidth: number, zoom: number, gap: number): StripLayout {
  const tops: number[] = [];
  const heights: number[] = [];
  const widths: number[] = [];
  let y = 0;
  for (const p of pages) {
    const scale = (viewportWidth * zoom) / p.width;
    tops.push(y);
    widths.push(p.width * scale);
    const h = p.height * scale;
    heights.push(h);
    y += h + gap;
  }
  const total = pages.length === 0 ? 0 : y - gap;
  return { pages, tops, heights, widths, total };
}

export function maxScroll(layout: StripLayout, viewportHeight: number): number {
  return Math.max(0, layout.total - viewportHeight);
}

/** スクロール位置を範囲内に収める。Infinity は末尾 */
export function clampScroll(y: number, layout: StripLayout, viewportHeight: number): number {
  const max = maxScroll(layout, viewportHeight);
  if (!Number.isFinite(y)) return max;
  return Math.min(Math.max(0, y), max);
}

/** 1 画面ぶん(重なりを除く)下へ。すでに末尾なら null */
export function scrollForward(y: number, layout: StripLayout, viewportHeight: number, overlap: number): number | null {
  const max = maxScroll(layout, viewportHeight);
  if (y >= max - 0.5) return null;
  return Math.min(max, y + viewportHeight * (1 - overlap));
}

/** 1 画面ぶん上へ。すでに先頭なら null */
export function scrollBackward(y: number, viewportHeight: number, overlap: number): number | null {
  if (y <= 0.5) return null;
  return Math.max(0, y - viewportHeight * (1 - overlap));
}

/** スクロール位置 y に上端がかかる最後の仮想ページの添字。帯が空なら -1 */
function virtualAt(layout: StripLayout, y: number): number {
  let idx = -1;
  for (let i = 0; i < layout.tops.length; i++) {
    if (layout.tops[i]! <= y) idx = i;
    else break;
  }
  return Math.max(idx, layout.tops.length > 0 ? 0 : -1);
}

/** 画面の中央にかかっているページ(元のページ番号)。HUD の表示と「最後に読んだページ」の保存に使う */
export function pageAtScroll(layout: StripLayout, y: number, viewportHeight: number): number {
  const i = virtualAt(layout, y + viewportHeight / 2);
  return i < 0 ? 0 : layout.pages[i]!.page;
}

/**
 * ページの最初の仮想ページの添字。そのページが帯にない(飛ばした)なら、その次にあるページの先頭。
 * それもなければ最後。帯が空なら -1
 */
export function virtualIndexOfPage(layout: StripLayout, page: number): number {
  const n = layout.pages.length;
  if (n === 0) return -1;
  const i = layout.pages.findIndex((p) => p.page >= page);
  return i < 0 ? n - 1 : i;
}

/** 指定ページの上端へ移動するためのスクロール位置 */
export function scrollForPage(layout: StripLayout, page: number, viewportHeight: number): number {
  const i = virtualIndexOfPage(layout, page);
  return clampScroll(i < 0 ? 0 : layout.tops[i]!, layout, viewportHeight);
}

/** 画面(前後に margin を足した範囲)にかかる仮想ページの添字。描画する <img> を絞るために使う */
export function visiblePages(layout: StripLayout, y: number, viewportHeight: number, margin: number): number[] {
  const from = y - margin;
  const to = y + viewportHeight + margin;
  const out: number[] = [];
  for (let i = 0; i < layout.tops.length; i++) {
    const top = layout.tops[i]!;
    const bottom = top + layout.heights[i]!;
    if (bottom >= from && top <= to) out.push(i);
  }
  return out;
}

/**
 * 拡大率や画面サイズが変わってレイアウトが変わったとき、
 * 「どの仮想ページのどの割合まで読んでいたか」を保ったままスクロール位置を移す
 */
export function rescaleScroll(from: StripLayout, to: StripLayout, y: number, viewportHeight: number): number {
  if (from.tops.length === 0 || to.tops.length === 0) return 0;
  const i = virtualAt(from, y);
  const fromH = from.heights[i]! || 1;
  const frac = (y - from.tops[i]!) / fromH;
  const target = (to.tops[i] ?? 0) + frac * (to.heights[i] ?? 0);
  return clampScroll(target, to, viewportHeight);
}

/**
 * ページ送りモードの各ステップのスクロール位置(帯の座標)。
 * そのページの仮想ページ(見開きなら右半分 → 左半分)を順に、画面高さで割って送る。
 * 末尾で帯からはみ出す位置は末尾に丸め、同じ位置が続けば 1 つにまとめる
 */
export function pageSteps(layout: StripLayout, page: number, viewportHeight: number, overlap: number): number[] {
  const steps: number[] = [];
  const push = (y: number) => {
    const c = clampScroll(y, layout, viewportHeight);
    if (steps.length === 0 || Math.abs(steps[steps.length - 1]! - c) > 0.5) steps.push(c);
  };
  layout.pages.forEach((p, i) => {
    if (p.page !== page) return;
    for (const o of stepOffsets(layout.heights[i]!, viewportHeight, overlap)) push(layout.tops[i]! + o);
  });
  if (steps.length === 0) push(scrollForPage(layout, page, viewportHeight));
  return steps;
}

/** 仮想ページの左端(画面 px)。画面より狭ければ中央、広ければ panX(0 = 左端 … 1 = 右端)ぶんずらす */
export function pageLeft(width: number, viewportWidth: number, panX: number): number {
  return width <= viewportWidth ? (viewportWidth - width) / 2 : -(width - viewportWidth) * panX;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MinimapView {
  /** 帯の画面 px → 全体図の px */
  scale: number;
  /** 全体図の大きさ(全体図の px) */
  width: number;
  height: number;
  /** 全体図の上端に来る帯の位置(帯の画面 px) */
  top: number;
  /** 全体図に入る仮想ページの添字 */
  indices: number[];
  /** 各仮想ページの位置(全体図の px。帯の先頭が原点。top ぶんずらして描く) */
  boxes: Rect[];
  /** いま画面に映っている範囲(boxes と同じ座標) */
  view: Rect;
}

/**
 * 全体図: 作品の帯全体を幅 maxWidth に縮めて並べ、いま映っている範囲を真ん中に置く。
 * 高さ maxHeight に入りきらない分は切る(先頭と末尾では端に寄せる)。
 */
export function minimapView(layout: StripLayout, y: number, viewport: Size, panX: number, maxWidth: number, maxHeight: number): MinimapView | null {
  const n = layout.tops.length;
  if (n === 0) return null;
  const lefts = layout.widths.map((w) => pageLeft(w, viewport.width, panX));
  const x0 = Math.min(0, ...lefts);
  const x1 = Math.max(viewport.width, ...lefts.map((l, i) => l + layout.widths[i]!));
  const scale = maxWidth / (x1 - x0);
  const height = Math.min(maxHeight, layout.total * scale);
  const windowH = height / scale;
  const center = y + viewport.height / 2;
  const top = Math.min(Math.max(0, center - windowH / 2), Math.max(0, layout.total - windowH));
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = layout.tops[i]!;
    if (t < top + windowH && t + layout.heights[i]! > top) indices.push(i);
  }
  return {
    scale,
    width: maxWidth,
    height,
    top,
    indices,
    boxes: indices.map((i) => ({ x: (lefts[i]! - x0) * scale, y: layout.tops[i]! * scale, width: layout.widths[i]! * scale, height: layout.heights[i]! * scale })),
    view: { x: (0 - x0) * scale, y: y * scale, width: viewport.width * scale, height: viewport.height * scale },
  };
}

export interface ChainPart {
  layout: StripLayout;
  /** この作品の 1 ページ目が、つないだ画像の並びの何番目か */
  pageBase: number;
}

export interface Chain {
  /** つないだ帯。VirtualPage.page は、つないだ画像の並びの添字 */
  layout: StripLayout;
  /** 各作品の帯の上端(つないだ帯の座標) */
  starts: number[];
}

/** いくつかの作品の帯を、間に gap を空けて縦に 1 本につなぐ(作品の境目をまたいで流すため) */
export function chainLayouts(parts: ChainPart[], gap: number): Chain {
  const out: StripLayout = { pages: [], tops: [], heights: [], widths: [], total: 0 };
  const starts: number[] = [];
  let y = 0;
  for (const { layout, pageBase } of parts) {
    starts.push(y);
    layout.pages.forEach((p, i) => {
      out.pages.push({ ...p, page: p.page + pageBase });
      out.tops.push(y + layout.tops[i]!);
      out.heights.push(layout.heights[i]!);
      out.widths.push(layout.widths[i]!);
    });
    y += layout.total + gap;
  }
  out.total = parts.length === 0 ? 0 : y - gap;
  return { layout: out, starts };
}
