/**
 * 一覧用の小さなサムネイル。原寸(4000px 級の PNG)を <img> でそのまま縮めると、
 * 1 枚ごとに大きな展開が描画スレッドで走って重い。ここでは createImageBitmap の縮小デコード
 * (描画とは別のスレッド)で幅 THUMB_WIDTH の JPEG を作り、アプリを閉じるまで使い回す。
 * 同時に作るのは MAX_ACTIVE 枚まで。始まる前に要らなくなった要求は飛ばす。
 */

/** カードを最大まで大きくしても粗く見えない幅 */
const THUMB_WIDTH = 400;
const MAX_ACTIVE = 3;
const JPEG_QUALITY = 0.85;

type ReadImage = (path: string) => Promise<ArrayBuffer>;

interface Job {
  path: string;
  read: ReadImage;
  /** まだ欲しがっている要求の数。0 になったら始めない */
  wanted: number;
  resolve: (url: string) => void;
  reject: (e: unknown) => void;
}

const done = new Map<string, string>();
const pending = new Map<string, { job: Job; promise: Promise<string> }>();
const queue: Job[] = [];
let active = 0;

async function make(job: Job): Promise<string> {
  const bytes = await job.read(job.path);
  const bitmap = await createImageBitmap(new Blob([bytes]), { resizeWidth: THUMB_WIDTH, resizeQuality: "medium" });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY });
    return URL.createObjectURL(blob);
  } finally {
    bitmap.close();
  }
}

function pump(): void {
  while (active < MAX_ACTIVE && queue.length > 0) {
    const job = queue.shift()!;
    if (job.wanted <= 0) {
      pending.delete(job.path);
      job.reject(new Error("cancelled"));
      continue;
    }
    active++;
    make(job)
      .then(
        (url) => {
          done.set(job.path, url);
          job.resolve(url);
        },
        (e: unknown) => job.reject(e),
      )
      .finally(() => {
        pending.delete(job.path);
        active--;
        pump();
      });
  }
}

/** できていればすぐ返す(同期)。なければ null */
export function cachedThumbnail(path: string): string | null {
  return done.get(path) ?? null;
}

/**
 * サムネイルを要求する。返す cancel を呼ぶと、まだ始まっていなければ作らない。
 * 同じ画像への要求はまとめる
 */
export function requestThumbnail(path: string, read: ReadImage): { promise: Promise<string>; cancel: () => void } {
  const hit = done.get(path);
  if (hit) return { promise: Promise.resolve(hit), cancel: () => {} };
  let entry = pending.get(path);
  if (!entry) {
    let resolve!: (url: string) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<string>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    promise.catch(() => {}); // 取り消しは呼び出し側で無視する
    const job: Job = { path, read, wanted: 0, resolve, reject };
    entry = { job, promise };
    pending.set(path, entry);
    queue.push(job);
  }
  const job = entry.job;
  job.wanted++;
  pump();
  let cancelled = false;
  return {
    promise: entry.promise,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      job.wanted--;
    },
  };
}
