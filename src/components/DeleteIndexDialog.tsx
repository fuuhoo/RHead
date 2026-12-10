import { useEffect, useState } from "react";
import { Connection, errorText, esDelete } from "../lib/es";
import Modal from "./Modal";

// Delete an index - behind three confirmations.
//
// Deleting an index throws away every document in it and cannot be undone,
// so the dialog makes the user work for it:
//
//   1. a warning that names the index and what it will do
//   2. the index name has to be typed out
//   3. a last check that asks for the name a second time
//
// Only after all three does the button become active.

interface Props {
  conn: Connection;
  /** the index to delete */
  name: string;
  /** how many documents it holds - shown in the warning */
  docs?: number | null;
  onClose: () => void;
  /** called after the index was deleted */
  onDeleted?: () => void;
}

type Step = "warn" | "type" | "confirm";

export default function DeleteIndexDialog({ conn, name, docs, onClose, onDeleted }: Props) {
  const [step, setStep] = useState<Step>("warn");
  const [typed, setTyped] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // reset when the dialog is opened for another index
  useEffect(() => {
    setStep("warn");
    setTyped("");
    setAgain("");
    setError("");
    setBusy(false);
  }, [name]);

  const matches = typed.trim() === name;

  async function doDelete() {
    if (!matches || again.trim() !== name) return;
    setBusy(true);
    setError("");
    try {
      const r = await esDelete(conn, encodeURIComponent(name));
      if (r.status < 300) {
        onDeleted?.();
        onClose();
      } else {
        setError(errorText(r));
        setBusy(false);
      }
    } catch (e: any) {
      setError(e?.message ?? String(e));
      setBusy(false);
    }
  }

  return (
    <Modal title="删除索引" onClose={busy ? () => {} : onClose} width={480}>
      {step !== "confirm" && (
        <div className="del-warn">
          <b>确定要删除索引「{name}」吗？</b>
          <p>
            这个索引里的文档会全部消失，<b>无法恢复</b>。
            {docs != null && ` 里面大概有 ${docs.toLocaleString()} 条文档。`}
            如果只是想暂时不用它，关掉索引（POST /{name}/_close）更安全 ——
            数据还在，随时能再打开。
          </p>
        </div>
      )}

      {step === "warn" && (
        <div className="modal-actions">
          <button className="btn btn-danger-solid" onClick={() => setStep("type")}>
            我知道风险，继续
          </button>
          <button className="btn" onClick={onClose}>
            取消
          </button>
        </div>
      )}

      {step === "type" && (
        <>
          <label className="del-field">
            <span>
              请输入索引名 <code>{name}</code> 以确认：
            </span>
            <input
              className="input"
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={name}
              spellCheck={false}
            />
          </label>
          <div className="modal-actions">
            <button
              className="btn btn-danger-solid"
              disabled={!matches}
              onClick={() => setStep("confirm")}
            >
              下一步
            </button>
            <button className="btn" onClick={() => setStep("warn")}>
              返回
            </button>
            <button className="btn btn-ghost" onClick={onClose}>
              取消
            </button>
          </div>
        </>
      )}

      {step === "confirm" && (
        <>
          <div className="del-final">
            <b>最后一步</b>
            <p>
              再输入一次索引名 <code>{name}</code>，这次输入完就会
              <b>立即删除</b>，没有别的办法恢复。
            </p>
          </div>
          <label className="del-field">
            <span>
              索引名 <code>{name}</code>
            </span>
            <input
              className="input"
              autoFocus
              value={again}
              onChange={(e) => setAgain(e.target.value)}
              placeholder={name}
              spellCheck={false}
              onKeyDown={(e) => {
                if (e.key === "Enter" && again.trim() === name) doDelete();
              }}
            />
          </label>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="modal-actions">
            <button
              className="btn btn-danger-solid"
              disabled={again.trim() !== name || busy}
              onClick={doDelete}
            >
              {busy ? <span className="spinner" /> : null}
              {busy ? "删除中…" : "永久删除"}
            </button>
            <button className="btn" onClick={() => setStep("type")}>
              返回
            </button>
            <button className="btn btn-ghost" onClick={onClose}>
              取消
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
