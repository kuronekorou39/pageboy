import { useEffect, useState } from "preact/hooks";
import type { Direction } from "../core/settings";
import { minimapView, pageLeft, visiblePages, type StripLayout } from "../core/strip";
import type { Size } from "../core/types";
import type { ImageCache } from "./imageCache";
import { cachedThumbnail, requestThumbnail } from "./thumbs";

/** 作品の境目に出す帯(その下から始まる作品の題名) */
export interface WorkSeparator {
  /** 帯の上端(帯の座標) */
  y: number;
  title: string;
}

interface Props {
  /** 帯に並ぶ画像パス(前後の作品をつないだときは、つないだ並び) */
  pages: string[];
  /** pages と同じ並びの、作品をまたいでも変わらない識別子(描画の使い回しに使う) */
  pageKeys: string[];
  layout: StripLayout;
  scrollY: number;
  /**
   * 帯の座標に足して描く量。前後の作品をつなぎ直しても絵が動かないように、
   * 作品が隣に切り替わったときはこれで帯の原点のずれを打ち消す
   */
  origin: number;
  separators: WorkSeparator[];
  separatorHeight: number;
  /** 帯の計算に使った画面の大きさ(横に送るときは縦横を入れ替えたもの) */
  viewport: Size;
  /** 実際の画面の大きさ */
  screen: Size;
  /** 送る向き。帯の座標(縦)を画面のどちら向きに並べるか */
  direction: Direction;
  panX: number;
  cache: ImageCache;
  /** true なら今の位置まで滑らかに動かす(隣のページへの移動)。false なら瞬間移動(ランダムや作品の切り替え) */
  animate: boolean;
  /** ページの画像が表示できる状態になったら呼ぶ(自動再生の間隔を数え始める合図) */
  onLoaded?: (path: string) => void;
  /** 左上に全体図(帯の並びと、映っている範囲)を出すか */
  minimap: boolean;
  /** 全体図のサムネイルを作るための読み込み */
  readImage: (path: string) => Promise<ArrayBuffer>;
}

/** 全体図の幅(横に送るときは高さ) */
const MINIMAP_WIDTH_PX = 180;
const MINIMAP_HEIGHT_H_PX = 120;
/** 全体図の上の余白と、下に空けておく高さ(HUD と重ならないように) */
const MINIMAP_TOP_PX = 10;
const MINIMAP_LEFT_PX = 10;
const MINIMAP_BOTTOM_RESERVE_PX = 60;
/** 横長の全体図の右に空けておく幅(右上のボタンと重ならないように) */
const MINIMAP_RIGHT_RESERVE_PX = 100;

/**
 * 帯の座標(main: 送る向きの位置、cross: それと直交する位置)の箱を、画面の向きに置く。
 * span は送る向きの画面の長さ(左へ送るときに右端から並べるため)
 */
function placeBox(direction: Direction, span: number, main: number, cross: number, mainLen: number, crossLen: number) {
  if (direction === "down") return { top: `${main}px`, left: `${cross}px`, width: `${crossLen}px`, height: `${mainLen}px` };
  const left = direction === "right" ? main : span - main - mainLen;
  return { left: `${left}px`, top: `${cross}px`, width: `${mainLen}px`, height: `${crossLen}px` };
}

/** 帯を送る向きに d だけ進めた見た目にする */
function shift(direction: Direction, d: number): string {
  if (direction === "down") return `translateY(${-d}px)`;
  return direction === "right" ? `translateX(${-d}px)` : `translateX(${d}px)`;
}

/**
 * 帯の描画。画面の前後 1 画面ぶんにかかる仮想ページだけ <img> を置く。
 * 見開きを分けた半分は、元の画像を 2 倍の幅で置いて、箱の外にはみ出した側を隠す。
 */
export function StripViewer(p: Props) {
  const { pages, pageKeys, layout, scrollY, origin, viewport, screen, direction, panX, cache, animate, onLoaded } = p;
  const [urls, setUrls] = useState<Record<string, string>>({});
  const visible = visiblePages(layout, scrollY, viewport.height, viewport.height);
  const visibleKey = visible.map((i) => pageKeys[layout.pages[i]!.page]).join(",");
  const span = viewport.height;

  useEffect(() => {
    let alive = true;
    const wanted = new Set(visible.map((i) => pages[layout.pages[i]!.page]).filter((path): path is string => !!path));
    for (const path of wanted) {
      // キャッシュから追い出された画像は URL が変わるので、見えるたびに取り直す
      cache.get(path).then(
        (img) => {
          if (!alive) return;
          setUrls((u) => (u[path] === img.url ? u : { ...u, [path]: img.url }));
          onLoaded?.(path);
        },
        () => {},
      );
    }
    return () => {
      alive = false;
    };
    // visible の中身(ページ)が変わったときだけ走らせる
  }, [visibleKey, cache]);

  const top = scrollY - viewport.height;
  const bottom = scrollY + 2 * viewport.height;
  return (
    <>
      <div
        class="strip"
        style={{ height: `${screen.height}px`, transform: shift(direction, origin + scrollY), transition: animate ? undefined : "none" }}
      >
        {visible.map((i) => {
          const v = layout.pages[i]!;
          const path = pages[v.page]!;
          const w = layout.widths[i]!;
          const h = layout.heights[i]!;
          const left = pageLeft(w, viewport.width, panX);
          const url = urls[path];
          // 見開きを分けるのは下へ送るときだけ
          const half = v.part !== "full";
          return (
            <div key={`${pageKeys[v.page]}#${v.part}`} class="strip-page" style={placeBox(direction, span, origin + layout.tops[i]!, left, h, w)}>
              {url && (
                <img
                  src={url}
                  draggable={false}
                  style={half ? { width: `${w * 2}px`, height: `${h}px`, transform: `translateX(${v.part === "right" ? -w : 0}px)` } : undefined}
                />
              )}
            </div>
          );
        })}
        {p.separators
          .filter((s) => s.y + p.separatorHeight >= top && s.y <= bottom)
          .map((s) => (
            <div
              key={s.title}
              class={`work-sep ${direction === "down" ? "" : "vertical"}`}
              style={placeBox(direction, span, origin + s.y, 0, p.separatorHeight, viewport.width)}
            >
              <span>{s.title}</span>
            </div>
          ))}
      </div>
      {p.minimap && (
        <Minimap
          pages={pages}
          pageKeys={pageKeys}
          layout={layout}
          scrollY={scrollY}
          origin={origin}
          viewport={viewport}
          screen={screen}
          direction={direction}
          panX={panX}
          urls={urls}
          animate={animate}
          readImage={p.readImage}
        />
      )}
    </>
  );
}

interface MinimapProps {
  pages: string[];
  pageKeys: string[];
  layout: StripLayout;
  scrollY: number;
  origin: number;
  viewport: Size;
  screen: Size;
  direction: Direction;
  panX: number;
  /** 本体で読み込み済みの原寸の URL(サムネイルができるまでの代わり) */
  urls: Record<string, string>;
  animate: boolean;
  readImage: (path: string) => Promise<ArrayBuffer>;
}

/**
 * 左上の全体図。帯のページを送る向きに並べ、映っている範囲を枠で示す。入りきらない分は切る。
 * 下へ送るときは縦長、横へ送るときは上端に横長に出す
 */
function Minimap({ pages, pageKeys, layout, scrollY, origin, viewport, screen, direction, panX, urls, animate, readImage }: MinimapProps) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const down = direction === "down";
  const crossMax = down ? MINIMAP_WIDTH_PX : MINIMAP_HEIGHT_H_PX;
  const mainMax = down ? screen.height - MINIMAP_TOP_PX - MINIMAP_BOTTOM_RESERVE_PX : screen.width - MINIMAP_LEFT_PX - MINIMAP_RIGHT_RESERVE_PX;
  const m = minimapView(layout, scrollY, viewport, panX, crossMax, mainMax);
  const wanted = m ? [...new Set(m.indices.map((i) => pages[layout.pages[i]!.page]!))] : [];
  const wantedKey = wanted.join("\n");

  useEffect(() => {
    let alive = true;
    const jobs = wanted
      .filter((path) => !cachedThumbnail(path))
      .map((path) => {
        const job = requestThumbnail(path, readImage);
        job.promise.then(
          (url) => alive && setThumbs((t) => (t[path] === url ? t : { ...t, [path]: url })),
          () => {},
        );
        return job;
      });
    return () => {
      alive = false;
      jobs.forEach((j) => j.cancel());
    };
  }, [wantedKey, readImage]);

  if (!m) return null;
  // 本体と同じく origin を足して描く(作品が隣に切り替わっても全体図が跳ねないように)
  const o = origin * m.scale;
  // 全体図の中での送る向きの長さ(m.height)と、それに直交する長さ(m.width)
  const span = m.height;
  const frame = down ? { width: `${m.width}px`, height: `${m.height}px` } : { width: `${m.height}px`, height: `${m.width}px` };
  return (
    <div class={`minimap ${down ? "" : "h"} ${animate ? "" : "instant"}`} style={{ top: `${MINIMAP_TOP_PX}px`, ...frame }}>
      <div class="minimap-inner" style={{ transform: shift(direction, o + m.top * m.scale) }}>
        {m.indices.map((i, k) => {
          const v = layout.pages[i]!;
          const path = pages[v.page]!;
          const b = m.boxes[k]!;
          const url = cachedThumbnail(path) ?? thumbs[path] ?? urls[path];
          const half = v.part !== "full";
          return (
            <div key={`${pageKeys[v.page]}#${v.part}`} class="minimap-page" style={placeBox(direction, span, o + b.y, b.x, b.height, b.width)}>
              {url && (
                <img
                  src={url}
                  draggable={false}
                  style={half ? { width: `${b.width * 2}px`, height: `${b.height}px`, transform: `translateX(${v.part === "right" ? -b.width : 0}px)` } : undefined}
                />
              )}
            </div>
          );
        })}
        <div class="minimap-view" style={placeBox(direction, span, o + m.view.y, m.view.x, m.view.height, m.view.width)} />
      </div>
    </div>
  );
}
