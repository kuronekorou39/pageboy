import { basename, dirname, naturalCompare } from "./library";
import type { Work } from "./types";

/**
 * セット: 複数のフォルダからページを集めて 1 作品にする定義(`<名前>.set.json`)。
 * 連載の各話が別フォルダに分かれていたり、1 フォルダに言語違いが混ざっていたりする作品を、
 * 読みたい順・読みたい版だけで 1 本につなげるためのもの。ふだんはアプリの画面(C で足す、B で編集)から作る。
 *
 * {
 *   "title": "トカゲ漫画",
 *   "pages": [
 *     { "folder": "FANBOX_20250713_トカゲ女王のおたわむれ？", "files": "2:3" },  // 2 枚目から 3 枚おき
 *     { "match": "トカゲ漫画(\\d+)ページ目", "file": 1 }                       // 一致するフォルダを番号順に、各 1 枚目
 *   ]
 * }
 */
export interface SetSource {
  /** セットのファイルと同じ階層にあるフォルダ名(または絶対パス)。files で枚数を選ぶ */
  folder?: string;
  /** フォルダ名に対する正規表現。(\d+) の数字順に並べ、各フォルダから file 枚目を取る */
  match?: string;
  /** folder 用。"2:3" = 2 枚目から 3 枚おき、"1-27" = 1〜27 枚目、"1,4,7"、"*" = 全部。1 始まり */
  files?: string;
  /** match 用。各フォルダの何枚目か(1 始まり)。省略時 1 */
  file?: number;
}

export interface SetDef {
  title?: string;
  author?: string;
  pages: SetSource[];
}

export interface SetError {
  path: string;
  message: string;
}

/** 定義の 1 行(pages の要素)を読む。folder も match もなければ例外 */
export function toSource(raw: unknown, i = 0): SetSource {
  if (!raw || typeof raw !== "object") throw new Error(`pages[${i}] がオブジェクトではありません`);
  const q = raw as Record<string, unknown>;
  const src: SetSource = {};
  if (typeof q.folder === "string") src.folder = q.folder;
  if (typeof q.match === "string") src.match = q.match;
  if (typeof q.files === "string" || typeof q.files === "number") src.files = String(q.files);
  if (typeof q.file === "number") src.file = q.file;
  if (!src.folder && !src.match) throw new Error(`pages[${i}] に folder か match が要ります`);
  return src;
}

export function parseSetFile(text: string): SetDef {
  const raw: unknown = JSON.parse(text);
  if (!raw || typeof raw !== "object") throw new Error("オブジェクトではありません");
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.pages)) throw new Error("pages(配列)がありません");
  return {
    title: typeof r.title === "string" ? r.title : undefined,
    author: typeof r.author === "string" ? r.author : undefined,
    pages: r.pages.map((p, i) => toSource(p, i)),
  };
}

/**
 * 枚数の指定を 0 始まりの添字に直す。
 * "2:3" = 2 枚目から 3 枚おき、"1-27" = 1〜27 枚目、"1-27:3" = その範囲で 3 枚おき、"1,4,7"、"*" = 全部
 */
export function selectIndices(spec: string | undefined, count: number): number[] {
  const out: number[] = [];
  const push = (i: number) => {
    if (i >= 0 && i < count && !out.includes(i)) out.push(i);
  };
  const s = (spec ?? "*").trim();
  if (s === "*" || s === "all" || s === "") {
    for (let i = 0; i < count; i++) push(i);
    return out;
  }
  for (const token of s.split(",")) {
    const m = /^\s*(\d+)(?:\s*-\s*(\d+))?(?:\s*:\s*(\d+))?\s*$/.exec(token);
    if (!m) throw new Error(`枚数の指定が読めません: "${token}"`);
    const from = Number(m[1]);
    const step = m[3] ? Math.max(1, Number(m[3])) : 1;
    const to = m[2] ? Number(m[2]) : m[3] ? count : from;
    for (let n = from; n <= to; n += step) push(n - 1);
  }
  return out;
}

function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

/** 解決した 1 ページ。folderPath は元の作品フォルダ、fileNo はその中の何枚目か(1 始まり) */
export interface ResolvedPage {
  folderPath: string;
  fileNo: number;
  path: string;
}

/** 定義の 1 行を、実際の作品一覧からページの並びに解決する。見つからなければ空 */
export function resolveSource(src: SetSource, setPath: string, works: Work[]): { pages: ResolvedPage[]; used: Work[] } {
  const dir = dirname(setPath);
  const pages: ResolvedPage[] = [];
  const used: Work[] = [];
  const take = (w: Work, idx: number[]) => {
    for (const i of idx) {
      const p = w.pages[i];
      if (p) pages.push({ folderPath: w.path, fileNo: i + 1, path: p });
    }
    used.push(w);
  };
  const real = works.filter((w) => !w.setFile);
  if (src.folder) {
    const target = normPath(`${dir}/${src.folder}`);
    const w = real.find((x) => normPath(x.path) === target || normPath(x.path) === normPath(src.folder!));
    if (w) take(w, selectIndices(src.files, w.pages.length));
  } else if (src.match) {
    const re = new RegExp(src.match);
    const hits: { n: number; w: Work }[] = [];
    for (const w of real) {
      if (normPath(dirname(w.path)) !== normPath(dir)) continue;
      const m = re.exec(basename(w.path));
      if (m) hits.push({ n: m[1] !== undefined ? Number(m[1]) : Number.NaN, w });
    }
    hits.sort((a, b) => (Number.isNaN(a.n) || Number.isNaN(b.n) ? naturalCompare(a.w.path, b.w.path) : a.n - b.n));
    const i = Math.max(0, (src.file ?? 1) - 1);
    for (const h of hits) take(h.w, [i]);
  }
  return { pages, used };
}

/**
 * セットの定義を、実際の作品一覧から 1 つの作品に組み立てる。
 * 参照先が見つからない行は飛ばす(全部見つからなければ null)。
 */
export function resolveSet(setPath: string, def: SetDef, works: Work[]): Work | null {
  const pages: string[] = [];
  const used: Work[] = [];
  for (const src of def.pages) {
    const r = resolveSource(src, setPath, works);
    pages.push(...r.pages.map((p) => p.path));
    used.push(...r.used);
  }
  if (pages.length === 0) return null;
  let date: number | null = null;
  for (const w of used) if (w.date !== null && (date === null || w.date > date)) date = w.date;
  const title = def.title ?? basename(setPath).replace(/\.set\.json$/i, "");
  return {
    path: setPath,
    name: title,
    author: def.author ?? used.find((w) => w.author)?.author ?? null,
    pages,
    date,
    setFile: setPath,
  };
}

/** 走査で見つかった *.set.json を全部組み立てる。壊れた定義は errors に入れて飛ばす */
export function buildSets(files: { path: string; text: string }[], works: Work[]): { sets: Work[]; errors: SetError[] } {
  const sets: Work[] = [];
  const errors: SetError[] = [];
  for (const f of files) {
    try {
      const w = resolveSet(f.path, parseSetFile(f.text), works);
      if (w) sets.push(w);
      else errors.push({ path: f.path, message: "参照先のフォルダが見つかりません" });
    } catch (e) {
      errors.push({ path: f.path, message: e instanceof Error ? e.message : String(e) });
    }
  }
  return { sets, errors };
}

// ---- アプリからセットを編集する ----

/** セットの定義ファイルから見たフォルダの書き方。同じ階層ならフォルダ名だけ、違えば絶対パス */
export function folderRef(setPath: string, folderPath: string): string {
  return normPath(dirname(folderPath)) === normPath(dirname(setPath)) ? basename(folderPath) : folderPath;
}

/** セットのファイル名として使える形にする(Windows で使えない文字を除く) */
export function setFileName(title: string): string {
  const base = title.replace(/[\\/:*?"<>|]/g, "_").trim() || "セット";
  return `${base}.set.json`;
}

/**
 * 枚数の指定が「フォルダに増えたら自動で入る」形か。"*" と、終わりのない間隔指定("2:3")がそう。
 * そうでない("3"、"1-27"、"1,4,7")なら、ページを 1 枚ずつ並べた指定として扱える
 */
export function isOpenSpec(files: string | undefined): boolean {
  const s = (files ?? "*").trim();
  if (s === "*" || s === "all" || s === "") return true;
  return s.split(",").some((t) => /^\s*\d+\s*:\s*\d+\s*$/.test(t));
}

/** 定義の 1 行が「規則」(自動で増える)か。match と、終わりのない folder 指定 */
function isRule(raw: Record<string, unknown>): boolean {
  if (typeof raw.match === "string") return true;
  return typeof raw.folder === "string" && isOpenSpec(raw.files === undefined ? undefined : String(raw.files));
}

/** ページの番号の並びを短く書く。3 つ以上続く昇順は範囲にする([2,3,4,7] → "2-4,7") */
export function compressNumbers(nums: number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < nums.length) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j]! + 1) j++;
    if (j - i >= 2) parts.push(`${nums[i]}-${nums[j]}`);
    else for (let k = i; k <= j; k++) parts.push(String(nums[k]));
    i = j + 1;
  }
  return parts.join(",");
}

/**
 * 編集画面の 1 行。page は 1 枚、rule は自動で増える指定(まとめて動かす・消す。ばらすこともできる)。
 * key は画面の中で行を見分けるためだけのもの
 */
export type EditItem =
  | { kind: "page"; key: string; folder: string; fileNo: number; path: string | null }
  | { kind: "rule"; key: string; raw: Record<string, unknown>; label: string; pages: { folder: string; fileNo: number; path: string }[] };

let editKey = 0;
const nextKey = () => `e${++editKey}`;

function describeRule(raw: Record<string, unknown>): string {
  if (typeof raw.match === "string") {
    const n = typeof raw.file === "number" ? raw.file : 1;
    return `名前が「${raw.match}」に合うフォルダを番号順に、各 ${n} 枚目(新しい話が増えると自動で入る)`;
  }
  const files = raw.files === undefined ? "*" : String(raw.files);
  const what = files === "*" || files === "all" ? "全部" : files.replace(/(\d+)\s*:\s*(\d+)/g, "$1 枚目から $2 枚おき");
  return `${String(raw.folder)} の ${what}(フォルダに増えると自動で入る)`;
}

/** 定義の pages(生の配列)を編集画面の行に直す。読めない行は、そのまま残す「規則」として扱う */
export function toEditItems(rawPages: unknown[], setPath: string, works: Work[]): EditItem[] {
  const items: EditItem[] = [];
  rawPages.forEach((r, i) => {
    const raw = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    let resolved: ResolvedPage[];
    try {
      resolved = resolveSource(toSource(raw, i), setPath, works).pages;
    } catch (e) {
      items.push({ kind: "rule", key: nextKey(), raw, label: `読めない指定: ${e instanceof Error ? e.message : String(e)}`, pages: [] });
      return;
    }
    const pages = resolved.map((p) => ({ folder: folderRef(setPath, p.folderPath), fileNo: p.fileNo, path: p.path }));
    if (isRule(raw)) {
      items.push({ kind: "rule", key: nextKey(), raw, label: describeRule(raw), pages });
    } else if (pages.length === 0) {
      items.push({ kind: "rule", key: nextKey(), raw, label: `見つからないフォルダ: ${String(raw.folder)}`, pages: [] });
    } else {
      for (const p of pages) items.push({ kind: "page", key: nextKey(), folder: String(raw.folder), fileNo: p.fileNo, path: p.path });
    }
  });
  return items;
}

/** 1 枚の行を作る(編集画面で足すとき) */
export function makePageItem(folder: string, fileNo: number, path: string): EditItem {
  return { kind: "page", key: nextKey(), folder, fileNo, path };
}

/** 規則の行を 1 枚ずつの行にばらす(以後、その規則での自動追加はなくなる) */
export function expandRule(item: EditItem): EditItem[] {
  if (item.kind !== "rule") return [item];
  return item.pages.map((p) => ({ kind: "page" as const, key: nextKey(), folder: p.folder, fileNo: p.fileNo, path: p.path }));
}

/** 編集画面の行を定義の pages(生の配列)に戻す。続く同じフォルダのページは 1 行にまとめる */
export function fromEditItems(items: EditItem[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let run: { folder: string; nums: number[] } | null = null;
  const flush = () => {
    if (run) out.push({ folder: run.folder, files: compressNumbers(run.nums) });
    run = null;
  };
  for (const it of items) {
    if (it.kind === "rule") {
      flush();
      out.push(it.raw);
    } else if (run && run.folder === it.folder && !run.nums.includes(it.fileNo)) {
      run.nums.push(it.fileNo);
    } else {
      flush();
      run = { folder: it.folder, nums: [it.fileNo] };
    }
  }
  flush();
  return out;
}

/** 編集画面の行 index が、セットの何ページ目から始まるか(0 始まり) */
export function firstPageIndexOf(items: EditItem[], index: number): number {
  let n = 0;
  for (let i = 0; i < index && i < items.length; i++) {
    const it = items[i]!;
    n += it.kind === "page" ? (it.path ? 1 : 0) : it.pages.length;
  }
  return n;
}

/**
 * セットの定義に 1 ページ足した JSON を返す。text が null なら新しく作る。
 * 末尾に続く match(新しい話を自動で拾う規則)の手前に入れる。
 * 直前が同じフォルダの 1 枚ずつの指定なら、その files に足す。知らない項目はそのまま残す
 */
export function addPageToSetText(text: string | null, title: string, folder: string, fileNo: number): string {
  const raw: Record<string, unknown> = text ? (JSON.parse(text) as Record<string, unknown>) : { title, pages: [] };
  if (!raw || typeof raw !== "object") throw new Error("セットの定義がオブジェクトではありません");
  const pages = Array.isArray(raw.pages) ? (raw.pages as Record<string, unknown>[]) : [];
  let at = pages.length;
  while (at > 0 && typeof pages[at - 1]?.match === "string") at--;
  const prev = pages[at - 1];
  if (prev && prev.folder === folder && !isRule(prev)) {
    prev.files = `${String(prev.files)},${fileNo}`;
  } else {
    pages.splice(at, 0, { folder, files: String(fileNo) });
  }
  raw.pages = pages;
  return `${JSON.stringify(raw, null, 2)}\n`;
}

/** セットの定義の題名と pages を差し替えた JSON を返す(知らない項目は残す) */
export function rewriteSetText(text: string, title: string, pages: Record<string, unknown>[]): string {
  const raw = JSON.parse(text) as Record<string, unknown>;
  return `${JSON.stringify({ ...raw, title, pages }, null, 2)}\n`;
}

/**
 * 並べ替え。from の要素を、元の並びで insertAt の位置(その要素の前。length なら末尾)へ移した新しい配列を返す。
 * ドラッグで「このカードの前 / 後ろ」に落とすときに使う
 */
export function moveTo<T>(list: T[], from: number, insertAt: number): T[] {
  if (from < 0 || from >= list.length) return list;
  const at = Math.min(Math.max(0, insertAt), list.length);
  if (at === from || at === from + 1) return list;
  const next = [...list];
  const [it] = next.splice(from, 1);
  next.splice(at > from ? at - 1 : at, 0, it!);
  return next;
}
