import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { SORT_LABELS, SORT_ORDERS, matchesQuery, type SortOrder } from "../core/library";
import type { Work } from "../core/types";

interface Props {
  /** 表示順に並んだ作品 */
  works: Work[];
  /** いま読んでいる作品(works の添字)。なければ -1 */
  currentIndex: number;
  sortOrder: SortOrder;
  favorites: Record<string, number[]>;
  hiddenWorks: string[];
  onSelect: (index: number) => void;
  onSortChange: (order: SortOrder) => void;
  onToggleHidden: (index: number) => void;
  onClose: () => void;
}

const PAGE_JUMP = 10;

function formatDate(t: number | null): string {
  if (t === null) return "";
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 作品一覧。文字で絞り込み、並び順を選び、↑↓ と Enter(またはクリック)で開く。
 * 開いているあいだのキー入力はここで消費し、ビューアの 1 キー操作には渡さない。
 */
export function LibraryList({ works, currentIndex, sortOrder, favorites, hiddenWorks, onSelect, onSortChange, onToggleHidden, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const hiddenSet = useMemo(() => new Set(hiddenWorks), [hiddenWorks]);
  const rows = useMemo(
    () =>
      works
        .map((work, index) => ({ work, index, hidden: hiddenSet.has(work.path) }))
        .filter(
          ({ work, hidden }) =>
            matchesQuery(work, query) && (!favOnly || (favorites[work.path]?.length ?? 0) > 0) && (showHidden || !hidden),
        ),
    [works, query, favOnly, favorites, hiddenSet, showHidden],
  );

  const [cursor, setCursor] = useState(() => Math.max(0, rows.findIndex((r) => r.index === currentIndex)));

  // 絞り込みが変わったら、いまの作品が残っていればそこ、なければ先頭へ
  useEffect(() => {
    const i = rows.findIndex((r) => r.index === currentIndex);
    setCursor((c) => (i >= 0 ? i : Math.min(c, Math.max(0, rows.length - 1))));
  }, [rows, currentIndex]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    listRef.current?.children[cursor]?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const move = (delta: number) => setCursor((c) => Math.min(Math.max(0, c + delta), Math.max(0, rows.length - 1)));

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    switch (e.key) {
      case "Escape":
        onClose();
        break;
      case "ArrowDown":
        move(1);
        break;
      case "ArrowUp":
        move(-1);
        break;
      case "PageDown":
        move(PAGE_JUMP);
        break;
      case "PageUp":
        move(-PAGE_JUMP);
        break;
      case "Home":
        setCursor(0);
        break;
      case "End":
        setCursor(Math.max(0, rows.length - 1));
        break;
      case "Enter": {
        const r = rows[cursor];
        if (r) onSelect(r.index);
        break;
      }
      case "Delete": {
        const r = rows[cursor];
        if (r) onToggleHidden(r.index);
        break;
      }
      default:
        return; // 文字入力は input に任せる
    }
    e.preventDefault();
  };

  const favTotal = Object.keys(favorites).length;

  return (
    <div
      class="list"
      onKeyDown={onKeyDown}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onWheel={(e) => e.stopPropagation()}
    >
      <div class="list-panel" onClick={(e) => e.stopPropagation()}>
        <div class="list-head">
          <input
            ref={inputRef}
            type="text"
            placeholder="作者名・題名で絞り込み(空白区切りで AND)"
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          />
          <select value={sortOrder} onChange={(e) => onSortChange((e.target as HTMLSelectElement).value as SortOrder)}>
            {SORT_ORDERS.map((o) => (
              <option key={o} value={o}>
                {SORT_LABELS[o]}
              </option>
            ))}
          </select>
          <label class={`check ${favTotal === 0 ? "disabled" : ""}`}>
            <input type="checkbox" checked={favOnly} disabled={favTotal === 0} onChange={(e) => setFavOnly((e.target as HTMLInputElement).checked)} />
            ♥ のみ
          </label>
          <label class={`check ${hiddenWorks.length === 0 ? "disabled" : ""}`}>
            <input type="checkbox" checked={showHidden} disabled={hiddenWorks.length === 0} onChange={(e) => setShowHidden((e.target as HTMLInputElement).checked)} />
            飛ばした作品も表示{hiddenWorks.length > 0 && `(${hiddenWorks.length})`}
          </label>
          <span class="count">
            {rows.length} / {works.length}
          </span>
          <button class="close" onClick={onClose} title="閉じる (Esc)">
            ×
          </button>
        </div>
        <ul class="list-body" ref={listRef}>
          {rows.map((r, i) => {
            const favs = favorites[r.work.path]?.length ?? 0;
            return (
              <li
                key={r.work.path}
                class={`${i === cursor ? "cursor" : ""} ${r.index === currentIndex ? "current" : ""} ${r.hidden ? "hidden" : ""}`}
                onClick={() => onSelect(r.index)}
                onMouseMove={() => setCursor(i)}
              >
                <span class="date">{formatDate(r.work.date)}</span>
                <span class="author">{r.work.author ?? ""}</span>
                <span class="title">
                  {r.work.setFile && <span class="tag">セット</span>}
                  {r.work.name}
                  {r.hidden && <em> 飛ばし中</em>}
                </span>
                <span class="pages">{r.work.pages.length}p</span>
                <span class="favs">{favs > 0 ? `♥${favs}` : ""}</span>
              </li>
            );
          })}
          {rows.length === 0 && <li class="none">該当する作品がありません</li>}
        </ul>
        <div class="list-foot">↑↓ 選ぶ　Enter 開く　Delete 飛ばす / 戻す　Esc 閉じる　　読んでいた位置から続きます。先頭から読むには開いてから Home</div>
      </div>
    </div>
  );
}
