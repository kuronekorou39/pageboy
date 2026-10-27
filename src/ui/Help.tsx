import { useEffect, useMemo, useState } from "preact/hooks";
import {
  KEY_BINDINGS,
  KEY_GROUPS,
  actionForKey,
  assignKey,
  codeMap,
  keyLabel,
  normalizeKey,
  removeKey,
  resetAction,
  type Action,
  type KeyBinding,
  type KeyOverrides,
} from "../core/keymap";

const MOUSE_HELP: [string, string][] = [
  ["ホイール", "進む / 戻る"],
  ["左クリック", "進む"],
  ["右クリック", "戻る"],
];

/** キーを押したときに行を光らせておく時間 */
const HIGHLIGHT_MS = 1500;

interface Props {
  bindings: KeyBinding[];
  overrides: KeyOverrides;
  onChangeKeys: (overrides: KeyOverrides) => void;
  onClose: () => void;
  settingsPath: string | null;
  libraryPath: string | null;
}

const DEFAULT_CODES = new Map(KEY_BINDINGS.map((b) => [b.action, b.codes.join("\u0000")]));

/**
 * 操作一覧。区分ごとに段組みで並べ、押したキーの行を光らせる(操作は実行しない)。
 * 行の ＋ でキーを足し、キーの × で外し、↺ で既定に戻す。
 */
export function Help({ bindings, overrides, onChangeKeys, onClose, settingsPath, libraryPath }: Props) {
  const [highlight, setHighlight] = useState<{ action: Action; n: number } | null>(null);
  const [capturing, setCapturing] = useState<Action | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const map = useMemo(() => codeMap(bindings), [bindings]);
  const labelOf = (a: Action) => bindings.find((b) => b.action === a)?.label ?? a;
  const changed = Object.keys(overrides).length > 0;

  useEffect(() => {
    if (!highlight) return;
    const t = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(t);
  }, [highlight]);

  useEffect(() => {
    // 本体の操作より先に受け取り、ここで止める(操作一覧を開いているあいだは操作を実行しない)
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (capturing) {
        if (e.key === "Escape") {
          setCapturing(null);
          setMessage(null);
          return;
        }
        const code = normalizeKey(e);
        if (code === null) return; // 修飾キーだけ・組み合わせは待つ
        const r = assignKey(overrides, capturing, code);
        onChangeKeys(r.overrides);
        setCapturing(null);
        setHighlight({ action: capturing, n: Date.now() });
        setMessage(
          r.takenFrom
            ? `${keyLabel(code)} を「${labelOf(capturing)}」に付けました(「${labelOf(r.takenFrom)}」からは外しました)`
            : `${keyLabel(code)} を「${labelOf(capturing)}」に付けました`,
        );
        return;
      }
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const action = actionForKey(e, map);
      if (action === "toggle-help") {
        onClose();
        return;
      }
      const code = normalizeKey(e);
      if (!action) {
        if (code !== null) setMessage(`${keyLabel(code)} には何も割り当てていません`);
        return;
      }
      setMessage(null);
      setHighlight({ action, n: Date.now() });
      document.querySelector(`[data-action="${action}"]`)?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [capturing, overrides, map, onChangeKeys, onClose]);

  const startCapture = (a: Action) => {
    setCapturing(a);
    setMessage(`「${labelOf(a)}」に付けるキーを押してください(Esc でやめる)`);
  };

  return (
    <div
      class="help"
      onClick={(e) => {
        e.stopPropagation(); // 親の「クリックで進む」を発火させない
        onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onWheel={(e) => e.stopPropagation()}
    >
      <div class="help-panel" onClick={(e) => e.stopPropagation()}>
        <div class="help-head">
          <h2>pageboy の操作</h2>
          <div class="help-head-tools">
            {changed && (
              <button
                class={`help-reset ${confirmReset ? "confirm" : ""}`}
                onClick={() => {
                  if (!confirmReset) {
                    setConfirmReset(true);
                    return;
                  }
                  onChangeKeys({});
                  setConfirmReset(false);
                  setMessage("すべてのキーを既定に戻しました");
                }}
                onMouseLeave={() => setConfirmReset(false)}
              >
                {confirmReset ? "もう一度押すと戻します" : "すべて既定に戻す"}
              </button>
            )}
            <button class="close" onClick={onClose} title="閉じる (Esc)">
              ×
            </button>
          </div>
        </div>
        <p class="lead">
          キーを押すと、その行が光ります(ここでは操作を実行しません)。行にマウスを重ねて <b>＋</b> でキーを足し、キーの <b>×</b> で外せます。
        </p>
        <p class={`help-msg ${message ? "" : "empty"}`}>{message ?? " "}</p>
        <div class="help-groups">
          {KEY_GROUPS.map((g) => (
            <section class="help-group" key={g.id}>
              <h3>{g.title}</h3>
              <div class="help-rows">
                {bindings
                  .filter((b) => b.group === g.id)
                  .map((b) => {
                    const isChanged = DEFAULT_CODES.get(b.action) !== b.codes.join("\u0000");
                    const isCapturing = capturing === b.action;
                    return (
                      <div
                        key={b.action}
                        data-action={b.action}
                        class={`help-row ${highlight?.action === b.action ? "hl" : ""} ${isCapturing ? "capturing" : ""} ${isChanged ? "changed" : ""}`}
                      >
                        <div class="keys">
                          {b.codes.map((c) => (
                            <kbd key={c}>
                              {keyLabel(c)}
                              <button
                                class="kx"
                                title={`${keyLabel(c)} を外す`}
                                onClick={() => {
                                  onChangeKeys(removeKey(overrides, b.action, c));
                                  setMessage(`${keyLabel(c)} を「${b.label}」から外しました`);
                                }}
                              >
                                ×
                              </button>
                            </kbd>
                          ))}
                          {b.codes.length === 0 && !isCapturing && <span class="nokey">キーなし</span>}
                          {isCapturing && <span class="capture">キーを押す…</span>}
                        </div>
                        <div class="label">
                          {b.label}
                          {b.hint && <small>{b.hint}</small>}
                        </div>
                        <div class="row-tools">
                          <button title="キーを足す" onClick={() => (isCapturing ? setCapturing(null) : startCapture(b.action))}>
                            {isCapturing ? "やめる" : "＋"}
                          </button>
                          {isChanged && (
                            <button
                              title="既定のキーに戻す"
                              onClick={() => {
                                onChangeKeys(resetAction(overrides, b.action));
                                setMessage(`「${b.label}」を既定のキーに戻しました`);
                              }}
                            >
                              ↺
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                {g.id === "other" &&
                  MOUSE_HELP.map(([k, label]) => (
                    <div key={k} class="help-row fixed">
                      <div class="keys">
                        <kbd>{k}</kbd>
                      </div>
                      <div class="label">{label}</div>
                      <div class="row-tools" />
                    </div>
                  ))}
              </div>
            </section>
          ))}
        </div>
        <p class="note">
          修飾キー(Ctrl・Shift など)との組み合わせは使いません。作品一覧やセットの編集画面の中のキーは固定です。速度・拡大率・表示モード・キーの付け替えは次回も引き継ぎます。
        </p>
        {(settingsPath || libraryPath) && (
          <p class="note paths">
            {libraryPath && (
              <>
                既定のライブラリ: <code>{libraryPath}</code>
                <br />
              </>
            )}
            {settingsPath && (
              <>
                設定ファイル: <code>{settingsPath}</code>
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
