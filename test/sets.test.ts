import { describe, expect, it } from "vitest";
import { buildLibrary } from "../src/core/library";
import {
  addPageToSetText,
  buildSets,
  compressNumbers,
  expandRule,
  firstPageIndexOf,
  folderRef,
  fromEditItems,
  isOpenSpec,
  moveTo,
  parseSetFile,
  resolveSet,
  rewriteSetText,
  selectIndices,
  setFileName,
  toEditItems,
} from "../src/core/sets";
import type { Work } from "../src/core/types";

describe("selectIndices(枚数の指定 → 0 始まりの添字)", () => {
  it("単独・範囲・間隔・列挙・全部", () => {
    expect(selectIndices("3", 10)).toEqual([2]);
    expect(selectIndices("1-3", 10)).toEqual([0, 1, 2]);
    expect(selectIndices("2:3", 9)).toEqual([1, 4, 7]);
    expect(selectIndices("1-5:2", 10)).toEqual([0, 2, 4]);
    expect(selectIndices("1,4,7", 10)).toEqual([0, 3, 6]);
    expect(selectIndices("*", 3)).toEqual([0, 1, 2]);
    expect(selectIndices(undefined, 2)).toEqual([0, 1]);
  });
  it("範囲外は捨て、重複は 1 つにし、読めない指定は例外", () => {
    expect(selectIndices("8-20", 10)).toEqual([7, 8, 9]);
    expect(selectIndices("1,1,2", 10)).toEqual([0, 1]);
    expect(() => selectIndices("a-b", 10)).toThrow();
  });
});

const w = (path: string, pages: number, date: number | null = null, author = "gyu"): Work => ({
  path,
  name: path.split("/").pop()!,
  author,
  date,
  pages: Array.from({ length: pages }, (_, i) => `${path}/${String(i + 1).padStart(3, "0")}.png`),
});

const works = [
  w("/lib/gyu/FANBOX_20250713_トカゲ女王(更新中27pages)", 9, 100),
  w("/lib/gyu/FANBOX_20260825_トカゲ漫画29ページ目 [the page 29]", 7, 200),
  w("/lib/gyu/FANBOX_20261009_トカゲ漫画30ページ目 [the page 30]", 7, 300),
  w("/lib/gyu/FANBOX_20260901_トカゲ漫画10ページ目(再掲)", 2, 250),
  w("/lib/other/トカゲ漫画99ページ目", 2, 999, "other"),
];

const text = JSON.stringify({
  title: "トカゲ漫画(通し)",
  pages: [
    { folder: "FANBOX_20250713_トカゲ女王(更新中27pages)", files: "2:3" },
    { match: "トカゲ漫画(\\d+)ページ目", file: 1 },
  ],
});

describe("resolveSet", () => {
  it("folder は枚数指定で、match は番号順に各 file 枚目を集める。同じ階層のフォルダだけ", () => {
    const set = resolveSet("/lib/gyu/トカゲ漫画.set.json", parseSetFile(text), works)!;
    expect(set.name).toBe("トカゲ漫画(通し)");
    expect(set.author).toBe("gyu");
    expect(set.setFile).toBe("/lib/gyu/トカゲ漫画.set.json");
    expect(set.pages.map((p) => p.replace("/lib/gyu/", ""))).toEqual([
      "FANBOX_20250713_トカゲ女王(更新中27pages)/002.png",
      "FANBOX_20250713_トカゲ女王(更新中27pages)/005.png",
      "FANBOX_20250713_トカゲ女王(更新中27pages)/008.png",
      "FANBOX_20260901_トカゲ漫画10ページ目(再掲)/001.png",
      "FANBOX_20260825_トカゲ漫画29ページ目 [the page 29]/001.png",
      "FANBOX_20261009_トカゲ漫画30ページ目 [the page 30]/001.png",
    ]);
    expect(set.date).toBe(300); // いちばん新しい参照先の日付
  });
  it("参照先が 1 つもなければ null。title がなければファイル名", () => {
    const def = parseSetFile(JSON.stringify({ pages: [{ folder: "ない" }] }));
    expect(resolveSet("/lib/gyu/x.set.json", def, works)).toBeNull();
    const def2 = parseSetFile(JSON.stringify({ pages: [{ folder: "FANBOX_20260825_トカゲ漫画29ページ目 [the page 29]", files: "1" }] }));
    expect(resolveSet("/lib/gyu/x.set.json", def2, works)!.name).toBe("x");
  });
  it("Windows のパス区切りでも参照できる", () => {
    const win = works.map((x) => ({ ...x, path: x.path.replace(/\//g, "\\") }));
    const set = resolveSet("\\lib\\gyu\\トカゲ漫画.set.json", parseSetFile(text), win)!;
    expect(set.pages.length).toBe(6);
  });
});

describe("parseSetFile / buildSets", () => {
  it("壊れた定義は errors に入れて、他は組み立てる", () => {
    const r = buildSets(
      [
        { path: "/lib/gyu/a.set.json", text: "{ not json" },
        { path: "/lib/gyu/b.set.json", text: JSON.stringify({ pages: [{}] }) },
        { path: "/lib/gyu/c.set.json", text },
      ],
      works,
    );
    expect(r.sets.map((s) => s.path)).toEqual(["/lib/gyu/c.set.json"]);
    expect(r.errors.map((e) => e.path)).toEqual(["/lib/gyu/a.set.json", "/lib/gyu/b.set.json"]);
  });
  it("buildLibrary はセットを作品として加える", () => {
    const lib = buildLibrary({
      root: "/lib",
      works: [
        { path: "/lib/gyu/FANBOX_20260825_トカゲ漫画29ページ目", name: "x", modified: null, pages: ["/lib/gyu/FANBOX_20260825_トカゲ漫画29ページ目/001.png"] },
      ],
      sets: [{ path: "/lib/gyu/トカゲ漫画.set.json", text: JSON.stringify({ pages: [{ match: "トカゲ漫画(\\d+)ページ目" }] }) }],
    });
    expect(lib.works.map((x) => x.name)).toEqual(["FANBOX_20260825_トカゲ漫画29ページ目", "トカゲ漫画"]);
    expect(lib.works[1]!.setFile).toBeDefined();
    expect(lib.errors).toEqual([]);
  });
});

describe("アプリからセットに足す", () => {
  it("folderRef: 同じ階層ならフォルダ名だけ、違えば絶対パス", () => {
    expect(folderRef(String.raw`C:\lib\gyu\a.set.json`, String.raw`C:\lib\gyu\FANBOX_x`)).toBe("FANBOX_x");
    expect(folderRef(String.raw`C:\lib\gyu\a.set.json`, String.raw`C:\lib\other\y`)).toBe(String.raw`C:\lib\other\y`);
  });
  it("setFileName: 使えない文字を除いて .set.json を付ける", () => {
    expect(setFileName("トカゲ漫画")).toBe("トカゲ漫画.set.json");
    expect(setFileName("a/b:c")).toBe("a_b_c.set.json");
    expect(setFileName("  ")).toBe("セット.set.json");
  });
  it("新しく作る", () => {
    const t = addPageToSetText(null, "新セット", "F1", 3);
    expect(JSON.parse(t)).toEqual({ title: "新セット", pages: [{ folder: "F1", files: "3" }] });
  });
  it("自動で拾う規則(match)の手前に入れ、直前が同じフォルダの 1 枚ずつ指定ならそこに足す。知らない項目は残す", () => {
    const base = JSON.stringify({ title: "T", note: "x", pages: [{ folder: "F1", files: "2:3" }, { match: "a(\\d+)", file: 1 }] });
    const t1 = addPageToSetText(base, "T", "F7", 1);
    expect(JSON.parse(t1).pages).toEqual([{ folder: "F1", files: "2:3" }, { folder: "F7", files: "1" }, { match: "a(\\d+)", file: 1 }]);
    expect(JSON.parse(t1).note).toBe("x");
    const t2 = addPageToSetText(t1, "T", "F7", 4);
    expect(JSON.parse(t2).pages[1]).toEqual({ folder: "F7", files: "1,4" });
    // 自動で増える指定("2:3")には足さず、別の行にする
    const t3 = addPageToSetText(JSON.stringify({ pages: [{ folder: "F1", files: "2:3" }] }), "T", "F1", 28);
    expect(JSON.parse(t3).pages).toEqual([{ folder: "F1", files: "2:3" }, { folder: "F1", files: "28" }]);
    expect(parseSetFile(t2).pages.length).toBe(3);
  });
});

describe("編集画面との変換", () => {
  const setPath = "/lib/gyu/t.set.json";
  const raw = [
    { folder: "FANBOX_20250713_トカゲ女王(更新中27pages)", files: "2:3" },
    { folder: "FANBOX_20260901_トカゲ漫画10ページ目(再掲)", files: "2,1" },
    { match: "トカゲ漫画(\\d+)ページ目", file: 1 },
    { folder: "ない", files: "1" },
  ];

  it("isOpenSpec / compressNumbers", () => {
    expect(isOpenSpec("2:3")).toBe(true);
    expect(isOpenSpec("*")).toBe(true);
    expect(isOpenSpec("1-27:3")).toBe(false);
    expect(isOpenSpec("1,4")).toBe(false);
    expect(compressNumbers([2, 3, 4, 7, 9, 10])).toBe("2-4,7,9,10");
    expect(compressNumbers([5, 4])).toBe("5,4");
  });

  it("1 枚ずつの指定はページの行に、自動で増える指定と見つからない指定は規則の行にする", () => {
    const items = toEditItems(raw, setPath, works);
    expect(items.map((it) => it.kind)).toEqual(["rule", "page", "page", "rule", "rule"]);
    const [rule, p1, p2, match, missing] = items;
    expect(rule?.kind === "rule" && rule.pages.length).toBe(3);
    expect([p1?.kind === "page" && p1.fileNo, p2?.kind === "page" && p2.fileNo]).toEqual([2, 1]);
    expect(match?.kind === "rule" && match.pages.length).toBe(3); // 10, 29, 30 の各 1 枚目
    expect(missing?.kind === "rule" && missing.label).toContain("見つからない");
    expect(firstPageIndexOf(items, 3)).toBe(5);
  });

  it("並べ替えて戻すと、続く同じフォルダは 1 行にまとまり、規則はそのまま残る", () => {
    const items = toEditItems(raw, setPath, works);
    const reordered = [items[3]!, items[2]!, items[1]!, items[0]!];
    expect(fromEditItems(reordered)).toEqual([
      { match: "トカゲ漫画(\\d+)ページ目", file: 1 },
      { folder: "FANBOX_20260901_トカゲ漫画10ページ目(再掲)", files: "1,2" },
      { folder: "FANBOX_20250713_トカゲ女王(更新中27pages)", files: "2:3" },
    ]);
  });

  it("規則をばらすと 1 枚ずつの行になり、戻すと範囲にまとまる", () => {
    const items = toEditItems(raw, setPath, works);
    const pages = expandRule(items[0]!);
    expect(pages.map((p) => p.kind === "page" && p.fileNo)).toEqual([2, 5, 8]);
    expect(fromEditItems(pages)).toEqual([{ folder: "FANBOX_20250713_トカゲ女王(更新中27pages)", files: "2,5,8" }]);
  });

  it("rewriteSetText は題名と pages を差し替え、知らない項目は残す", () => {
    const t = rewriteSetText(JSON.stringify({ title: "a", note: 1, pages: [] }), "b", [{ folder: "F", files: "1" }]);
    expect(JSON.parse(t)).toEqual({ title: "b", note: 1, pages: [{ folder: "F", files: "1" }] });
  });
});

describe("moveTo(ドラッグでの並べ替え)", () => {
  const l = ["a", "b", "c", "d"];
  it("前へ・後ろへ・末尾へ", () => {
    expect(moveTo(l, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(moveTo(l, 0, 3)).toEqual(["b", "c", "a", "d"]);
    expect(moveTo(l, 1, 4)).toEqual(["a", "c", "d", "b"]);
  });
  it("自分の前後に落としたら変えない。範囲外の from も変えない", () => {
    expect(moveTo(l, 1, 1)).toBe(l);
    expect(moveTo(l, 1, 2)).toBe(l);
    expect(moveTo(l, 9, 0)).toBe(l);
  });
});
