import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { Settings } from "../core/settings";
import type { RawLibrary, Size } from "../core/types";

export interface AppInfo {
  home: string;
  settingsPath: string;
  defaultLibrary: string;
}

/** Rust 側との境界。ここ以外から Tauri の API を呼ばない */
export const backend = {
  appInfo: () => invoke<AppInfo>("app_info"),
  async pickFolder(): Promise<string | null> {
    const r = await open({
      directory: true,
      multiple: false,
      title: "漫画のフォルダ(または作品フォルダをまとめた親フォルダ)を選ぶ",
    });
    return typeof r === "string" ? r : null;
  },
  scanLibrary: (root: string) => invoke<RawLibrary>("scan_library", { root }),
  readImage: (path: string) => invoke<ArrayBuffer>("read_image", { path }),
  pageSizes: (paths: string[]) => invoke<(Size | null)[]>("page_sizes", { paths }),
  loadSettings: () => invoke<unknown>("load_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  startupArgs: () => invoke<string[]>("startup_args"),
  /** セットの定義(*.set.json)を書く */
  writeSetFile: (path: string, text: string) => invoke<void>("write_set_file", { path, text }),
  /** セットの定義(*.set.json)を消す。元の画像は消さない */
  deleteSetFile: (path: string) => invoke<void>("delete_set_file", { path }),
  /** data/pageboy.log に 1 行追記する */
  log: (text: string) => invoke<void>("log_message", { text }),
};
