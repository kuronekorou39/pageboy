export type Action =
  | "toggle-play"
  | "forward"
  | "backward"
  | "next-page"
  | "prev-page"
  | "next-work"
  | "prev-work"
  | "first-page"
  | "zoom-in"
  | "zoom-out"
  | "zoom-reset"
  | "faster"
  | "slower"
  | "pan-left"
  | "pan-right"
  | "toggle-mode"
  | "toggle-motion"
  | "toggle-library-random"
  | "toggle-favorite"
  | "toggle-hide-page"
  | "toggle-hide-work"
  | "toggle-split"
  | "toggle-minimap"
  | "cycle-direction"
  | "add-to-set"
  | "edit-set"
  | "reload-library"
  | "open-list"
  | "cycle-sort"
  | "toggle-view"
  | "toggle-fullscreen"
  | "open-library"
  | "toggle-help";

export interface KeyInput {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** 操作一覧での見出しの区分 */
export type KeyGroup = "read" | "works" | "marks" | "view" | "other";

export const KEY_GROUPS: { id: KeyGroup; title: string }[] = [
  { id: "read", title: "読む" },
  { id: "works", title: "作品を選ぶ" },
  { id: "marks", title: "印・セット" },
  { id: "view", title: "見え方" },
  { id: "other", title: "その他" },
];

export interface KeyBinding {
  action: Action;
  group: KeyGroup;
  /** 割り当てるキー(normalizeKey の値。1 文字のキーは小文字) */
  codes: string[];
  label: string;
  /** 補足。操作一覧で小さく出す */
  hint?: string;
}

/**
 * 既定のキー割り当て。actionForKey も操作一覧もこの表(と設定の上書き)から作る。
 * すべて 1 キーで操作できるようにする(修飾キーの組み合わせは使わない)。
 */
export const KEY_BINDINGS: KeyBinding[] = [
  { action: "toggle-play", group: "read", codes: [" "], label: "自動再生 / 一時停止" },
  { action: "forward", group: "read", codes: ["ArrowDown", "ArrowRight", "j", "Enter", "PageDown"], label: "進む" },
  { action: "backward", group: "read", codes: ["ArrowUp", "ArrowLeft", "k", "Backspace", "PageUp"], label: "戻る" },
  { action: "next-page", group: "read", codes: [".", "l"], label: "次のページ" },
  { action: "prev-page", group: "read", codes: [",", "i"], label: "前のページ" },
  { action: "first-page", group: "read", codes: ["Home"], label: "この作品を先頭から順に読む" },
  { action: "toggle-motion", group: "read", codes: ["y"], label: "段送り / なめらか", hint: "なめらか: 一定の速さで流す(1 枚絵向き)" },
  { action: "faster", group: "read", codes: ["]", "+"], label: "速くする" },
  { action: "slower", group: "read", codes: ["[", "-"], label: "遅くする" },

  { action: "open-list", group: "works", codes: ["g", "Tab"], label: "作品一覧", hint: "絞り込み・並び順・お気に入り" },
  { action: "next-work", group: "works", codes: ["n"], label: "次の作品" },
  { action: "prev-work", group: "works", codes: ["p"], label: "前の作品" },
  { action: "cycle-sort", group: "works", codes: ["t"], label: "並び順を切り替え", hint: "新しい順 → 古い順 → 名前順" },
  { action: "toggle-library-random", group: "works", codes: ["r"], label: "ライブラリ全体からランダム 入 / 切" },
  { action: "toggle-mode", group: "works", codes: ["m"], label: "この作品を 順番 / ランダム" },
  { action: "open-library", group: "works", codes: ["o"], label: "フォルダを開く" },
  { action: "reload-library", group: "works", codes: ["F5"], label: "ライブラリを読み直す", hint: "フォルダを足したり直したりしたとき" },

  { action: "toggle-favorite", group: "marks", codes: ["s"], label: "このページをお気に入りに / 外す" },
  { action: "toggle-hide-page", group: "marks", codes: ["e"], label: "このページを飛ばす / 戻す" },
  { action: "toggle-hide-work", group: "marks", codes: ["Delete"], label: "この作品を飛ばす / 戻す", hint: "一覧の「飛ばした作品も表示」で確認" },
  { action: "add-to-set", group: "marks", codes: ["c"], label: "このページをセットに足す", hint: "新しいセットも作れる" },
  { action: "edit-set", group: "marks", codes: ["b"], label: "このセットを編集", hint: "並べ替え・追加・削除・題名" },

  { action: "toggle-view", group: "view", codes: ["v"], label: "ページ送り / 連続スクロール" },
  { action: "cycle-direction", group: "view", codes: ["q"], label: "送る向き 下 → 左 → 右", hint: "左 / 右は高さに合わせて横に並べる" },
  { action: "toggle-split", group: "view", codes: ["w"], label: "横長ページを分けて見る 入 / 切", hint: "この作品だけ。右半分 → 左半分" },
  { action: "toggle-minimap", group: "view", codes: ["u"], label: "全体図 表示 / 非表示", hint: "左上にページ全体と映っている範囲" },
  { action: "zoom-in", group: "view", codes: ["z"], label: "拡大" },
  { action: "zoom-out", group: "view", codes: ["x"], label: "縮小" },
  { action: "zoom-reset", group: "view", codes: ["0"], label: "画面に合わせる大きさに戻す" },
  { action: "pan-left", group: "view", codes: ["a"], label: "左へずらす(拡大中)" },
  { action: "pan-right", group: "view", codes: ["d"], label: "右へずらす(拡大中)" },
  { action: "toggle-fullscreen", group: "view", codes: ["f", "F11"], label: "全画面" },

  { action: "toggle-help", group: "other", codes: ["h", "?", "Escape"], label: "操作一覧を開く / 閉じる" },
];

export const ACTIONS: readonly Action[] = KEY_BINDINGS.map((b) => b.action);

/** 設定で上書きしたキー。操作 → その操作のキーすべて */
export type KeyOverrides = Partial<Record<Action, string[]>>;

const UNBINDABLE = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock", "Process", "Unidentified", "Dead", "OS", "ContextMenu"]);

/** キー入力を割り当て表の値にする。修飾キーとの組み合わせ・修飾キー単体・IME 入力中は null */
export function normalizeKey(e: KeyInput): string | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  // Shift は記号の入力(+ や ? など)にだけ使う。矢印などとの組み合わせは割り当てない
  if (e.shiftKey && e.key.length !== 1) return null;
  if (UNBINDABLE.has(e.key)) return null;
  return e.key.length === 1 ? e.key.toLowerCase() : e.key;
}

const KEY_LABELS: Record<string, string> = {
  " ": "Space",
  ArrowDown: "↓",
  ArrowUp: "↑",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
};

/** 操作一覧に出すキーの名前 */
export function keyLabel(code: string): string {
  return KEY_LABELS[code] ?? (code.length === 1 ? code.toUpperCase() : code);
}

/**
 * 既定の表に上書きを重ねた割り当て。上書きした操作はその一覧に置き換え、
 * 上書きで別の操作に移したキーは既定側から外す(同じキーが 2 つの操作に付かないように)。
 */
export function resolveBindings(overrides: KeyOverrides): KeyBinding[] {
  const claimed = new Set<string>();
  const own = new Map<Action, string[]>();
  for (const b of KEY_BINDINGS) {
    const o = overrides[b.action];
    if (!o) continue;
    const codes = [...new Set(o)].filter((c) => !claimed.has(c));
    codes.forEach((c) => claimed.add(c));
    own.set(b.action, codes);
  }
  return KEY_BINDINGS.map((b) => ({ ...b, codes: own.get(b.action) ?? b.codes.filter((c) => !claimed.has(c)) }));
}

export function codeMap(bindings: KeyBinding[]): ReadonlyMap<string, Action> {
  return new Map(bindings.flatMap((b) => b.codes.map((c) => [c, b.action] as const)));
}

const DEFAULT_MAP = codeMap(KEY_BINDINGS);

/** 左へ送るときは ← で進み → で戻るように、左右の矢印を入れ替える */
export function mirrorArrows(e: KeyInput): KeyInput {
  const key = e.key === "ArrowLeft" ? "ArrowRight" : e.key === "ArrowRight" ? "ArrowLeft" : e.key;
  return { key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey };
}

export function actionForKey(e: KeyInput, map: ReadonlyMap<string, Action> = DEFAULT_MAP): Action | null {
  const code = normalizeKey(e);
  return code === null ? null : (map.get(code) ?? null);
}

function codesOf(overrides: KeyOverrides, action: Action): string[] {
  return resolveBindings(overrides).find((b) => b.action === action)!.codes;
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((c, i) => c === b[i]);
}

/** 既定と同じになった上書きは消して、設定ファイルを小さく保つ */
function tidy(overrides: KeyOverrides): KeyOverrides {
  const out: KeyOverrides = {};
  for (const b of KEY_BINDINGS) {
    const o = overrides[b.action];
    if (o && !sameList(o, b.codes)) out[b.action] = o;
  }
  return out;
}

export interface AssignResult {
  overrides: KeyOverrides;
  /** そのキーを持っていた別の操作(そこからは外した) */
  takenFrom: Action | null;
}

/** action に code を足す。別の操作が持っていたら、そちらからは外す */
export function assignKey(overrides: KeyOverrides, action: Action, code: string): AssignResult {
  const owner = resolveBindings(overrides).find((b) => b.codes.includes(code))?.action ?? null;
  if (owner === action) return { overrides, takenFrom: null };
  const next: KeyOverrides = { ...overrides, [action]: [...codesOf(overrides, action), code] };
  if (owner) next[owner] = codesOf(overrides, owner).filter((c) => c !== code);
  return { overrides: tidy(next), takenFrom: owner };
}

/** action から code を外す(キーが 1 つもない操作になってもよい。マウスや画面のボタンからは届く) */
export function removeKey(overrides: KeyOverrides, action: Action, code: string): KeyOverrides {
  return tidy({ ...overrides, [action]: codesOf(overrides, action).filter((c) => c !== code) });
}

/** action を既定のキーに戻す。そのキーを別の操作に移していたら、そちらからは外す */
export function resetAction(overrides: KeyOverrides, action: Action): KeyOverrides {
  const defaults = KEY_BINDINGS.find((b) => b.action === action)!.codes;
  const next: KeyOverrides = {};
  for (const [a, codes] of Object.entries(overrides) as [Action, string[]][]) {
    if (a !== action) next[a] = codes.filter((c) => !defaults.includes(c));
  }
  return tidy(next);
}

/** 設定ファイルの keys を読む。知らない操作・文字列でない値は捨てる */
export function parseKeyOverrides(v: unknown): KeyOverrides {
  if (!v || typeof v !== "object") return {};
  const out: KeyOverrides = {};
  for (const [a, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!ACTIONS.includes(a as Action) || !Array.isArray(raw)) continue;
    out[a as Action] = [...new Set(raw.filter((c): c is string => typeof c === "string" && c.length > 0))];
  }
  return tidy(out);
}

/** 操作の最初のキーの名前(案内の文に使う)。キーがなければ null */
export function keyNameOf(bindings: KeyBinding[], action: Action): string | null {
  const c = bindings.find((b) => b.action === action)?.codes[0];
  return c === undefined ? null : keyLabel(c);
}
