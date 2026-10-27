import { describe, expect, it } from "vitest";
import {
  KEY_BINDINGS,
  KEY_GROUPS,
  actionForKey,
  assignKey,
  codeMap,
  keyLabel,
  mirrorArrows,
  normalizeKey,
  parseKeyOverrides,
  removeKey,
  resetAction,
  resolveBindings,
  type KeyInput,
  type KeyOverrides,
} from "../src/core/keymap";

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe("actionForKey", () => {
  it("基本操作", () => {
    expect(actionForKey(key(" "))).toBe("toggle-play");
    expect(actionForKey(key("ArrowDown"))).toBe("forward");
    expect(actionForKey(key("J"))).toBe("forward");
    expect(actionForKey(key("ArrowUp"))).toBe("backward");
    expect(actionForKey(key("."))).toBe("next-page");
    expect(actionForKey(key(","))).toBe("prev-page");
    expect(actionForKey(key("v"))).toBe("toggle-view");
    expect(actionForKey(key("u"))).toBe("toggle-minimap");
    expect(actionForKey(key("Escape"))).toBe("toggle-help");
  });
  it("Ctrl / Alt の組み合わせは使わない", () => {
    expect(actionForKey(key("ArrowUp", { ctrlKey: true }))).toBeNull();
    expect(actionForKey(key("o", { ctrlKey: true }))).toBeNull();
    expect(actionForKey(key("j", { altKey: true }))).toBeNull();
  });
  it("Shift は記号の入力にだけ使う", () => {
    expect(actionForKey(key("+", { shiftKey: true }))).toBe("faster");
    expect(actionForKey(key("?", { shiftKey: true }))).toBe("toggle-help");
    expect(actionForKey(key("ArrowDown", { shiftKey: true }))).toBeNull();
  });
  it("割り当てのないキーは null", () => {
    expect(actionForKey(key("1"))).toBeNull();
  });
  it("表のすべてのキーがその操作に届く", () => {
    for (const b of KEY_BINDINGS) {
      for (const c of b.codes) expect(actionForKey(key(c)), `${b.action}: ${c}`).toBe(b.action);
    }
  });
  it("同じキーが 2 つの操作に割り当てられていない", () => {
    const all = KEY_BINDINGS.flatMap((b) => b.codes);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("キーの付け替え", () => {
  const codesOf = (o: KeyOverrides, a: string) => resolveBindings(o).find((b) => b.action === a)!.codes;

  it("すべての操作が見出しの区分に入っていて、キーの名前が出せる", () => {
    const ids = KEY_GROUPS.map((g) => g.id);
    for (const b of KEY_BINDINGS) expect(ids, b.action).toContain(b.group);
    expect(keyLabel(" ")).toBe("Space");
    expect(keyLabel("ArrowDown")).toBe("↓");
    expect(keyLabel("j")).toBe("J");
    expect(keyLabel("F5")).toBe("F5");
  });

  it("修飾キー単体や IME 入力中のキーは割り当てない", () => {
    expect(normalizeKey(key("Shift", { shiftKey: true }))).toBeNull();
    expect(normalizeKey(key("Process"))).toBeNull();
    expect(normalizeKey(key("Q", { shiftKey: true }))).toBe("q");
  });

  it("空いているキーを足す", () => {
    const r = assignKey({}, "toggle-play", "1");
    expect(r.takenFrom).toBeNull();
    expect(codesOf(r.overrides, "toggle-play")).toEqual([" ", "1"]);
    expect(actionForKey(key("1"), codeMap(resolveBindings(r.overrides)))).toBe("toggle-play");
  });

  it("別の操作のキーを足すと、そちらからは外れる", () => {
    const r = assignKey({}, "toggle-play", "j");
    expect(r.takenFrom).toBe("forward");
    expect(codesOf(r.overrides, "forward")).not.toContain("j");
    const all = resolveBindings(r.overrides).flatMap((b) => b.codes);
    expect(new Set(all).size).toBe(all.length);
  });

  it("外す・既定に戻す。既定に戻すと、移したキーも取り戻す", () => {
    const o1 = removeKey({}, "next-work", "n");
    expect(codesOf(o1, "next-work")).toEqual([]);
    const o2 = assignKey(o1, "toggle-play", "j").overrides;
    const o3 = resetAction(o2, "forward");
    expect(codesOf(o3, "forward")).toContain("j");
    expect(codesOf(o3, "toggle-play")).toEqual([" "]);
    expect(codesOf(o3, "next-work")).toEqual([]);
    expect(resetAction(o3, "next-work")).toEqual({});
  });

  it("既定と同じになった上書きは残さない", () => {
    const o = assignKey({}, "toggle-play", "1").overrides;
    expect(removeKey(o, "toggle-play", "1")).toEqual({});
  });

  it("設定ファイルの keys は知らない操作と変な値を捨てる", () => {
    expect(parseKeyOverrides({ "toggle-play": [" ", "q", 3], nope: ["x"], forward: "j" })).toEqual({ "toggle-play": [" ", "q"] });
    expect(parseKeyOverrides(null)).toEqual({});
  });
});

describe("左へ送るときの矢印", () => {
  it("← と → を入れ替える(← で進む)。ほかのキーはそのまま", () => {
    expect(actionForKey(mirrorArrows(key("ArrowLeft")))).toBe("forward");
    expect(actionForKey(mirrorArrows(key("ArrowRight")))).toBe("backward");
    expect(actionForKey(mirrorArrows(key("ArrowDown")))).toBe("forward");
  });
});
