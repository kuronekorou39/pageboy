import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { naturalCompare } from "../core/library";
import { setFileName } from "../core/sets";

export interface SetChoice {
  /** 定義ファイルのパス */
  path: string;
  title: string;
  /** 今のページ数 */
  pageCount: number;
  /** 新しく作るなら true */
  isNew: boolean;
}

interface Props {
  /** 既にあるセット */
  sets: { path: string; title: string; pageCount: number; dir: string }[];
  /** 新しいセットを作るフォルダ(今のページがある作品の、ひとつ上) */
  newDir: string;
  /** 何を足すのかの説明(作品名とページ番号) */
  pageLabel: string;
  onPick: (choice: SetChoice) => void;
  onClose: () => void;
}

/**
 * 今見ているページを足す先のセットを選ぶ。文字を打つと絞り込み、
 * 一致するものがなければ「その名前で新しく作る」が出る。↑↓ と Enter、またはクリックで決める。
 */
export function SetPicker({ sets, newDir, pageLabel, onPick, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const rows: SetChoice[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sameDir = (d: string) => d.replace(/\\/g, "/").toLowerCase() === newDir.replace(/\\/g, "/").toLowerCase();
    const hits = sets
      .filter((s) => !q || s.title.toLowerCase().includes(q))
      // 同じ作者のフォルダにあるセットを先に
      .sort((a, b) => Number(sameDir(b.dir)) - Number(sameDir(a.dir)) || naturalCompare(a.title, b.title))
      .map((s) => ({ path: s.path, title: s.title, pageCount: s.pageCount, isNew: false }));
    const title = query.trim();
    if (title && !sets.some((s) => s.title === title)) {
      const sep = newDir.includes("\\") ? "\\" : "/";
      hits.push({ path: `${newDir}${sep}${setFileName(title)}`, title, pageCount: 0, isNew: true });
    }
    return hits;
  }, [sets, query, newDir]);

  useEffect(() => setCursor(0), [query]);
  useEffect(() => inputRef.current?.focus(), []);

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") setCursor((c) => Math.min(c + 1, Math.max(0, rows.length - 1)));
    else if (e.key === "ArrowUp") setCursor((c) => Math.max(0, c - 1));
    else if (e.key === "Enter") {
      const r = rows[cursor];
      if (r) onPick(r);
    } else return;
    e.preventDefault();
  };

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
      <div class="list-panel picker" onClick={(e) => e.stopPropagation()}>
        <div class="list-head">
          <input
            ref={inputRef}
            type="text"
            placeholder="セットの名前(なければ新しく作る)"
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          />
          <button class="close" onClick={onClose} title="閉じる (Esc)">
            ×
          </button>
        </div>
        <div class="picker-what">足すページ: {pageLabel}</div>
        <ul class="list-body">
          {rows.map((r, i) => (
            <li key={r.path} class={i === cursor ? "cursor" : ""} onClick={() => onPick(r)} onMouseMove={() => setCursor(i)}>
              <span class="title">
                {r.isNew ? <span class="tag new">新規</span> : <span class="tag">セット</span>}
                {r.title}
              </span>
              <span class="pages">{r.isNew ? "" : `${r.pageCount}p`}</span>
            </li>
          ))}
          {rows.length === 0 && <li class="none">セットがまだありません。名前を打つと新しく作れます</li>}
        </ul>
        <div class="list-foot">↑↓ 選ぶ　Enter 足す　Esc やめる　　並べ替えや削除は、セットを開いて B</div>
      </div>
    </div>
  );
}
