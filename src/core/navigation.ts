import type { Cursor, FolderMode, Library, Work } from "./types";

export interface NavContext {
  library: Library;
  modeOf: (work: Work) => FolderMode;
  /** ランダムモードで次に見せるページ番号(飛ばすページは返さない)。current は今のページ */
  randomPage: (work: Work, current: number) => number;
  /** true ならページを読み終えるたびにライブラリ全体からランダムなページへ(作品ごとのモードより優先) */
  libraryRandom: boolean;
  /** ライブラリ全体から次に見せる場所。current は今の位置 */
  randomAnywhere: (current: Cursor) => Cursor;
  /** 飛ばすページ・飛ばす作品。順送りでは通らない */
  isHiddenPage: (work: Work, page: number) => boolean;
  isHiddenWork: (work: Work) => boolean;
}

const LAST = Number.POSITIVE_INFINITY;

function workAt(ctx: NavContext, index: number): Work {
  const w = ctx.library.works[index];
  if (!w) throw new Error(`work index out of range: ${index}`);
  return w;
}

/** from より後ろで最初に見せるページ。なければ -1 */
export function nextVisiblePage(ctx: NavContext, work: Work, from: number): number {
  for (let p = from + 1; p < work.pages.length; p++) if (!ctx.isHiddenPage(work, p)) return p;
  return -1;
}

/** from より前で最後に見せるページ。なければ -1 */
export function prevVisiblePage(ctx: NavContext, work: Work, from: number): number {
  for (let p = Math.min(from, work.pages.length) - 1; p >= 0; p--) if (!ctx.isHiddenPage(work, p)) return p;
  return -1;
}

/** 作品に見せるページが 1 つでもあり、作品自体も飛ばしていないか */
function isVisibleWork(ctx: NavContext, index: number): boolean {
  const w = ctx.library.works[index];
  return !!w && !ctx.isHiddenWork(w) && nextVisiblePage(ctx, w, -1) >= 0;
}

/** from より後ろで最初に見せる作品。なければ -1 */
export function nextVisibleWork(ctx: NavContext, from: number): number {
  for (let i = from + 1; i < ctx.library.works.length; i++) if (isVisibleWork(ctx, i)) return i;
  return -1;
}

/** from より前で最後に見せる作品。なければ -1 */
export function prevVisibleWork(ctx: NavContext, from: number): number {
  for (let i = from - 1; i >= 0; i--) if (isVisibleWork(ctx, i)) return i;
  return -1;
}

/**
 * 「進む」。ステップが残っていれば次ステップ。ページを読み終えたら、
 * ライブラリ全体ランダムなら全体からランダムな場所、
 * 作品がランダムモードなら同じ作品内のランダムなページ、
 * 順番モードなら 次ページ → 次作品(飛ばすものは通らない)、終端なら null。
 */
export function forward(ctx: NavContext, cur: Cursor, stepCount: number): Cursor | null {
  if (cur.step + 1 < stepCount) return { ...cur, step: cur.step + 1 };
  if (ctx.libraryRandom) return ctx.randomAnywhere(cur);
  const work = workAt(ctx, cur.work);
  if (ctx.modeOf(work) === "random") {
    return { work: cur.work, page: ctx.randomPage(work, cur.page), step: 0 };
  }
  const np = nextVisiblePage(ctx, work, cur.page);
  if (np >= 0) return { work: cur.work, page: np, step: 0 };
  return nextWork(ctx, cur);
}

/**
 * 「戻る」。前ステップ → 前ページ末尾 → 前作品末尾。先頭なら null。
 * ランダム(作品ごと / ライブラリ全体)でステップ 0 のときも null(呼び出し側が履歴で戻る)。
 */
export function backward(ctx: NavContext, cur: Cursor): Cursor | null {
  if (cur.step > 0) return { ...cur, step: cur.step - 1 };
  if (ctx.libraryRandom) return null;
  const work = workAt(ctx, cur.work);
  if (ctx.modeOf(work) === "random") return null;
  const pp = prevVisiblePage(ctx, work, cur.page);
  if (pp >= 0) return { work: cur.work, page: pp, step: LAST };
  const pw = prevVisibleWork(ctx, cur.work);
  if (pw >= 0) return { work: pw, page: prevVisiblePage(ctx, workAt(ctx, pw), Number.POSITIVE_INFINITY), step: LAST };
  return null;
}

export function nextPage(ctx: NavContext, cur: Cursor): Cursor | null {
  if (ctx.libraryRandom) return ctx.randomAnywhere(cur);
  const work = workAt(ctx, cur.work);
  if (ctx.modeOf(work) === "random") {
    return { work: cur.work, page: ctx.randomPage(work, cur.page), step: 0 };
  }
  const np = nextVisiblePage(ctx, work, cur.page);
  if (np >= 0) return { work: cur.work, page: np, step: 0 };
  return nextWork(ctx, cur);
}

export function prevPage(ctx: NavContext, cur: Cursor): Cursor | null {
  const pp = prevVisiblePage(ctx, workAt(ctx, cur.work), cur.page);
  if (pp >= 0) return { work: cur.work, page: pp, step: 0 };
  return prevWork(ctx, cur);
}

/** 次の(飛ばしていない)作品の先頭 */
export function nextWork(ctx: NavContext, cur: Cursor): Cursor | null {
  const nw = nextVisibleWork(ctx, cur.work);
  if (nw < 0) return null;
  return { work: nw, page: nextVisiblePage(ctx, workAt(ctx, nw), -1), step: 0 };
}

/** 前の(飛ばしていない)作品の先頭 */
export function prevWork(ctx: NavContext, cur: Cursor): Cursor | null {
  const pw = prevVisibleWork(ctx, cur.work);
  if (pw < 0) return null;
  return { work: pw, page: nextVisiblePage(ctx, workAt(ctx, pw), -1), step: 0 };
}

/** 作品の先頭(飛ばしていない最初のページ)へ */
export function firstPage(ctx: NavContext, cur: Cursor): Cursor {
  return { work: cur.work, page: Math.max(0, nextVisiblePage(ctx, workAt(ctx, cur.work), -1)), step: 0 };
}
