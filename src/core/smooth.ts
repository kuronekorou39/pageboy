/**
 * 「なめらか」送り。一定の速さで流し続ける(順番に読むときはページや作品の境目でも止まらない)。
 * 位置は帯の座標(画面 px)。
 */

export interface ScrollRange {
  start: number;
  end: number;
}

/** 流す余地がない(画面に収まる)とみなす差。これ以下なら「段送り」と同じく秒数だけ見せる */
const FIT_EPSILON_PX = 1;

export function fitsScreen(range: ScrollRange): boolean {
  return range.end - range.start <= FIT_EPSILON_PX;
}

/** ページ送りのステップ(上端の位置の列)から、なめらかに流す範囲を作る */
export function rangeOfSteps(steps: number[]): ScrollRange {
  return { start: steps[0] ?? 0, end: steps[steps.length - 1] ?? 0 };
}

export function atEnd(y: number, range: ScrollRange): boolean {
  return y >= range.end - FIT_EPSILON_PX;
}

export function atStart(y: number, range: ScrollRange): boolean {
  return y <= range.start + FIT_EPSILON_PX;
}

/**
 * 手で「進む / 戻る」を押したとき: 画面 1 つぶん(重なりを残して)先 / 手前へ飛ぶ。
 * もう端にいるなら null(呼ぶ側が次 / 前のページへ移る)。
 */
export function smoothJump(y: number, range: ScrollRange, viewportHeight: number, overlap: number, dir: 1 | -1): number | null {
  const d = viewportHeight * (1 - overlap);
  if (dir > 0) return atEnd(y, range) ? null : Math.min(range.end, y + d);
  return atStart(y, range) ? null : Math.max(range.start, y - d);
}

/** なめらか → 段送りに戻すとき、今の位置を越えない最後のステップ */
export function stepAtOrBefore(steps: number[], y: number): number {
  let i = 0;
  while (i + 1 < steps.length && steps[i + 1]! <= y + FIT_EPSILON_PX) i++;
  return i;
}
