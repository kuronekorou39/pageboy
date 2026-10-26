import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { basename, matchesQuery, sortWorks } from "../core/library";
import { expandRule, folderRef, fromEditItems, makePageItem, moveTo, toEditItems, type EditItem } from "../core/sets";
import type { Work } from "../core/types";
import { cachedThumbnail, requestThumbnail } from "./thumbs";

interface Props {
  setPath: string;
  title: string;
  /** 定義ファイルの今の中身 */
  text: string;
  /** 走査した作品(参照先の解決と、足す元の一覧に使う) */
  works: Work[];
  /** 足す元の欄で最初に選んでおくフォルダ */
  initialSource: string | null;
  readImage: (path: string) => Promise<ArrayBuffer>;
  onSave: (title: string, pages: Record<string, unknown>[]) => void;
  onDelete: () => void;
  /** セットの pageIndex ページ目を開く(0 始まり) */
  onJump: (pageIndex: number) => void;
  onClose: () => void;
}

type Read = (path: string) => Promise<ArrayBuffer>;

const SIZE_MIN = 100;
const SIZE_MAX = 400;
const SIZE_STEP = 40;
const SIZE_DEFAULT = 200;
const SIZE_KEY = "pageboy.setEditor.cardSize";
/** 押してからこれだけ動いたらドラッグとみなす(それまではクリック) */
const DRAG_THRESHOLD_PX = 6;
/** ドラッグ中、グリッドの上下端からこの距離に入ったら自動でスクロールする */
const AUTOSCROLL_EDGE_PX = 60;
const AUTOSCROLL_SPEED_PX = 18;

function loadSize(): number {
  try {
    const v = Number(localStorage.getItem(SIZE_KEY));
    return v >= SIZE_MIN && v <= SIZE_MAX ? v : SIZE_DEFAULT;
  } catch {
    return SIZE_DEFAULT;
  }
}

function saveSize(v: number): void {
  try {
    localStorage.setItem(SIZE_KEY, String(v));
  } catch {
    // 覚えられなくても動く
  }
}

/** 見えたときだけサムネイルを要求する。見えなくなる前に始まらなければ取り消す */
function Thumb({ path, read }: { path: string | null; read: Read }) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(() => (path ? cachedThumbnail(path) : null));
  useEffect(() => {
    const el = ref.current;
    if (!el || !path || url) return;
    let cancel = () => {};
    let alive = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) {
          cancel();
          cancel = () => {};
          return;
        }
        const req = requestThumbnail(path, read);
        cancel = req.cancel;
        req.promise.then(
          (u) => alive && setUrl(u),
          () => {},
        );
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
      cancel();
    };
  }, [path, read, url]);
  return <div class="thumb" ref={ref}>{url && <img src={url} draggable={false} />}</div>;
}

/** 行ごとの、セットの中での最初のページ番号(0 始まり)。末尾に総数 */
function startsOf(items: EditItem[]): number[] {
  const out: number[] = [];
  let n = 0;
  for (const it of items) {
    out.push(n);
    n += it.kind === "page" ? (it.path ? 1 : 0) : it.pages.length;
  }
  out.push(n);
  return out;
}

// ---- 大きなプレビュー ----

interface PreviewPage {
  path: string;
  label: string;
}

/**
 * ダブルクリックで出す大きなプレビュー。←→ で前後、Esc で閉じる。
 * 原寸を読むあいだはサムネイルを見せておく
 */
function Preview({
  pages,
  start,
  read,
  onClose,
  onOpen,
  openDisabledReason,
}: {
  pages: PreviewPage[];
  start: number;
  read: Read;
  onClose: () => void;
  /** 「このページを開く」。なければボタンを出さない */
  onOpen?: (index: number) => void;
  openDisabledReason?: string | null;
}) {
  const [index, setIndex] = useState(start);
  const [url, setUrl] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const page = pages[index];

  useEffect(() => ref.current?.focus(), []);
  useEffect(() => {
    if (!page) return;
    let alive = true;
    let created: string | null = null;
    setUrl(null);
    read(page.path).then(
      (bytes) => {
        if (!alive) return;
        created = URL.createObjectURL(new Blob([bytes]));
        setUrl(created);
      },
      () => {},
    );
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [page?.path, read]);

  const go = (d: number) => setIndex((i) => Math.min(Math.max(0, i + d), pages.length - 1));
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " ") go(1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") go(-1);
    else if (e.key === "Enter" && onOpen && !openDisabledReason) onOpen(index);
    else return;
    e.preventDefault();
  };
  if (!page) return null;
  const shown = url ?? cachedThumbnail(page.path);
  return (
    <div class="preview" ref={ref} tabIndex={-1} onKeyDown={onKeyDown} onClick={onClose} onWheel={(e) => go(e.deltaY > 0 ? 1 : -1)}>
      <div class="preview-bar" onClick={(e) => e.stopPropagation()}>
        <button onClick={() => go(-1)} disabled={index === 0} title="前 (←)">
          ◀
        </button>
        <span class="pos">
          {index + 1} / {pages.length}
        </span>
        <button onClick={() => go(1)} disabled={index === pages.length - 1} title="次 (→)">
          ▶
        </button>
        <span class="label">{page.label}</span>
        {onOpen && (
          <button class="primary" disabled={!!openDisabledReason} title={openDisabledReason ?? "このページをビューアで開く (Enter)"} onClick={() => onOpen(index)}>
            このページを開く
          </button>
        )}
        <button onClick={onClose} title="閉じる (Esc)">
          ✕
        </button>
      </div>
      {shown && <img class={url ? "" : "loading"} src={shown} draggable={false} onClick={(e) => e.stopPropagation()} />}
    </div>
  );
}

// ---- ドラッグ ----

/** つかんでいるもの。セットの行か、足す元の 1 枚 */
type DragPayload = { kind: "item"; from: number; path: string | null } | { kind: "source"; source: Work; fileNo: number; path: string };

/** 落とす位置。index の行の前(before)か後ろ。index が行数なら末尾 */
interface DropTarget {
  index: number;
  before: boolean;
}

/**
 * セットの編集画面。左にセットのページをカードで並べ、右の「足す元」から足す。
 * 並べ替えはドラッグ(カードの左半分 / 右半分に落とすと、その前 / 後ろへ)、◀▶、[ ]。足す元のカードもドラッグで好きな位置に入れられる。
 * ダブルクリックで大きなプレビュー。保存するまでファイルは変わらない。
 * Tauri は Windows でウィンドウへのファイルのドロップを受けるため、HTML の標準のドラッグ&ドロップが効かない。
 * そのためマウス(pointer イベント)の動きを自前で追ってドラッグを実装している。
 */
export function SetEditor({ setPath, title, text, works, initialSource, readImage, onSave, onDelete, onJump, onClose }: Props) {
  const initial = useMemo(() => {
    try {
      const raw = JSON.parse(text) as { pages?: unknown[] };
      return toEditItems(Array.isArray(raw.pages) ? raw.pages : [], setPath, works);
    } catch {
      return [];
    }
  }, [text, setPath, works]);
  const [items, setItems] = useState<EditItem[]>(initial);
  const [name, setName] = useState(title);
  const [cursor, setCursor] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "close" | null>(null);
  const [size, setSize] = useState(loadSize);
  const [addOpen, setAddOpen] = useState(true);
  const [preview, setPreview] = useState<{ pages: PreviewPage[]; start: number; inSet: boolean } | null>(null);
  const [drag, setDrag] = useState<{ payload: DragPayload; x: number; y: number } | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  /** ドラッグを終えた直後のクリックを無視する */
  const suppressClick = useRef(false);

  const starts = useMemo(() => startsOf(items), [items]);
  const total = starts[starts.length - 1] ?? 0;
  const inSet = useMemo(() => {
    const s = new Set<string>();
    for (const it of items) {
      if (it.kind === "page" && it.path) s.add(it.path);
      else if (it.kind === "rule") for (const p of it.pages) s.add(p.path);
    }
    return s;
  }, [items]);
  /** セットのページを順に並べたもの(プレビュー用)。添字はセットのページ番号 */
  const flat: PreviewPage[] = useMemo(() => {
    const out: PreviewPage[] = [];
    for (const it of items) {
      if (it.kind === "page") {
        if (it.path) out.push({ path: it.path, label: `${basename(it.folder)} の ${it.fileNo} 枚目` });
      } else {
        for (const p of it.pages) out.push({ path: p.path, label: `${basename(p.folder)} の ${p.fileNo} 枚目(自動)` });
      }
    }
    return out;
  }, [items]);

  useEffect(() => panelRef.current?.focus(), []);
  useEffect(() => {
    if (!preview) panelRef.current?.focus();
  }, [preview]);
  useEffect(() => {
    gridRef.current?.querySelector(`[data-item="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const resize = (v: number) => {
    const c = Math.min(SIZE_MAX, Math.max(SIZE_MIN, v));
    setSize(c);
    saveSize(c);
  };

  const change = (next: EditItem[], nextCursor = cursor) => {
    setItems(next);
    setDirty(true);
    setConfirm(null);
    setCursor(Math.min(Math.max(0, nextCursor), Math.max(0, next.length - 1)));
  };
  /** from の行を、insertAt の位置(その行の前。行数なら末尾)へ */
  const moveItem = (from: number, insertAt: number) => {
    const cur = itemsRef.current;
    const next = moveTo(cur, from, insertAt);
    if (next === cur) return;
    change(next, insertAt > from ? insertAt - 1 : insertAt);
  };
  const remove = (i: number) => change(items.filter((_, k) => k !== i), i);
  /** 自動の行の中の 1 枚を外す。行を 1 枚ずつにばらしてから、その 1 枚を除く */
  const removeFromRule = (i: number, pageIdx: number) => {
    const it = items[i];
    if (!it || it.kind !== "rule") return;
    const expanded = expandRule(it).filter((_, k) => k !== pageIdx);
    change([...items.slice(0, i), ...expanded, ...items.slice(i + 1)], i + Math.max(0, pageIdx - 1));
  };
  const expand = (i: number) => {
    const it = items[i];
    if (!it || it.kind !== "rule" || it.pages.length === 0) return;
    change([...items.slice(0, i), ...expandRule(it), ...items.slice(i + 1)], i);
  };
  /** insertAt の位置(省略時は選んでいる行の後ろ)に足し、足した行を選ぶ */
  const add = (source: Work, fileNos: number[], insertAt?: number) => {
    const cur = itemsRef.current;
    const folder = folderRef(setPath, source.path);
    const added = fileNos.map((n) => makePageItem(folder, n, source.pages[n - 1]!));
    const at = insertAt ?? (cur.length === 0 ? 0 : cursor + 1);
    change([...cur.slice(0, at), ...added, ...cur.slice(at)], at + added.length - 1);
  };
  const save = () => {
    if (items.length === 0) return;
    onSave(name.trim() || title, fromEditItems(items));
  };
  const close = () => {
    if (dirty && confirm !== "close") {
      setConfirm("close");
      return;
    }
    onClose();
  };
  const openPreviewInSet = (pageIndex: number) => {
    if (flat.length > 0) setPreview({ pages: flat, start: Math.min(pageIndex, flat.length - 1), inSet: true });
  };

  // ---- ドラッグ(pointer イベント) ----

  /** 画面上の点から落とす位置を求める。グリッドの外なら null */
  const dropTargetAt = (x: number, y: number): DropTarget | null => {
    const grid = gridRef.current;
    const el = document.elementFromPoint(x, y);
    if (!grid || !el || !grid.contains(el)) return null;
    const slot = (el as HTMLElement).closest<HTMLElement>("[data-item]");
    if (!slot) return { index: itemsRef.current.length, before: true };
    const index = Number(slot.dataset.item);
    const r = slot.getBoundingClientRect();
    // カードは左右、自動の枠(横いっぱい)は上下で前後を決める
    const before = slot.classList.contains("group") ? y < r.top + r.height / 2 : x < r.left + r.width / 2;
    return { index, before };
  };

  const finishDrag = (payload: DragPayload, target: DropTarget | null) => {
    if (!target) return;
    const insertAt = target.before ? target.index : target.index + 1;
    if (payload.kind === "item") moveItem(payload.from, insertAt);
    else add(payload.source, [payload.fileNo], insertAt);
  };

  const beginPress = (e: PointerEvent, payload: DragPayload) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let active = false;
    let scrollTimer: number | undefined;
    let lastY = y0;
    const autoscroll = () => {
      const grid = gridRef.current;
      if (!grid) return;
      const r = grid.getBoundingClientRect();
      if (lastY < r.top + AUTOSCROLL_EDGE_PX) grid.scrollTop -= AUTOSCROLL_SPEED_PX;
      else if (lastY > r.bottom - AUTOSCROLL_EDGE_PX) grid.scrollTop += AUTOSCROLL_SPEED_PX;
    };
    const onMove = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_THRESHOLD_PX) return;
        active = true;
        scrollTimer = window.setInterval(autoscroll, 30);
      }
      lastY = ev.clientY;
      setDrag({ payload, x: ev.clientX, y: ev.clientY });
      setDrop(dropTargetAt(ev.clientX, ev.clientY));
    };
    const end = (ev: PointerEvent, commit: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.clearInterval(scrollTimer);
      if (active) {
        suppressClick.current = true;
        window.setTimeout(() => (suppressClick.current = false), 0);
        if (commit) finishDrag(payload, dropTargetAt(ev.clientX, ev.clientY));
      }
      setDrag(null);
      setDrop(null);
    };
    const onUp = (ev: PointerEvent) => end(ev, true);
    const onCancel = (ev: PointerEvent) => end(ev, false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    const inInput = ["INPUT", "SELECT"].includes((e.target as HTMLElement).tagName);
    if (e.key === "Escape") close();
    else if (inInput) {
      if (e.key === "Enter") panelRef.current?.focus();
      return;
    } else if (e.key === "ArrowRight" || e.key === "ArrowDown") setCursor((c) => Math.min(c + 1, Math.max(0, items.length - 1)));
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") setCursor((c) => Math.max(0, c - 1));
    else if (e.key === "[") moveItem(cursor, cursor - 1);
    else if (e.key === "]") moveItem(cursor, cursor + 2);
    else if (e.key === "Delete" || e.key === "Backspace") remove(cursor);
    else if (e.key === "Enter" || e.key === " ") openPreviewInSet(starts[cursor] ?? 0);
    else if (e.key === "+" || e.key === "=") resize(size + SIZE_STEP);
    else if (e.key === "-") resize(size - SIZE_STEP);
    else if (e.key.toLowerCase() === "s") save();
    else if (e.key.toLowerCase() === "a") setAddOpen((o) => !o);
    else return;
    e.preventDefault();
  };

  const dropClass = (i: number) => (drop && drop.index === i ? (drop.before ? "drop-before" : "drop-after") : "");
  const dragging = (i: number) => drag?.payload.kind === "item" && drag.payload.from === i;
  const clicked = (f: () => void) => () => {
    if (!suppressClick.current) f();
  };

  const pageCard = (opts: {
    path: string | null;
    no: number;
    folder: string;
    fileNo: number;
    selected: boolean;
    onSelect: () => void;
    onRemove: () => void;
    removeTitle: string;
    onPreview: () => void;
    arrows?: { index: number };
  }) => (
    <div class={`card ${opts.selected ? "cursor" : ""}`} onClick={clicked(opts.onSelect)} onDblClick={opts.onPreview}>
      <Thumb path={opts.path} read={readImage} />
      <div class="caption">
        <span class="no">{opts.no}</span>
        <span class="src" title={`${basename(opts.folder)} の ${opts.fileNo} 枚目`}>
          {basename(opts.folder)}
        </span>
        <span class="file">{opts.fileNo}枚目</span>
      </div>
      {!opts.path && <div class="missing">見つかりません</div>}
      <div class="ops" onClick={(e) => e.stopPropagation()} onDblClick={(e) => e.stopPropagation()}>
        {opts.arrows && (
          <>
            <button title="前へ ([)" disabled={opts.arrows.index === 0} onClick={() => moveItem(opts.arrows!.index, opts.arrows!.index - 1)}>
              ◀
            </button>
            <button title="後ろへ (])" disabled={opts.arrows.index === items.length - 1} onClick={() => moveItem(opts.arrows!.index, opts.arrows!.index + 2)}>
              ▶
            </button>
          </>
        )}
        <button title={opts.removeTitle} onClick={opts.onRemove}>
          ✕
        </button>
      </div>
    </div>
  );

  return (
    <div
      class="list"
      onClick={(e) => {
        e.stopPropagation();
        close();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        class={`list-panel editor ${drag ? "is-dragging" : ""}`}
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onClick={(e) => e.stopPropagation()}
        style={{ "--card": `${size}px` }}
      >
        <div class="list-head">
          <span class="tag">セット</span>
          <input
            type="text"
            value={name}
            placeholder="題名"
            onInput={(e) => {
              setName((e.target as HTMLInputElement).value);
              setDirty(true);
            }}
          />
          <span class="count">{total} ページ</span>
          <label class="size" title="カードの大きさ (+ / -)">
            大きさ
            <input type="range" min={SIZE_MIN} max={SIZE_MAX} step={20} value={size} onInput={(e) => resize(Number((e.target as HTMLInputElement).value))} />
          </label>
          <button class={addOpen ? "on" : ""} onClick={() => setAddOpen((o) => !o)} title="足す元の欄を開く / 閉じる (A)">
            ＋ 足す
          </button>
          <button class="primary" disabled={!dirty || items.length === 0} onClick={save} title="保存 (S)">
            保存
          </button>
          <button onClick={close}>{dirty ? "やめる" : "閉じる"}</button>
          <button
            class={confirm === "delete" ? "danger armed" : "danger"}
            onClick={() => (confirm === "delete" ? onDelete() : setConfirm("delete"))}
            title="セットの定義だけを消します。元の画像は消えません"
          >
            {confirm === "delete" ? "本当に削除" : "セットを削除"}
          </button>
        </div>
        {confirm === "close" && <div class="editor-warn">保存していない変更があります。もう一度 Esc か「やめる」で、変更を捨てて閉じます。</div>}
        {confirm === "delete" && <div class="editor-warn">「本当に削除」を押すとセットが一覧から消えます。元の画像フォルダはそのまま残ります。</div>}
        <div class={`editor-split ${addOpen ? "with-add" : ""}`}>
          <div class="grid" ref={gridRef}>
            {items.map((it, i) =>
              it.kind === "page" ? (
                <div
                  key={it.key}
                  data-item={i}
                  class={`slot ${dragging(i) ? "dragging" : ""} ${dropClass(i)}`}
                  onPointerDown={(e) => beginPress(e, { kind: "item", from: i, path: it.path })}
                >
                  {pageCard({
                    path: it.path,
                    no: (starts[i] ?? 0) + 1,
                    folder: it.folder,
                    fileNo: it.fileNo,
                    selected: i === cursor,
                    onSelect: () => setCursor(i),
                    onRemove: () => remove(i),
                    removeTitle: "セットから外す (Delete)",
                    onPreview: () => openPreviewInSet(starts[i] ?? 0),
                    arrows: { index: i },
                  })}
                </div>
              ) : (
                <div
                  key={it.key}
                  data-item={i}
                  class={`group ${i === cursor ? "cursor" : ""} ${dragging(i) ? "dragging" : ""} ${dropClass(i)}`}
                  onClick={clicked(() => setCursor(i))}
                >
                  <div class="group-head" onPointerDown={(e) => beginPress(e, { kind: "item", from: i, path: it.pages[0]?.path ?? null })} title="ここをつかむと枠ごと動かせます">
                    <span class="grip">⠿</span>
                    <span class="tag rule">自動</span>
                    <span class="label">{it.label}</span>
                    <span class="ops" onClick={(e) => e.stopPropagation()}>
                      <button title="前へ ([)" disabled={i === 0} onClick={() => moveItem(i, i - 1)}>
                        ◀
                      </button>
                      <button title="後ろへ (])" disabled={i === items.length - 1} onClick={() => moveItem(i, i + 2)}>
                        ▶
                      </button>
                      {it.pages.length > 0 && (
                        <button title="1 枚ずつにばらす(以後の自動追加はなくなる)" onClick={() => expand(i)}>
                          ばらす
                        </button>
                      )}
                      <button title="この自動の指定ごと外す (Delete)" onClick={() => remove(i)}>
                        ✕ まとめて外す
                      </button>
                    </span>
                  </div>
                  <div class="group-body">
                    {it.pages.map((p, k) => (
                      <div key={`${it.key}-${k}`} class="slot">
                        {pageCard({
                          path: p.path,
                          no: (starts[i] ?? 0) + k + 1,
                          folder: p.folder,
                          fileNo: p.fileNo,
                          selected: false,
                          onSelect: () => setCursor(i),
                          onRemove: () => removeFromRule(i, k),
                          removeTitle: "この 1 枚を外す(この自動の指定は 1 枚ずつにばらされ、以後の自動追加はなくなる)",
                          onPreview: () => openPreviewInSet((starts[i] ?? 0) + k),
                        })}
                      </div>
                    ))}
                    {it.pages.length === 0 && <div class="none">今は該当するページがありません</div>}
                  </div>
                </div>
              ),
            )}
            {drop && drop.index === items.length && <div class="end-marker">ここに入れる</div>}
            {items.length === 0 && !drop && <div class="none">ページがありません。右の「足す元」からドラッグか ＋ で足してください</div>}
          </div>
          {addOpen && (
            <SourcePane
              works={works}
              initial={initialSource}
              inSet={inSet}
              read={readImage}
              onAdd={(source, nos) => add(source, nos)}
              onPress={beginPress}
              onPreview={(pages, start) => setPreview({ pages, start, inSet: false })}
              clicked={clicked}
            />
          )}
        </div>
        <div class="list-foot">
          ドラッグで並べ替え・足す　ダブルクリック 大きく見る　←→ 選ぶ　[ ] 前後へ　Delete 外す　+ - 大きさ　A 足す元　S 保存　Esc 閉じる
        </div>
        {drag && (
          <div class="drag-ghost" style={{ left: `${drag.x + 14}px`, top: `${drag.y + 14}px` }}>
            {drag.payload.path && cachedThumbnail(drag.payload.path) ? <img src={cachedThumbnail(drag.payload.path)!} /> : <span>移動</span>}
          </div>
        )}
        {preview && (
          <Preview
            pages={preview.pages}
            start={preview.start}
            read={readImage}
            onClose={() => setPreview(null)}
            onOpen={preview.inSet ? (index) => onJump(index) : undefined}
            openDisabledReason={dirty ? "保存してから開けます" : null}
          />
        )}
      </div>
    </div>
  );
}

/**
 * 足す元: フォルダを選び、そのページのカードをセット側へドラッグする(落とした位置に入る)か、
 * ＋ で選んでいるカードの後ろに足す。ダブルクリックで大きく見る
 */
function SourcePane({
  works,
  initial,
  inSet,
  read,
  onAdd,
  onPress,
  onPreview,
  clicked,
}: {
  works: Work[];
  initial: string | null;
  inSet: Set<string>;
  read: Read;
  onAdd: (source: Work, fileNos: number[]) => void;
  onPress: (e: PointerEvent, payload: DragPayload) => void;
  onPreview: (pages: PreviewPage[], start: number) => void;
  clicked: (f: () => void) => () => void;
}) {
  const real = useMemo(() => sortWorks(works.filter((w) => !w.setFile), "newest"), [works]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(initial && real.some((w) => w.path === initial) ? initial : (real[0]?.path ?? null));
  const listRef = useRef<HTMLUListElement>(null);
  const rows = useMemo(() => real.filter((w) => matchesQuery(w, query)), [real, query]);
  const source = real.find((w) => w.path === selected) ?? null;
  const pages = useMemo(() => (source ? source.pages.map((p, i) => ({ path: p, label: `${source.name} の ${i + 1} 枚目` })) : []), [source]);

  useEffect(() => {
    listRef.current?.querySelector(".cursor")?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div class="source">
      <div class="source-head">
        <input type="text" placeholder="足す元のフォルダを絞り込み" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
      </div>
      <ul class="source-list" ref={listRef}>
        {rows.map((w) => (
          <li key={w.path} class={w.path === selected ? "cursor" : ""} onClick={() => setSelected(w.path)} title={w.path}>
            {w.author && <span class="author">{w.author} / </span>}
            {w.name}
            <small> {w.pages.length}p</small>
          </li>
        ))}
        {rows.length === 0 && <li class="none">該当するフォルダがありません</li>}
      </ul>
      {source && (
        <>
          <div class="source-bar">
            <span class="src-name">{source.name}</span>
            <button onClick={() => onAdd(source, source.pages.map((_, i) => i + 1))}>全部足す</button>
          </div>
          <div class="grid source-grid">
            {source.pages.map((p, i) => (
              <div key={p} class="slot" onPointerDown={(e) => onPress(e, { kind: "source", source, fileNo: i + 1, path: p })}>
                <div class={`card ${inSet.has(p) ? "added" : ""}`} onClick={clicked(() => {})} onDblClick={() => onPreview(pages, i)}>
                  <Thumb path={p} read={read} />
                  <div class="caption">
                    <span class="file">{i + 1}枚目</span>
                    {inSet.has(p) && <span class="check">✓ 入っている</span>}
                  </div>
                  <div class="ops" onClick={(e) => e.stopPropagation()} onDblClick={(e) => e.stopPropagation()}>
                    <button title="選んでいるカードの後ろに足す" onClick={() => onAdd(source, [i + 1])}>
                      ＋ 足す
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
