import { useEffect, useState } from "preact/hooks";
import { visiblePages, type StripLayout } from "../core/strip";
import type { Size } from "../core/types";
import type { ImageCache } from "./imageCache";

interface Props {
  /** 元のページの画像パス */
  pages: string[];
  layout: StripLayout;
  scrollY: number;
  viewport: Size;
  panX: number;
  cache: ImageCache;
  /** true なら今の位置まで滑らかに動かす(隣のページへの移動)。false なら瞬間移動(ランダムや作品の切り替え) */
  animate: boolean;
  /** ページの画像が表示できる状態になったら呼ぶ(自動再生の間隔を数え始める合図) */
  onLoaded?: (path: string) => void;
}

/**
 * 帯の描画。画面の前後 1 画面ぶんにかかる仮想ページだけ <img> を置く。
 * 見開きを分けた半分は、元の画像を 2 倍の幅で置いて、箱の外にはみ出した側を隠す。
 */
export function StripViewer({ pages, layout, scrollY, viewport, panX, cache, animate, onLoaded }: Props) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const visible = visiblePages(layout, scrollY, viewport.height, viewport.height);
  const visibleKey = visible.map((i) => layout.pages[i]!.page).join(",");

  useEffect(() => {
    let alive = true;
    const wanted = new Set(visible.map((i) => pages[layout.pages[i]!.page]).filter((p): p is string => !!p));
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
    // visible の中身(ページ番号)が変わったときだけ走らせる
  }, [visibleKey, pages, cache]);

  return (
    <div class="strip" style={{ transform: `translateY(${-scrollY}px)`, transition: animate ? undefined : "none" }}>
      {visible.map((i) => {
        const v = layout.pages[i]!;
        const path = pages[v.page]!;
        const w = layout.widths[i]!;
        const h = layout.heights[i]!;
        const left = w <= viewport.width ? (viewport.width - w) / 2 : -(w - viewport.width) * panX;
        const url = urls[path];
        const half = v.part !== "full";
        return (
          <div key={`${path}#${v.part}`} class="strip-page" style={{ top: `${layout.tops[i]}px`, left: `${left}px`, width: `${w}px`, height: `${h}px` }}>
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
    </div>
  );
}
