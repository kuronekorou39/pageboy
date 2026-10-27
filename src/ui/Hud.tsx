import type { Action } from "../core/keymap";
import type { ViewMode } from "../core/settings";
import type { FolderMode } from "../core/types";

interface Props {
  visible: boolean;
  workName: string;
  author: string | null;
  page: number;
  pageCount: number;
  /** ページ内の位置。ページ送りなら「2 / 3」、連続なら「42%」 */
  position: string;
  playing: boolean;
  intervalMs: number;
  /** なめらかに流しているか */
  smooth: boolean;
  /** なめらか送りで画面 1 つぶん流す時間 */
  smoothScreenMs: number;
  zoom: number;
  mode: FolderMode;
  /** true ならライブラリ全体からランダムに進んでいる(mode より優先) */
  libraryRandom: boolean;
  viewMode: ViewMode;
  /** セット(複数フォルダから集めた作品)か */
  isSet: boolean;
  /** いま見ているページがお気に入りか */
  favorite: boolean;
  /** この作品のお気に入りページ数 */
  favoriteCount: number;
  sortLabel: string;
  message: string | null;
  onHelp: () => void;
  onList: () => void;
  /** 操作のキーの名前(付け替えを反映)。キーがなければ null */
  keyName: (action: Action) => string | null;
}

export function Hud(p: Props) {
  const k = (a: Action) => p.keyName(a);
  const withKey = (text: string, a: Action) => (k(a) ? `${text} (${k(a)})` : text);
  const order = p.libraryRandom ? "🔀 全体ランダム" : p.mode === "random" ? "🔀 ランダム" : `→ 順番(${p.sortLabel})`;
  return (
    <>
      <div class={`dot ${p.playing ? "playing" : ""}`} title={p.playing ? "自動再生中" : "停止中"} />
      <div class={`corner ${p.visible ? "visible" : ""}`}>
        <button
          class="corner-button"
          title={withKey("作品一覧", "open-list")}
          onClick={(e) => {
            e.stopPropagation();
            p.onList();
          }}
        >
          ≡
        </button>
        <button
          class="corner-button"
          title={withKey("操作一覧", "toggle-help")}
          onClick={(e) => {
            e.stopPropagation();
            p.onHelp();
          }}
        >
          ?
        </button>
      </div>
      <div class={`hud ${p.visible ? "visible" : ""}`}>
        <span class={`heart ${p.favorite ? "on" : ""}`} title={withKey(p.favorite ? "お気に入りを外す" : "お気に入りにする", "toggle-favorite")}>
          {p.favorite ? "♥" : "♡"}
          {p.favoriteCount > 0 && <small>{p.favoriteCount}</small>}
        </span>
        <span class="name">
          {p.author && <span class="author">{p.author} / </span>}
          {p.isSet && <span class="tag">セット</span>}
          {p.workName}
        </span>
        {p.message && <span class="msg">{p.message}</span>}
        <span>{p.page + 1} / {p.pageCount}</span>
        <span>▾ {p.position}</span>
        <span title={p.smooth ? "なめらか: 画面 1 つぶん流す時間" : "段送り: 次へ送るまでの時間"}>
          {p.playing ? "▶" : "❚❚"} {p.smooth ? `〰 ${(p.smoothScreenMs / 1000).toFixed(1)}s/画面` : `${(p.intervalMs / 1000).toFixed(1)}s`}
        </span>
        <span>×{p.zoom.toFixed(2)}</span>
        <span>{p.viewMode === "strip" ? "⇣ 連続" : "⇩ ページ"}</span>
        <span>{order}</span>
        <span class="hint">{[k("open-list") && `${k("open-list")} 一覧`, k("toggle-help") && `${k("toggle-help")} 操作`].filter(Boolean).join(" / ")}</span>
      </div>
    </>
  );
}
