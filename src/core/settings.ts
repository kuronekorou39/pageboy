import { parseKeyOverrides, type KeyOverrides } from "./keymap";
import { SORT_ORDERS, type SortOrder } from "./library";
import type { FolderMode } from "./types";

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
export const ZOOM_FACTOR = 1.1;

export const INTERVAL_MIN_MS = 500;
export const INTERVAL_MAX_MS = 120_000;
export const INTERVAL_FACTOR = 1.2;

/** なめらか送りで、ページの上端と下端で止まる時間 */
export const SMOOTH_PAUSE_MS = 1500;

export const OVERLAP_MIN = 0;
export const OVERLAP_MAX = 0.6;

/** 横 / 縦 がこれ以上のページは見開きとみなし、右半分 → 左半分に分けて見せる */
export const SPREAD_RATIO = 1.3;

/** step: 秒数ごとに画面 1 つぶん送る(漫画向き)。smooth: 一定の速さで流す(1 枚絵向き) */
export type Motion = "step" | "smooth";

/** 帯を送る向き。down: 下へ(縦に並べる)。left: 左へ(右綴じの漫画の順)。right: 右へ */
export type Direction = "down" | "left" | "right";
export const DIRECTIONS: readonly Direction[] = ["down", "left", "right"];
export const DIRECTION_LABELS: Record<Direction, string> = { down: "下へ送る", left: "左へ送る", right: "右へ送る" };

export interface FolderState {
  mode: FolderMode;
  lastPage: number;
  /** この作品だけ見開き分割を 入 / 切 する。省略時は全体の splitSpreads に従う */
  split?: boolean;
}

/** page: ページごとに上から送り、末尾で次ページの先頭へ。strip: 全ページを縦につなげて連続スクロール */
export type ViewMode = "page" | "strip";

export interface Settings {
  version: 1;
  /** 自動再生で次のステップへ進むまでの時間 */
  intervalMs: number;
  /** なめらか送りで画面 1 つぶん流すのにかける時間 */
  smoothScreenMs: number;
  /** 1 = 横幅フィット */
  zoom: number;
  /** ステップ同士の重なり(画面高さに対する割合) */
  overlap: number;
  viewMode: ViewMode;
  /** 作品の並び順(一覧と、次の作品 / 前の作品 の向き) */
  sortOrder: SortOrder;
  /** true ならライブラリ全体のページからランダムに進む(作品ごとの順番 / ランダムより優先) */
  libraryRandom: boolean;
  lastLibrary: string | null;
  lastWork: string | null;
  folders: Record<string, FolderState>;
  /** お気に入り。作品のパス → ページ番号(0 始まり、昇順) */
  favorites: Record<string, number[]>;
  /** 飛ばすページ。作品のパス → ページ番号(0 始まり、昇順) */
  hiddenPages: Record<string, number[]>;
  /** 飛ばす作品のパス */
  hiddenWorks: string[];
  /** 横長のページを右半分 → 左半分に分けて見るか */
  splitSpreads: boolean;
  /** 左上に全体図を出すか */
  showMinimap: boolean;
  /** 送り方(全体で 1 つ) */
  motion: Motion;
  /** 送る向き */
  direction: Direction;
  /** 既定から付け替えたキー。操作 → その操作のキーすべて */
  keys: KeyOverrides;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  intervalMs: 4000,
  smoothScreenMs: 8000,
  zoom: 1,
  overlap: 0.15,
  viewMode: "page",
  sortOrder: "newest",
  libraryRandom: false,
  lastLibrary: null,
  lastWork: null,
  folders: {},
  favorites: {},
  hiddenPages: {},
  hiddenWorks: [],
  splitSpreads: true,
  showMinimap: false,
  motion: "step",
  direction: "down",
  keys: {},
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function numberOr(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : fallback;
}

function stringOrNull(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function parseFolders(v: unknown): Record<string, FolderState> {
  if (!v || typeof v !== "object") return {};
  const out: Record<string, FolderState> = {};
  for (const [path, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    out[path] = {
      mode: r.mode === "random" ? "random" : "sequential",
      lastPage: numberOr(r.lastPage, 0, 0, Number.MAX_SAFE_INTEGER),
      ...(typeof r.split === "boolean" ? { split: r.split } : {}),
    };
  }
  return out;
}

/** 作品のパス → ページ番号の配列(お気に入り・飛ばすページ) */
function parsePageSets(v: unknown): Record<string, number[]> {
  if (!v || typeof v !== "object") return {};
  const out: Record<string, number[]> = {};
  for (const [path, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!Array.isArray(raw)) continue;
    const pages = [...new Set(raw.filter((p): p is number => typeof p === "number" && Number.isInteger(p) && p >= 0))].sort((a, b) => a - b);
    if (pages.length > 0) out[path] = pages;
  }
  return out;
}

/** 設定ファイルの内容を読む。欠けた項目は既定値、範囲外は丸める、未知の項目は捨てる */
export function parseSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SETTINGS, folders: {}, favorites: {}, hiddenPages: {}, hiddenWorks: [], keys: {} };
  const r = raw as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    version: 1,
    intervalMs: numberOr(r.intervalMs, d.intervalMs, INTERVAL_MIN_MS, INTERVAL_MAX_MS),
    smoothScreenMs: numberOr(r.smoothScreenMs, d.smoothScreenMs, INTERVAL_MIN_MS, INTERVAL_MAX_MS),
    zoom: numberOr(r.zoom, d.zoom, ZOOM_MIN, ZOOM_MAX),
    overlap: numberOr(r.overlap, d.overlap, OVERLAP_MIN, OVERLAP_MAX),
    viewMode: r.viewMode === "strip" ? "strip" : "page",
    sortOrder: SORT_ORDERS.includes(r.sortOrder as SortOrder) ? (r.sortOrder as SortOrder) : d.sortOrder,
    libraryRandom: r.libraryRandom === true,
    lastLibrary: stringOrNull(r.lastLibrary),
    lastWork: stringOrNull(r.lastWork),
    folders: parseFolders(r.folders),
    favorites: parsePageSets(r.favorites),
    hiddenPages: parsePageSets(r.hiddenPages),
    hiddenWorks: Array.isArray(r.hiddenWorks) ? [...new Set(r.hiddenWorks.filter((p): p is string => typeof p === "string" && p.length > 0))] : [],
    splitSpreads: r.splitSpreads !== false,
    showMinimap: r.showMinimap === true,
    motion: r.motion === "smooth" ? "smooth" : "step",
    direction: DIRECTIONS.includes(r.direction as Direction) ? (r.direction as Direction) : d.direction,
    keys: parseKeyOverrides(r.keys),
  };
}

export function zoomIn(zoom: number): number {
  return clamp(zoom * ZOOM_FACTOR, ZOOM_MIN, ZOOM_MAX);
}

export function zoomOut(zoom: number): number {
  return clamp(zoom / ZOOM_FACTOR, ZOOM_MIN, ZOOM_MAX);
}

/** 間隔を短くする(速くする) */
export function faster(intervalMs: number): number {
  return clamp(Math.round(intervalMs / INTERVAL_FACTOR), INTERVAL_MIN_MS, INTERVAL_MAX_MS);
}

/** 間隔を長くする(遅くする) */
export function slower(intervalMs: number): number {
  return clamp(Math.round(intervalMs * INTERVAL_FACTOR), INTERVAL_MIN_MS, INTERVAL_MAX_MS);
}

export function folderState(settings: Settings, path: string): FolderState {
  return settings.folders[path] ?? { mode: "sequential", lastPage: 0 };
}

/** この作品で見開きを分けるか(作品ごとの指定 > 全体の設定) */
export function splitSpreadsFor(settings: Settings, path: string): boolean {
  return folderState(settings, path).split ?? settings.splitSpreads;
}

export function toggleMotion(motion: Motion): Motion {
  return motion === "smooth" ? "step" : "smooth";
}

/** 下 → 左 → 右 → 下 */
export function nextDirection(d: Direction): Direction {
  return DIRECTIONS[(DIRECTIONS.indexOf(d) + 1) % DIRECTIONS.length]!;
}

export function toggleMode(mode: FolderMode): FolderMode {
  return mode === "sequential" ? "random" : "sequential";
}

export function toggleViewMode(mode: ViewMode): ViewMode {
  return mode === "page" ? "strip" : "page";
}

// ---- ページ単位の印(お気に入り・飛ばすページ) ----

/** 作品のパス → ページ番号の集合で、page を付け外しした新しい表を返す。0 件になった作品は項目ごと消す */
function togglePageIn(sets: Record<string, number[]>, path: string, page: number): Record<string, number[]> {
  const pages = sets[path] ?? [];
  const next = pages.includes(page) ? pages.filter((p) => p !== page) : [...pages, page].sort((a, b) => a - b);
  const out = { ...sets };
  if (next.length === 0) delete out[path];
  else out[path] = next;
  return out;
}

export function isFavorite(settings: Settings, path: string, page: number): boolean {
  return settings.favorites[path]?.includes(page) ?? false;
}

export function favoriteCount(settings: Settings, path: string): number {
  return settings.favorites[path]?.length ?? 0;
}

export function toggleFavorite(settings: Settings, path: string, page: number): Settings {
  return { ...settings, favorites: togglePageIn(settings.favorites, path, page) };
}

export function isHiddenPage(settings: Settings, path: string, page: number): boolean {
  return settings.hiddenPages[path]?.includes(page) ?? false;
}

export function hiddenPageCount(settings: Settings, path: string): number {
  return settings.hiddenPages[path]?.length ?? 0;
}

export function toggleHiddenPage(settings: Settings, path: string, page: number): Settings {
  return { ...settings, hiddenPages: togglePageIn(settings.hiddenPages, path, page) };
}

export function isHiddenWork(settings: Settings, path: string): boolean {
  return settings.hiddenWorks.includes(path);
}

export function toggleHiddenWork(settings: Settings, path: string): Settings {
  const hiddenWorks = settings.hiddenWorks.includes(path) ? settings.hiddenWorks.filter((p) => p !== path) : [...settings.hiddenWorks, path];
  return { ...settings, hiddenWorks };
}
