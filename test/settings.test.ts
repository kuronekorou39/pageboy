import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  INTERVAL_MAX_MS,
  INTERVAL_MIN_MS,
  ZOOM_MAX,
  faster,
  favoriteCount,
  isFavorite,
  parseSettings,
  toggleMotion,
  slower,
  isHiddenPage,
  isHiddenWork,
  toggleFavorite,
  toggleHiddenPage,
  toggleHiddenWork,
  zoomIn,
  nextDirection,
} from "../src/core/settings";

describe("parseSettings", () => {
  it("空や壊れた入力は既定値", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("x")).toEqual(DEFAULT_SETTINGS);
  });

  it("欠けた項目は既定値で埋め、未知の項目は捨てる", () => {
    const s = parseSettings({ intervalMs: 2000, unknown: 1 });
    expect(s.intervalMs).toBe(2000);
    expect(s.zoom).toBe(DEFAULT_SETTINGS.zoom);
    expect("unknown" in s).toBe(false);
  });

  it("範囲外は丸める", () => {
    const s = parseSettings({ intervalMs: 1, zoom: 100 });
    expect(s.intervalMs).toBe(INTERVAL_MIN_MS);
    expect(s.zoom).toBe(ZOOM_MAX);
  });

  it("viewMode は page か strip だけ", () => {
    expect(parseSettings({ viewMode: "strip" }).viewMode).toBe("strip");
    expect(parseSettings({ viewMode: "weird" }).viewMode).toBe("page");
  });

  it("フォルダごとの設定を読む", () => {
    const s = parseSettings({ folders: { "/a": { mode: "random", lastPage: 3 }, "/b": { mode: "weird" }, "/c": 5 } });
    expect(s.folders["/a"]).toEqual({ mode: "random", lastPage: 3 });
    expect(s.folders["/b"]).toEqual({ mode: "sequential", lastPage: 0 });
    expect(s.folders["/c"]).toBeUndefined();
  });
});

describe("速度と拡大の操作", () => {
  it("faster / slower は範囲内に収まる", () => {
    expect(faster(INTERVAL_MIN_MS)).toBe(INTERVAL_MIN_MS);
    expect(slower(INTERVAL_MAX_MS)).toBe(INTERVAL_MAX_MS);
    expect(faster(4000)).toBeLessThan(4000);
    expect(slower(4000)).toBeGreaterThan(4000);
  });
  it("zoomIn は上限を超えない", () => {
    expect(zoomIn(ZOOM_MAX)).toBe(ZOOM_MAX);
  });
});

describe("並び順・全体ランダム・お気に入りの読み込み", () => {
  it("sortOrder は 3 つの値だけ、libraryRandom は true のときだけ", () => {
    expect(parseSettings({ sortOrder: "oldest" }).sortOrder).toBe("oldest");
    expect(parseSettings({ sortOrder: "weird" }).sortOrder).toBe(DEFAULT_SETTINGS.sortOrder);
    expect(parseSettings({ libraryRandom: true }).libraryRandom).toBe(true);
    expect(parseSettings({ libraryRandom: "yes" }).libraryRandom).toBe(false);
  });
  it("favorites は整数のページ番号だけ、重複は除いて昇順、空の作品は捨てる", () => {
    const s = parseSettings({ favorites: { "/a": [3, 1, 3, -1, 2.5, "x"], "/b": [], "/c": "no" } });
    expect(s.favorites).toEqual({ "/a": [1, 3] });
  });
});

describe("toggleFavorite", () => {
  it("付けて、外すと項目ごと消える", () => {
    let s = toggleFavorite(DEFAULT_SETTINGS, "/a", 2);
    expect(isFavorite(s, "/a", 2)).toBe(true);
    expect(favoriteCount(s, "/a")).toBe(1);
    s = toggleFavorite(s, "/a", 0);
    expect(s.favorites["/a"]).toEqual([0, 2]);
    s = toggleFavorite(toggleFavorite(s, "/a", 0), "/a", 2);
    expect(s.favorites["/a"]).toBeUndefined();
    expect(DEFAULT_SETTINGS.favorites).toEqual({}); // 元の設定は変えない
  });
});

describe("飛ばすページ・作品と見開き分割", () => {
  it("読み込み: hiddenPages はお気に入りと同じ形、hiddenWorks は文字列だけ、splitSpreads は false のときだけ切", () => {
    const s = parseSettings({ hiddenPages: { "/a": [2, 2, 0] }, hiddenWorks: ["/x", 3, "/x", ""], splitSpreads: false });
    expect(s.hiddenPages).toEqual({ "/a": [0, 2] });
    expect(s.hiddenWorks).toEqual(["/x"]);
    expect(s.splitSpreads).toBe(false);
    expect(parseSettings({}).splitSpreads).toBe(true);
  });
  it("付け外し", () => {
    let s = toggleHiddenPage(DEFAULT_SETTINGS, "/a", 1);
    expect(isHiddenPage(s, "/a", 1)).toBe(true);
    s = toggleHiddenPage(s, "/a", 1);
    expect(s.hiddenPages["/a"]).toBeUndefined();
    s = toggleHiddenWork(s, "/w");
    expect(isHiddenWork(s, "/w")).toBe(true);
    expect(isHiddenWork(toggleHiddenWork(s, "/w"), "/w")).toBe(false);
  });
});

describe("全体図とキーの付け替え", () => {
  it("showMinimap は true のときだけ入、keys は知らない操作を捨てる", () => {
    const s = parseSettings({ showMinimap: true, keys: { "toggle-play": [" ", "q"], nope: ["x"] } });
    expect(s.showMinimap).toBe(true);
    expect(s.keys).toEqual({ "toggle-play": [" ", "q"] });
    expect(parseSettings({}).showMinimap).toBe(false);
    expect(parseSettings({}).keys).toEqual({});
  });
});

describe("送り方(段送り / なめらか)", () => {
  it("全体で 1 つ。既定は段送り。作品ごとの古い指定は読み捨てる", () => {
    expect(DEFAULT_SETTINGS.motion).toBe("step");
    expect(toggleMotion("step")).toBe("smooth");
    expect(toggleMotion("smooth")).toBe("step");
    const s2 = parseSettings({ motion: "smooth", folders: { "/a": { mode: "sequential", lastPage: 0, motion: "smooth" } }, smoothScreenMs: 1 });
    expect(s2.motion).toBe("smooth");
    expect(s2.folders["/a"]).toEqual({ mode: "sequential", lastPage: 0 });
    expect(parseSettings({ motion: "x" }).motion).toBe("step");
    expect(s2.smoothScreenMs).toBe(500);
  });
});

describe("送る向き", () => {
  it("下 → 左 → 右 → 下。既定は下、知らない値も下", () => {
    expect(DEFAULT_SETTINGS.direction).toBe("down");
    expect(nextDirection("down")).toBe("left");
    expect(nextDirection("left")).toBe("right");
    expect(nextDirection("right")).toBe("down");
    expect(parseSettings({ direction: "left" }).direction).toBe("left");
    expect(parseSettings({ direction: "up" }).direction).toBe("down");
  });
});
