import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { actionForKey, codeMap, keyNameOf, mirrorArrows, resolveBindings, type Action } from "../core/keymap";
import { SORT_LABELS, basename, buildLibrary, dirname, findWorkIndex, nextSortOrder, pageIndex, sortWorks, type SortOrder } from "../core/library";
import { addPageToSetText, folderRef, rewriteSetText } from "../core/sets";
import {
  backward,
  firstPage,
  forward,
  nextPage,
  nextVisibleWork,
  nextWork,
  prevPage,
  prevVisibleWork,
  prevWork,
  type NavContext,
} from "../core/navigation";
import { ShuffleBag } from "../core/random";
import {
  DEFAULT_SETTINGS,
  DIRECTION_LABELS,
  faster,
  favoriteCount,
  folderState,
  isFavorite,
  isHiddenPage,
  isHiddenWork,
  nextDirection,
  parseSettings,
  SMOOTH_PAUSE_MS,
  slower,
  splitSpreadsFor,
  toggleFavorite,
  toggleHiddenPage,
  toggleHiddenWork,
  toggleMode,
  toggleMotion,
  toggleViewMode,
  zoomIn,
  zoomOut,
  type Settings,
} from "../core/settings";
import { atEnd, fitsScreen, rangeOfSteps, smoothJump, stepAtOrBefore, type ScrollRange } from "../core/smooth";
import { clampStep } from "../core/steps";
import {
  chainLayouts,
  clampScroll,
  layoutStrip,
  maxScroll,
  pageAtScroll,
  pageSteps,
  rescaleScroll,
  scrollForPage,
  virtualPages,
  type ChainPart,
  type StripLayout,
} from "../core/strip";
import type { Cursor, Library, Size, Work } from "../core/types";
import { backend, type AppInfo } from "./backend";
import { Help } from "./Help";
import { Hud } from "./Hud";
import { ImageCache } from "./imageCache";
import { LibraryList } from "./LibraryList";
import { SetEditor } from "./SetEditor";
import { SetPicker, type SetChoice } from "./SetPicker";
import { StripViewer } from "./StripViewer";

const HUD_VISIBLE_MS = 2500;
const WHEEL_THROTTLE_MS = 250;
const SAVE_DEBOUNCE_MS = 400;
const PAN_STEP = 0.1;
const HISTORY_MAX = 200;
/** ページの間に空ける黒い帯(画面 px)。ページの境目が分かるようにする */
const STRIP_GAP_PX = 16;
/** 作品の境目の帯(次の作品の題名を出す)の高さ */
const WORK_GAP_PX = 72;
/** 縦横が読めない画像があったときの仮の大きさ(B5 比率) */
const FALLBACK_PAGE_SIZE: Size = { width: 1000, height: 1400 };
/** ランダムで飛ばすページを引いたときに引き直す回数の上限 */
const RANDOM_RETRY = 64;
const LAST = Number.POSITIVE_INFINITY;
/** なめらか送りで手で飛んだあと、流すのを止めておく時間(飛ぶアニメーションのあいだ) */
const SMOOTH_JUMP_HOLD_MS = 400;
/** なめらか送りの 1 コマで進める時間の上限(ウィンドウが隠れていた後に大きく飛ばないように) */
const SMOOTH_MAX_FRAME_MS = 100;

function viewportSize(): Size {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** 縦横を入れ替える(横に送るとき、帯の計算は縦のまま使うため) */
function transposeSizes(sizes: Size[]): Size[] {
  return sizes.map((s) => ({ width: s.height, height: s.width }));
}

export function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  /** 走査結果(名前順)。表示順は settings.sortOrder で並べ替えた library を使う */
  const [rawLibrary, setRawLibrary] = useState<Library | null>(null);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [screen, setScreen] = useState<Size>(viewportSize);
  /**
   * 帯の計算に使う画面の大きさ。横に送るときは縦横を入れ替え、帯の計算(縦向き)をそのまま使う。
   * 描くときに StripViewer が横に並べ直す
   */
  const horizontal = settings.direction !== "down";
  const viewport = useMemo<Size>(() => (horizontal ? { width: screen.height, height: screen.width } : screen), [horizontal, screen]);
  const [playing, setPlaying] = useState(false);
  const [panX, setPanX] = useState(0.5);
  const [helpOpen, setHelpOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  /** セットの定義ファイルのパス → 中身(アプリから足すときに書き換える元) */
  const [setTexts, setSetTexts] = useState<Record<string, string>>({});
  const [hudVisible, setHudVisible] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  /** 作品パス → 各ページの縦横(ヘッダから読む)。帯のレイアウトに使う */
  const [sizes, setSizes] = useState<Record<string, Size[]>>({});
  /** 連続スクロールの位置。Infinity は末尾 */
  const [stripY, setStripY] = useState(0);
  /** 表示できる状態になった画像のパス。自動再生はこれを待ってから間隔を数える */
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  /** なめらか送り(ページ送りのとき)の位置。null ならカーソルのステップの位置 */
  const [smoothY, setSmoothY] = useState<number | null>(null);
  /** なめらか送りで毎コマ動かしているあいだ true(CSS のアニメーションを切る) */
  const [glide, setGlide] = useState(false);

  const cache = useRef(new ImageCache(backend.readImage, 12));
  const bags = useRef(new Map<string, ShuffleBag>());
  const libraryBag = useRef<{ total: number; bag: ShuffleBag } | null>(null);
  const history = useRef<Cursor[]>([]);
  const hudTimer = useRef<number | undefined>(undefined);
  const lastWheel = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;

  const library: Library | null = useMemo(
    () => (rawLibrary ? { root: rawLibrary.root, works: sortWorks(rawLibrary.works, settings.sortOrder) } : null),
    [rawLibrary, settings.sortOrder],
  );
  const hiddenPages = settings.hiddenPages;
  const hiddenWorks = settings.hiddenWorks;
  const pages = useMemo(
    () => (library ? pageIndex(library, (w, p) => !hiddenWorks.includes(w.path) && !(hiddenPages[w.path]?.includes(p) ?? false)) : null),
    [library, hiddenPages, hiddenWorks],
  );

  const folders = settings.folders;
  const libraryRandom = settings.libraryRandom;
  const nav: NavContext | null = useMemo(
    () =>
      library && pages
        ? {
            library,
            libraryRandom,
            modeOf: (w) => folders[w.path]?.mode ?? "sequential",
            isHiddenPage: (w, p) => hiddenPages[w.path]?.includes(p) ?? false,
            isHiddenWork: (w) => hiddenWorks.includes(w.path),
            randomPage: (w, current) => {
              let bag = bags.current.get(w.path);
              if (!bag) {
                bag = new ShuffleBag(w.pages.length);
                bags.current.set(w.path, bag);
              }
              const hidden = hiddenPages[w.path] ?? [];
              let p = bag.next(current);
              for (let i = 0; i < RANDOM_RETRY && hidden.includes(p); i++) p = bag.next(current);
              return hidden.includes(p) ? current : p;
            },
            randomAnywhere: (current) => {
              // 全ページを 1 本の袋に入れて引く。引き切るまで同じページは出ない
              let lb = libraryBag.current;
              if (!lb || lb.total !== pages.total) {
                lb = { total: pages.total, bag: new ShuffleBag(pages.total) };
                libraryBag.current = lb;
              }
              return pages.locate(lb.bag.next(pages.indexOf(current)));
            },
          }
        : null,
    [library, pages, folders, libraryRandom, hiddenPages, hiddenWorks],
  );
  const navRef = useRef(nav);
  navRef.current = nav;

  const work: Work | null = library && cursor ? (library.works[cursor.work] ?? null) : null;
  const mode = work ? folderState(settings, work.path).mode : "sequential";
  /** 連続スクロール(画面高さずつ自由に送る)。順番に読むときだけ。ランダムはページ送りで動かす */
  const stripActive = settings.viewMode === "strip" && mode === "sequential" && !settings.libraryRandom && work !== null;

  // ---- 帯のレイアウト。ページ送りも連続スクロールも同じ帯の上を動く ----
  const workSizes = work ? sizes[work.path] : undefined;
  const hasSizes = workSizes !== undefined;
  const workHidden = work ? hiddenPages[work.path] : undefined;
  const splitSpreads = work ? splitSpreadsFor(settings, work.path) : settings.splitSpreads;
  const layout: StripLayout | null = useMemo(() => {
    if (!workSizes) return null;
    const hidden = new Set(workHidden ?? []);
    // 横に並べるときは見開きを分けない(高さに合わせればそのまま収まる)
    const virtuals = virtualPages(horizontal ? transposeSizes(workSizes) : workSizes, { splitSpreads: splitSpreads && !horizontal, isHidden: (p) => hidden.has(p) });
    return layoutStrip(virtuals, viewport.width, settings.zoom, STRIP_GAP_PX);
  }, [workSizes, workHidden, splitSpreads, horizontal, viewport.width, settings.zoom]);

  // ページ送り: カーソルのページを画面高さで割ったステップ(帯の座標)
  const steps = useMemo(
    () => (layout && cursor ? pageSteps(layout, cursor.page, viewport.height, settings.overlap) : [0]),
    [layout, cursor, viewport.height, settings.overlap],
  );
  const stepCount = steps.length;
  const step = cursor ? clampStep(cursor.step, stepCount) : 0;
  const pageY = steps[step] ?? 0;

  // ---- 作品をつなぐ。順番に読むときは前後の作品も同じ帯に並べ、境目をまたいで流す ----
  const chainOn = !!nav && !!cursor && !!work && !settings.libraryRandom && mode === "sequential";
  /** つなぐ相手。順番モードの作品だけ(ランダムモードの作品は隣でも区切る) */
  const neighbor = (i: number): Work | null => {
    const w = i >= 0 ? library?.works[i] : undefined;
    return w && folderState(settings, w.path).mode === "sequential" ? w : null;
  };
  const nextIdx = chainOn ? nextVisibleWork(nav!, cursor!.work) : -1;
  const prevIdx = chainOn ? prevVisibleWork(nav!, cursor!.work) : -1;
  const nextW = neighbor(nextIdx);
  const prevW = neighbor(prevIdx);
  const makeLayout = (w: Work | null): StripLayout | null => {
    const sz = w ? sizes[w.path] : undefined;
    if (!w || !sz) return null;
    const hidden = new Set(hiddenPages[w.path] ?? []);
    const virtuals = virtualPages(horizontal ? transposeSizes(sz) : sz, {
      splitSpreads: splitSpreadsFor(settings, w.path) && !horizontal,
      isHidden: (p) => hidden.has(p),
    });
    return layoutStrip(virtuals, viewport.width, settings.zoom, STRIP_GAP_PX);
  };
  const layoutDeps = [sizes, hiddenPages, settings.folders, settings.splitSpreads, horizontal, viewport.width, settings.zoom];
  const nextWorkLayout = useMemo(() => makeLayout(nextW), [nextW, ...layoutDeps]);
  const prevWorkLayout = useMemo(() => makeLayout(prevW), [prevW, ...layoutDeps]);
  /** 今の作品の帯の座標で、前の作品の上端から次の作品の末尾まで動ける */
  const curMax = layout ? maxScroll(layout, viewport.height) : 0;
  const chainMin = prevWorkLayout ? -(prevWorkLayout.total + WORK_GAP_PX) : 0;
  const chainMax = layout && nextWorkLayout ? layout.total + WORK_GAP_PX + maxScroll(nextWorkLayout, viewport.height) : curMax;
  const wholeRange: ScrollRange = { start: chainMin, end: chainMax };

  // 連続スクロール: 自由なスクロール位置。Infinity は今の作品の末尾
  const stripYc = layout ? Math.min(chainMax, Math.max(chainMin, Number.isFinite(stripY) ? stripY : curMax)) : 0;

  // なめらか送り。順番に読むときはページや作品の境目もまたいで止まらずに流す。ランダムのときはそのページの中だけ
  const smooth = settings.motion === "smooth";
  const flowAcross = smooth && !stripActive && chainOn;
  const pageRange = rangeOfSteps(steps);
  const smoothRange: ScrollRange = stripActive || flowAcross ? wholeRange : pageRange;
  const smoothPageY = smoothY === null ? pageY : Math.min(smoothRange.end, Math.max(smoothRange.start, smoothY));
  const y = stripActive ? stripYc : smooth ? smoothPageY : pageY;
  /** HUD と「最後に読んだページ」の保存に使う、今見ているページ */
  const displayPage = stripActive && layout ? pageAtScroll(layout, stripYc, viewport.height) : (cursor?.page ?? 0);
  const pagePath = work && cursor ? (work.pages[cursor.page] ?? null) : null;
  const ready = hasSizes && (stripActive || (pagePath !== null && loaded.has(pagePath)));

  // 帯を描く原点。作品が隣の作品に切り替わったら、そのぶん原点をずらして絵が動かないようにする
  // 作品は添字ではなくパスで見る(並び順を変えると添字が変わるため)
  const worldRef = useRef<{ work: string; base: number; curTotal: number; next: string | null; prev: string | null; prevTotal: number; adjacent: boolean } | null>(null);
  const wr = worldRef.current;
  let worldBase = 0;
  let adjacentSwitch = false;
  if (work && wr) {
    if (wr.work === work.path) {
      worldBase = wr.base;
      adjacentSwitch = wr.adjacent; // 同じ切り替えのまま描き直すときも滑らかに
    } else if (wr.next === work.path) {
      worldBase = wr.base + wr.curTotal + WORK_GAP_PX;
      adjacentSwitch = true;
    } else if (wr.prev === work.path) {
      worldBase = wr.base - wr.prevTotal - WORK_GAP_PX;
      adjacentSwitch = true;
    }
  }
  if (work && layout) {
    worldRef.current = {
      work: work.path,
      base: worldBase,
      curTotal: layout.total,
      next: nextW && nextWorkLayout ? nextW.path : null,
      prev: prevW && prevWorkLayout ? prevW.path : null,
      prevTotal: prevWorkLayout?.total ?? 0,
      adjacent: adjacentSwitch,
    };
  }
  /** 描く帯(前後の作品をつないだもの) */
  const chain = useMemo(() => {
    if (!work || !layout) return null;
    const parts: ChainPart[] = [];
    const paths: string[] = [];
    const keys: string[] = [];
    const titles: string[] = [];
    const add = (w: Work, l: StripLayout) => {
      parts.push({ layout: l, pageBase: paths.length });
      w.pages.forEach((path, i) => {
        paths.push(path);
        keys.push(`${w.path}::${i}`);
      });
      titles.push(w.author ? `${w.author} / ${w.name}` : w.name);
    };
    if (prevW && prevWorkLayout) add(prevW, prevWorkLayout);
    add(work, layout);
    if (nextW && nextWorkLayout) add(nextW, nextWorkLayout);
    const c = chainLayouts(parts, WORK_GAP_PX);
    const cur = prevW && prevWorkLayout ? 1 : 0;
    return {
      layout: c.layout,
      paths,
      keys,
      curStart: c.starts[cur]!,
      separators: c.starts.slice(1).map((st, k) => ({ y: st - WORK_GAP_PX, title: titles[k + 1]! })),
    };
  }, [work, layout, prevW, prevWorkLayout, nextW, nextWorkLayout]);

  // 隣のページ・隣の作品への移動だけ滑らかに動かす。ランダムや離れた作品への切り替えは瞬間移動
  const prevCursorRef = useRef<Cursor | null>(null);
  const prev = prevCursorRef.current;
  const animate = !!prev && !!cursor && ((prev.work === cursor.work && Math.abs(prev.page - cursor.page) <= 1) || adjacentSwitch);
  /** 流れて(またいで)ページや作品が変わったときのカーソル。そのときは位置を戻さない */
  const flowCursorRef = useRef<Cursor | null>(null);
  useEffect(() => {
    prevCursorRef.current = cursor;
    if (cursor && cursor === flowCursorRef.current) return;
    setSmoothY(null); // ページが変わったら、なめらか送りもそのページのステップの位置から
  }, [cursor]);

  // 流れて作品の境目をまたいだら、今の作品を付け替えて位置をその作品の座標に直す。
  // なめらか送りでページの境目をまたいだら、画面の中央にかかるページを今のページにする
  useEffect(() => {
    if (!layout || !cursor || !(stripActive || flowAcross)) return;
    const vh = viewport.height;
    const center = y + vh / 2;
    const shift = (c: Cursor, delta: number) => {
      flowCursorRef.current = c;
      setCursor(c);
      if (stripActive) setStripY((v) => (Number.isFinite(v) ? v : y) - delta);
      else setSmoothY((v) => (v ?? y) - delta);
    };
    if (nextWorkLayout && center >= layout.total + WORK_GAP_PX / 2) {
      const delta = layout.total + WORK_GAP_PX;
      shift({ work: nextIdx, page: pageAtScroll(nextWorkLayout, y - delta, vh), step: 0 }, delta);
      return;
    }
    if (prevWorkLayout && center < -WORK_GAP_PX / 2) {
      const delta = -(prevWorkLayout.total + WORK_GAP_PX);
      shift({ work: prevIdx, page: pageAtScroll(prevWorkLayout, y - delta, vh), step: 0 }, delta);
      return;
    }
    if (flowAcross && smoothY !== null) {
      const p = pageAtScroll(layout, y, vh);
      if (p === cursor.page) return;
      const c = { ...cursor, page: p, step: 0 };
      flowCursorRef.current = c;
      setCursor(c);
    }
  }, [layout, cursor, stripActive, flowAcross, y, smoothY, viewport.height, nextWorkLayout, prevWorkLayout, nextIdx, prevIdx]);

  const touchHud = useCallback(() => {
    setHudVisible(true);
    window.clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => {
      setHudVisible(false);
      setMessage(null); // 通知は HUD と一緒に消す
    }, HUD_VISIBLE_MS);
  }, []);

  const notify = useCallback(
    (text: string) => {
      setMessage(text);
      touchHud();
    },
    [touchHud],
  );

  const onLoaded = useCallback((path: string) => {
    setLoaded((s) => (s.has(path) ? s : new Set(s).add(path)));
  }, []);


  /** ライブラリを開く。開けたら true */
  const openLibrary = useCallback(
    async (root: string, s: Settings, quiet = false): Promise<boolean> => {
      try {
        const scanned = await backend.scanLibrary(root);
        const raw = buildLibrary(scanned);
        if (raw.works.length === 0) {
          if (!quiet) notify(`画像のあるフォルダが見つかりません: ${root}`);
          return false;
        }
        bags.current.clear();
        libraryBag.current = null;
        history.current = [];
        setRawLibrary({ root: raw.root, works: raw.works });
        setSetTexts(Object.fromEntries((scanned.sets ?? []).map((f) => [f.path, f.text])));
        if (raw.errors.length > 0) {
          const e = raw.errors[0]!;
          notify(`セットの定義が読めません(${raw.errors.length} 件): ${basename(e.path)} – ${e.message}`);
        }
        setSizes({});
        const sorted = sortWorks(raw.works, s.sortOrder);
        const known = findWorkIndex({ root, works: sorted }, s.lastWork);
        const wi = Math.max(0, known);
        const w = sorted[wi]!;
        const page = Math.min(folderState(s, w.path).lastPage, w.pages.length - 1);
        setCursor({ work: wi, page, step: 0 });
        setSettings((prev) => ({ ...prev, lastLibrary: root }));
        // 読みかけの作品がなく作品が複数あるなら、まず一覧から選んでもらう
        if (known < 0 && sorted.length > 1) setListOpen(true);
        touchHud();
        return true;
      } catch (e) {
        if (!quiet) notify(`開けませんでした: ${String(e)}`);
        return false;
      }
    },
    [notify, touchHud],
  );

  // 起動時: 設定を読み、引数のフォルダ → 前回のライブラリ → 既定の library/ の順に開く
  useEffect(() => {
    void (async () => {
      const info = await backend.appInfo().catch(() => null);
      setAppInfo(info);
      const s = parseSettings(await backend.loadSettings().catch(() => null));
      setSettings(s);
      setSettingsLoaded(true);
      const args = await backend.startupArgs().catch(() => [] as string[]);
      const candidates = [args.find((a) => !a.startsWith("-")), s.lastLibrary, info?.defaultLibrary].filter(
        (c): c is string => typeof c === "string" && c.length > 0,
      );
      for (const c of candidates) {
        if (await openLibrary(c, s, true)) return;
      }
    })();
  }, [openLibrary]);

  // 作品に入ったら全ページの縦横をヘッダから読む(画像本体を読む前に帯の長さが決まる)。つなぐ前後の作品も先に読む
  const sizesLoading = useRef(new Set<string>());
  useEffect(() => {
    for (const w of [work, nextW, prevW]) {
      if (!w || sizes[w.path] || sizesLoading.current.has(w.path)) continue;
      const path = w.path;
      const isCurrent = w === work;
      sizesLoading.current.add(path);
      backend
        .pageSizes(w.pages)
        .then(
          (list) => {
            const known = list.find((sz): sz is Size => sz !== null) ?? FALLBACK_PAGE_SIZE;
            setSizes((prev) => ({ ...prev, [path]: list.map((sz) => sz ?? known) }));
          },
          (e: unknown) => {
            if (isCurrent) notify(`ページの大きさが読めません: ${String(e)}`);
          },
        )
        .finally(() => sizesLoading.current.delete(path));
    }
  }, [work, nextW, prevW, sizes, notify]);

  // 連続スクロール: カーソル(ページ指定)が変わったらそのページの上端へ
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  useEffect(() => {
    if (!stripActive || !cursor) return;
    if (cursor === flowCursorRef.current) return; // 流れて作品が変わった。位置はそのまま
    const l = layoutRef.current;
    if (!l) return;
    setStripY(Number.isFinite(cursor.step) ? scrollForPage(l, cursor.page, viewport.height) : LAST);
    // viewport は含めない(リサイズでは下の rescale が位置を保つ)
  }, [stripActive, cursor, hasSizes]);

  // 連続スクロール: 拡大率や画面サイズが変わっても、読んでいた位置を保つ
  const prevLayout = useRef<{ path: string; layout: StripLayout; horizontal: boolean } | null>(null);
  useEffect(() => {
    const before = prevLayout.current;
    prevLayout.current = layout && work ? { path: work.path, layout, horizontal } : null;
    // 縦 ⇔ 横 を切り替えたときは、そのページの先頭から(切り替えた側で位置を決める)
    if (!before || !layout || !work || before.path !== work.path || before.horizontal !== horizontal) return;
    if (before.layout === layout || before.layout.tops.length !== layout.tops.length) return;
    setStripY((v) => rescaleScroll(before.layout, layout, clampScroll(v, before.layout, viewport.height), viewport.height));
  }, [layout]);

  const go = useCallback(
    (next: Cursor | null, record = true, quiet = false) => {
      if (!next) {
        setPlaying(false);
        notify("ここで終わりです");
        return;
      }
      const cur = cursorRef.current;
      if (record && cur && (cur.work !== next.work || cur.page !== next.page)) {
        history.current.push(cur);
        if (history.current.length > HISTORY_MAX) history.current.shift();
      }
      setCursor(next);
      if (!quiet) touchHud();
    },
    [notify, touchHud],
  );

  /** 「進む」。自動再生からも呼ぶので、quiet なら HUD を出さない */
  const advance = useCallback(
    (quiet: boolean) => {
      const n = navRef.current;
      const cur = cursorRef.current;
      if (!n || !cur) return;
      if (stripActive) {
        const l = layoutRef.current;
        if (!l) return;
        const next = smoothJump(stripYc, wholeRange, viewport.height, settings.overlap, 1);
        if (next === null) go(nextWork(n, cur), true, quiet);
        else {
          setStripY(next);
          if (!quiet) touchHud();
        }
        return;
      }
      if (smooth) {
        const ny = smoothJump(smoothPageY, smoothRange, viewport.height, settings.overlap, 1);
        if (ny === null) go(forward(n, { ...cur, step: stepCount - 1 }, stepCount), true, quiet);
        else {
          setSmoothY(ny);
          if (!quiet) touchHud();
        }
        return;
      }
      go(forward(n, { ...cur, step }, stepCount), true, quiet);
    },
    [stripActive, stripYc, wholeRange.start, wholeRange.end, viewport.height, settings.overlap, go, touchHud, step, stepCount, smooth, smoothPageY, smoothRange],
  );
  const advanceRef = useRef(advance);
  advanceRef.current = advance;

  // 自動再生。画像が表示できてから間隔を数える。一覧や操作一覧を開いているあいだは止める
  const overlayOpen = helpOpen || listOpen || pickerOpen || editorOpen;

  // キー割り当て(既定 + 設定での付け替え)
  const keyOverrides = settings.keys;
  const bindings = useMemo(() => resolveBindings(keyOverrides), [keyOverrides]);
  const keyMap = useMemo(() => codeMap(bindings), [bindings]);
  /** 案内の文に添える「(E で戻せます)」。キーを外していれば何も添えない */
  const keyHint = (action: Action, text: string) => {
    const k = keyNameOf(bindings, action);
    return k ? `(${k} ${text})` : "";
  };
  useEffect(() => {
    if (!playing || !ready || !cursor || overlayOpen) return;
    if (smooth) return; // なめらか送りは下のループが進める
    const t = window.setTimeout(() => advanceRef.current(true), settings.intervalMs);
    return () => window.clearTimeout(t);
  }, [playing, ready, cursor, step, stripYc, settings.intervalMs, overlayOpen, smooth]);

  // なめらか送り: 一定の速さで流し続ける。止まるのは再生を始めたときと手で飛んだときだけ。
  // 順番に読むときは前後の作品までつないだ範囲を流す。末尾まで流したら次へ
  const yRef = useRef(y);
  yRef.current = y;
  /** 流す先の端。画面に収まるページ(ランダムで出たとき)は流さずに秒数だけ見せる */
  const loopRef = useRef({ end: smoothRange.end, fits: false });
  loopRef.current = { end: smoothRange.end, fits: !stripActive && !flowAcross && fitsScreen(pageRange) };
  const jumpHoldUntil = useRef(0);
  /** 流し終えたときに次へ進む。ページ送りなら最後のステップにいる扱いで「進む」 */
  const finishSmooth = () => {
    const n = navRef.current;
    const cur = cursorRef.current;
    if (!n || !cur) return;
    if (stripActive) go(nextWork(n, cur), true, true);
    else go(forward(n, { ...cur, step: stepCount - 1 }, stepCount), true, true);
  };
  const finishSmoothRef = useRef(finishSmooth);
  finishSmoothRef.current = finishSmooth;
  // 流れてページや作品が変わってもループは作り直さない(作り直すと止まる)。ランダムでページが変わったときだけ作り直す
  const loopKey = cursor ? (flowAcross || stripActive ? "chain" : `${cursor.work}:${cursor.page}`) : "";
  const loopReady = hasSizes && (stripActive || flowAcross || ready);
  useEffect(() => {
    if (!playing || !smooth || !loopReady || !loopKey || overlayOpen) return;
    const vh = viewport.height;
    const setPos = (v: number) => (stripActive ? setStripY(v) : setSmoothY(v));
    let phase: "start" | "move" | "end" = "start";
    let until = performance.now() + (loopRef.current.fits ? settingsRef.current.intervalMs : SMOOTH_PAUSE_MS);
    let last = performance.now();
    let gliding = false;
    const glideOn = (on: boolean) => {
      if (gliding !== on) setGlide(on);
      gliding = on;
    };
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(now - last, SMOOTH_MAX_FRAME_MS);
      last = now;
      const cy = yRef.current;
      const { end, fits } = loopRef.current;
      if (now < jumpHoldUntil.current) {
        // 手で飛んだ直後。飛ぶアニメーションが終わったら、そこから流れ続ける
        glideOn(false);
        phase = "move";
      } else if (phase === "start") {
        if (now >= until) phase = "move";
      } else if (phase === "move") {
        if (cy >= end - 1) {
          glideOn(false);
          phase = "end";
          until = now + (fits ? 0 : SMOOTH_PAUSE_MS);
        } else {
          glideOn(true);
          // 速さは毎フレーム読み直す(変えてもループを作り直さず、止めずに反映する)
          const ny = Math.min(end, cy + (dt * vh) / settingsRef.current.smoothScreenMs);
          yRef.current = ny;
          setPos(ny);
        }
      } else if (cy < end - 1) {
        phase = "move"; // 末尾で待つあいだに手で戻った・次の作品がつながった
      } else if (now >= until) {
        finishSmoothRef.current();
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      setGlide(false);
    };
  }, [playing, smooth, loopReady, loopKey, overlayOpen, stripActive, viewport.height]);

  const toggleFullscreen = useCallback(async () => {
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
  }, []);

  const pickAndOpen = useCallback(async () => {
    const dir = await backend.pickFolder();
    if (dir) await openLibrary(dir, settingsRef.current);
  }, [openLibrary]);

  /** 並び順を変える。いま読んでいる作品の添字は並び替え後の位置に付け替える */
  const changeSort = useCallback(
    (order: SortOrder) => {
      const path = work?.path;
      setSettings((s) => ({ ...s, sortOrder: order }));
      if (rawLibrary && path) {
        const i = sortWorks(rawLibrary.works, order).findIndex((w) => w.path === path);
        if (i >= 0) setCursor((c) => (c ? { ...c, work: i } : c));
      }
      history.current = []; // 添字が変わるので履歴は捨てる
    },
    [rawLibrary, work],
  );

  /** 一覧から作品を選ぶ。読みかけならその位置から */
  const selectWork = useCallback(
    (index: number) => {
      const w = library?.works[index];
      const n = navRef.current;
      if (!w || !n) return;
      // 一覧から選んだら先頭から(飛ばしたページは抜かす)。続きから読むのは起動したときだけ
      go(firstPage(n, { work: index, page: 0, step: 0 }));
      setListOpen(false);
    },
    [library, go],
  );

  /** 今見ているページを、選んだセットの末尾に足す。書いたらライブラリを読み直す */
  const addToSet = useCallback(
    async (choice: SetChoice) => {
      setPickerOpen(false);
      const pagePathNow = work?.pages[displayPage];
      if (!rawLibrary || !pagePathNow) return;
      const folderPath = dirname(pagePathNow);
      const source = rawLibrary.works.find((w) => !w.setFile && w.path === folderPath);
      const fileNo = source ? source.pages.indexOf(pagePathNow) + 1 : 0;
      if (!source || fileNo <= 0) {
        notify("このページの元のフォルダが見つかりません");
        return;
      }
      if (rawLibrary.works.find((w) => w.setFile === choice.path)?.pages.includes(pagePathNow)) {
        notify(`このページは「${choice.title}」に入っています`);
        return;
      }
      const old = choice.isNew ? null : setTexts[choice.path];
      if (!choice.isNew && old === undefined) {
        notify("セットの定義が読めません。F5 で読み直してください");
        return;
      }
      try {
        const text = addPageToSetText(old ?? null, choice.title, folderRef(choice.path, folderPath), fileNo);
        await backend.writeSetFile(choice.path, text);
        await openLibrary(rawLibrary.root, settingsRef.current, true);
        notify(`「${choice.title}」の末尾に足しました(${basename(folderPath)} の ${fileNo} 枚目)`);
      } catch (e) {
        notify(`セットに足せませんでした: ${String(e)}`);
      }
    },
    [work, displayPage, rawLibrary, setTexts, openLibrary, notify],
  );

  /** 編集画面で保存。題名と並びを書き換えて読み直す */
  const saveSet = useCallback(
    async (setPath: string, title: string, pages: Record<string, unknown>[]) => {
      const old = setTexts[setPath];
      if (!rawLibrary || old === undefined) return;
      try {
        await backend.writeSetFile(setPath, rewriteSetText(old, title, pages));
        setEditorOpen(false);
        await openLibrary(rawLibrary.root, settingsRef.current, true);
        notify(`「${title}」を保存しました`);
      } catch (e) {
        notify(`保存できませんでした: ${String(e)}`);
      }
    },
    [rawLibrary, setTexts, openLibrary, notify],
  );

  /** セットを消す(定義ファイルだけ。元の画像は残る) */
  const deleteSet = useCallback(
    async (setPath: string, title: string) => {
      if (!rawLibrary) return;
      try {
        await backend.deleteSetFile(setPath);
        setEditorOpen(false);
        await openLibrary(rawLibrary.root, settingsRef.current, true);
        notify(`セット「${title}」を削除しました(元の画像はそのまま)`);
      } catch (e) {
        notify(`削除できませんでした: ${String(e)}`);
      }
    },
    [rawLibrary, openLibrary, notify],
  );

  /** 作品を飛ばす / 戻す。いま読んでいる作品を飛ばしたら次の作品へ */
  const toggleWorkHidden = useCallback(
    (index: number) => {
      const w = library?.works[index];
      if (!w || !nav) return;
      const hiding = !isHiddenWork(settingsRef.current, w.path);
      setSettings((s) => toggleHiddenWork(s, w.path));
      notify(hiding ? "この作品を飛ばします(一覧の「飛ばした作品も表示」で戻せます)" : "この作品をまた見せます");
      if (hiding && cursorRef.current?.work === index) {
        const cur = cursorRef.current;
        go(nextWork(nav, cur) ?? prevWork(nav, cur) ?? cur, true, true);
      }
    },
    [library, nav, notify, go],
  );

  const dispatch = useCallback(
    (action: Action) => {
      touchHud();
      switch (action) {
        case "toggle-fullscreen":
          void toggleFullscreen();
          return;
        case "open-library":
          void pickAndOpen();
          return;
        case "toggle-help":
          setHelpOpen((h) => !h);
          return;
        case "cycle-direction": {
          const next = nextDirection(settings.direction);
          // 縦 ⇔ 横 で帯が組み直しになるので、いま見ているページの先頭から
          if (cursor) setCursor({ work: cursor.work, page: displayPage, step: 0 });
          setSettings((s) => ({ ...s, direction: next }));
          notify(DIRECTION_LABELS[next]);
          return;
        }
        case "toggle-minimap": {
          const on = !settings.showMinimap;
          setSettings((s) => ({ ...s, showMinimap: on }));
          notify(on ? "全体図を表示します" : "全体図を隠します");
          return;
        }
        case "open-list":
          if (library) setListOpen((o) => !o);
          return;
        case "reload-library":
          if (rawLibrary) {
            void openLibrary(rawLibrary.root, settingsRef.current).then((ok) => ok && notify("ライブラリを読み直しました"));
          }
          return;
        case "cycle-sort": {
          const order = nextSortOrder(settings.sortOrder);
          changeSort(order);
          notify(`並び順: ${SORT_LABELS[order]}`);
          return;
        }
        case "zoom-in":
          setSettings((s) => ({ ...s, zoom: zoomIn(s.zoom) }));
          return;
        case "zoom-out":
          setSettings((s) => ({ ...s, zoom: zoomOut(s.zoom) }));
          return;
        case "zoom-reset":
          setSettings((s) => ({ ...s, zoom: 1 }));
          setPanX(0.5);
          return;
        case "faster":
          // なめらか送りの作品では流す速さ、段送りでは送る間隔を変える
          if (smooth) setSettings((s) => ({ ...s, smoothScreenMs: faster(s.smoothScreenMs) }));
          else setSettings((s) => ({ ...s, intervalMs: faster(s.intervalMs) }));
          touchHud();
          return;
        case "slower":
          if (smooth) setSettings((s) => ({ ...s, smoothScreenMs: slower(s.smoothScreenMs) }));
          else setSettings((s) => ({ ...s, intervalMs: slower(s.intervalMs) }));
          touchHud();
          return;
        case "pan-left":
          setPanX((p) => Math.max(0, p - PAN_STEP));
          return;
        case "pan-right":
          setPanX((p) => Math.min(1, p + PAN_STEP));
          return;
      }
      if (!nav || !cursor || !work) return;
      const eff: Cursor = { ...cursor, page: displayPage, step: stripActive ? 0 : step };
      const l = layoutRef.current;
      switch (action) {
        case "toggle-play":
          setPlaying((p) => !p);
          return;
        case "forward":
          if (smooth) {
            jumpHoldUntil.current = performance.now() + SMOOTH_JUMP_HOLD_MS;
            setGlide(false);
          }
          advance(false);
          return;
        case "backward": {
          if (smooth) {
            jumpHoldUntil.current = performance.now() + SMOOTH_JUMP_HOLD_MS;
            setGlide(false);
            if (!stripActive) {
              const ny = smoothJump(smoothPageY, smoothRange, viewport.height, settings.overlap, -1);
              if (ny !== null) {
                setSmoothY(ny);
                touchHud();
                return;
              }
              // ページの上端にいる。前のページ(の下端)へ
              const r = backward(nav, { ...eff, step: 0 });
              if (r) go(r, false);
              return;
            }
          }
          if (stripActive && l) {
            const v = smoothJump(stripYc, wholeRange, viewport.height, settings.overlap, -1);
            if (v !== null) setStripY(v);
            else {
              const r = prevWork(nav, eff);
              if (r) go({ ...r, step: LAST }, false);
            }
            return;
          }
          const r = backward(nav, eff);
          if (r) {
            go(r, false);
            return;
          }
          const back = history.current.pop();
          if (back) go(back, false);
          return;
        }
        case "next-page":
          if (stripActive && l && displayPage + 1 < work.pages.length) {
            setStripY(scrollForPage(l, displayPage + 1, viewport.height));
            return;
          }
          go(nextPage(nav, eff));
          return;
        case "prev-page":
          if (stripActive && l && displayPage > 0) {
            setStripY(scrollForPage(l, displayPage - 1, viewport.height));
            return;
          }
          go(prevPage(nav, eff));
          return;
        case "next-work":
          go(nextWork(nav, eff));
          return;
        case "prev-work":
          go(prevWork(nav, eff));
          return;
        case "first-page":
          // ランダムで気に入った作品を、ここから順に読み直すための操作。全体ランダムは解除する
          if (settings.libraryRandom) {
            setSettings((s) => ({ ...s, libraryRandom: false }));
            notify("全体ランダムを解除。この作品を先頭から順に読みます");
          }
          if (stripActive) setStripY(0);
          else go(firstPage(nav, eff));
          return;
        case "toggle-library-random": {
          const on = !settings.libraryRandom;
          setSettings((s) => ({ ...s, libraryRandom: on }));
          if (on) {
            go(nav.randomAnywhere(eff));
            notify("ライブラリ全体からランダムに見ます(Home で今の作品を先頭から)");
          } else {
            notify("全体ランダムを解除");
          }
          return;
        }
        case "toggle-favorite": {
          const was = isFavorite(settings, work.path, displayPage);
          setSettings((s) => toggleFavorite(s, work.path, displayPage));
          notify(was ? "お気に入りから外しました" : "♥ お気に入りに付けました");
          return;
        }
        case "toggle-hide-page": {
          const was = isHiddenPage(settings, work.path, displayPage);
          setSettings((s) => toggleHiddenPage(s, work.path, displayPage));
          if (was) {
            notify("このページをまた見せます");
          } else {
            notify(`このページを飛ばします${keyHint("toggle-hide-page", "で戻せます")}`);
            // 飛ばしたページには留まれないので、次へ。次がなければ前へ
            const next = nextPage({ ...nav, isHiddenPage: (w, p) => (w.path === work.path && p === displayPage) || nav.isHiddenPage(w, p) }, eff);
            go(next ?? prevPage(nav, eff) ?? eff, true, true);
          }
          return;
        }
        case "toggle-hide-work":
          toggleWorkHidden(cursor.work);
          return;
        case "add-to-set":
          setPickerOpen(true);
          return;
        case "edit-set":
          if (work.setFile && setTexts[work.setFile] !== undefined) setEditorOpen(true);
          else notify(`セットを開いているときに使えます${keyHint("add-to-set", "でページを集めてセットを作れます")}`);
          return;
        case "toggle-split": {
          // この作品だけの指定として覚える(全体の既定は設定ファイルの splitSpreads)
          if (horizontal) {
            notify("横に送るときは横長ページを分けずにそのまま並べます");
            return;
          }
          const on = !splitSpreadsFor(settings, work.path);
          setSettings((s) => ({ ...s, folders: { ...s.folders, [work.path]: { ...folderState(s, work.path), split: on } } }));
          notify(on ? "この作品の横長ページは右半分 → 左半分に分けて見ます" : "この作品の横長ページはそのまま見ます");
          return;
        }
        case "toggle-view": {
          const next = toggleViewMode(settings.viewMode);
          // 連続 → ページ送りに戻るときは、いま見ているページから続ける
          if (next === "page") setCursor({ work: cursor.work, page: displayPage, step: 0 });
          setSettings((s) => ({ ...s, viewMode: next }));
          notify(next === "strip" ? "連続スクロール" : "ページ送り");
          return;
        }
        case "toggle-motion": {
          if (smooth && !stripActive) {
            // 段送りに戻すときは、流していた位置を越えない最後のステップから
            setCursor({ ...cursor, step: stepAtOrBefore(steps, smoothPageY) });
          }
          setSettings((s) => ({ ...s, motion: toggleMotion(s.motion) }));
          notify(smooth ? "段送り(秒数ごとに画面 1 つぶん)" : "なめらかに流す");
          return;
        }
        case "toggle-mode": {
          const m = toggleMode(folderState(settings, work.path).mode);
          if (m === "random") setCursor({ work: cursor.work, page: displayPage, step: 0 });
          setSettings((s) => ({
            ...s,
            folders: { ...s.folders, [work.path]: { ...folderState(s, work.path), mode: m } },
          }));
          notify(m === "random" ? "この作品はランダムに進みます" : "この作品は順番に進みます");
          return;
        }
      }
    },
    [
      touchHud, toggleFullscreen, pickAndOpen, library, rawLibrary, openLibrary, setTexts, changeSort, toggleWorkHidden, nav, cursor, work, displayPage,
      stripActive, step, stripYc, viewport.height, settings, go, advance, notify, bindings,
    ],
  );

  // キーボード。一覧・操作一覧などを開いているあいだは、そちらがキーを受け持つ
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (listOpen || pickerOpen || editorOpen || helpOpen) return;
      const action = actionForKey(settings.direction === "left" ? mirrorArrows(e) : e, keyMap);
      if (!action) return;
      e.preventDefault();
      if (action === "toggle-help" && e.key === "Escape") return; // Esc は閉じるだけ。操作一覧は開かない
      dispatch(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch, keyMap, listOpen, pickerOpen, editorOpen, helpOpen, settings.direction]);

  // 画面サイズ
  useEffect(() => {
    const onResize = () => setScreen(viewportSize());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 読んでいる場所を設定に反映する
  useEffect(() => {
    if (!work) return;
    setSettings((s) => {
      const fs = folderState(s, work.path);
      if (s.lastWork === work.path && fs.lastPage === displayPage) return s;
      return { ...s, lastWork: work.path, folders: { ...s.folders, [work.path]: { ...fs, lastPage: displayPage } } };
    });
  }, [work, displayPage]);

  // 設定の保存(まとめて書く)
  useEffect(() => {
    if (!settingsLoaded) return;
    const t = window.setTimeout(() => void backend.saveSettings(settings).catch(() => {}), SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [settings, settingsLoaded]);

  // ウィンドウタイトル
  useEffect(() => {
    void getCurrentWindow()
      .setTitle(work ? `${work.author ? `${work.author} / ` : ""}${work.name} - pageboy` : "pageboy")
      .catch(() => {});
  }, [work]);

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (overlayOpen) return;
    const now = Date.now();
    if (now - lastWheel.current < WHEEL_THROTTLE_MS) return;
    lastWheel.current = now;
    dispatch(e.deltaY > 0 ? "forward" : "backward");
  };

  const position =
    stripActive && layout
      ? `${Math.round(Math.min(1, Math.max(0, stripYc / Math.max(1, maxScroll(layout, viewport.height)))) * 100)}%`
      : smooth
        ? fitsScreen(pageRange)
          ? "全体"
          : atEnd(smoothPageY, pageRange)
            ? "100%"
            : `${Math.round(Math.min(1, Math.max(0, (smoothPageY - pageRange.start) / (pageRange.end - pageRange.start))) * 100)}%`
        : `${step + 1} / ${stepCount}`;

  return (
    <div
      class={`root ${hudVisible ? "" : "idle"}`}
      onClick={() => library && !overlayOpen && dispatch("forward")}
      onContextMenu={(e) => {
        e.preventDefault();
        if (library && !overlayOpen) dispatch("backward");
      }}
      onWheel={onWheel}
      onMouseMove={touchHud}
    >
      {work && chain && (
        <StripViewer
          pages={chain.paths}
          pageKeys={chain.keys}
          layout={chain.layout}
          scrollY={chain.curStart + y}
          origin={worldBase - chain.curStart}
          separators={chain.separators}
          separatorHeight={WORK_GAP_PX}
          viewport={viewport}
          screen={screen}
          direction={settings.direction}
          panX={panX}
          cache={cache.current}
          animate={animate && !glide}
          onLoaded={onLoaded}
          minimap={settings.showMinimap}
          readImage={backend.readImage}
        />
      )}
      {!library && (
        <div class="empty">
          <h1>pageboy</h1>
          <p>漫画のフォルダ、または作品フォルダをまとめた親フォルダを開いてください。</p>
          {appInfo && (
            <p>
              <code>{appInfo.defaultLibrary}</code> に置いたフォルダは起動時に自動で開きます。
            </p>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              void pickAndOpen();
            }}
          >
            フォルダを開く{keyNameOf(bindings, "open-library") ? ` (${keyNameOf(bindings, "open-library")})` : ""}
          </button>
          {message && <p class="msg">{message}</p>}
        </div>
      )}
      {work && cursor && (
        <Hud
          visible={hudVisible}
          workName={work.name}
          author={work.author}
          page={displayPage}
          pageCount={work.pages.length}
          position={position}
          playing={playing}
          intervalMs={settings.intervalMs}
          smooth={smooth}
          smoothScreenMs={settings.smoothScreenMs}
          zoom={settings.zoom}
          mode={mode}
          libraryRandom={settings.libraryRandom}
          viewMode={stripActive ? "strip" : "page"}
          isSet={!!work.setFile}
          favorite={isFavorite(settings, work.path, displayPage)}
          favoriteCount={favoriteCount(settings, work.path)}
          sortLabel={SORT_LABELS[settings.sortOrder]}
          message={message}
          onHelp={() => setHelpOpen((h) => !h)}
          onList={() => setListOpen((o) => !o)}
          keyName={(a) => keyNameOf(bindings, a)}
        />
      )}
      {listOpen && library && (
        <LibraryList
          works={library.works}
          currentIndex={cursor?.work ?? -1}
          sortOrder={settings.sortOrder}
          favorites={settings.favorites}
          hiddenWorks={settings.hiddenWorks}
          onSelect={selectWork}
          onSortChange={changeSort}
          onToggleHidden={toggleWorkHidden}
          onClose={() => setListOpen(false)}
        />
      )}
      {pickerOpen && work && rawLibrary && (
        <SetPicker
          sets={rawLibrary.works
            .filter((w) => w.setFile)
            .map((w) => ({ path: w.path, title: w.name, pageCount: w.pages.length, dir: dirname(w.path) }))}
          newDir={dirname(dirname(work.pages[displayPage] ?? work.path))}
          pageLabel={`${basename(dirname(work.pages[displayPage] ?? ""))} / ${basename(work.pages[displayPage] ?? "")}`}
          onPick={(c) => void addToSet(c)}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {editorOpen && work?.setFile && rawLibrary && setTexts[work.setFile] !== undefined && (
        <SetEditor
          setPath={work.setFile}
          title={work.name}
          text={setTexts[work.setFile]!}
          works={rawLibrary.works}
          initialSource={work.pages[displayPage] ? dirname(work.pages[displayPage]!) : null}
          readImage={backend.readImage}
          onSave={(title, pages) => void saveSet(work.setFile!, title, pages)}
          onDelete={() => void deleteSet(work.setFile!, work.name)}
          onJump={(page) => {
            setEditorOpen(false);
            if (cursor) go({ work: cursor.work, page, step: 0 });
          }}
          onClose={() => setEditorOpen(false)}
        />
      )}
      {helpOpen && (
        <Help
          bindings={bindings}
          overrides={keyOverrides}
          onChangeKeys={(keys) => setSettings((s) => ({ ...s, keys }))}
          onClose={() => setHelpOpen(false)}
          settingsPath={appInfo?.settingsPath ?? null}
          libraryPath={appInfo?.defaultLibrary ?? null}
        />
      )}
    </div>
  );
}
