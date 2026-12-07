import { useEffect, useMemo, useRef, useState } from "react";
import { QUERY_TEMPLATES, templateFields } from "../lib/queryTemplates";

// The "常用查询" popover of the composite query page.
//
// It lists the ready made query bodies. The ones that work on a field get a
// field picker - the list is narrowed down to the fields that fit (a date
// bucket only makes sense with a date field).
//
// Picking a template writes the body into the editor. It replaces what is
// there, so the button says so and the page asks before throwing work away.

interface Props {
  /** the mapping fields of the target index */
  fields: { name: string; type: string }[];
  /** the current body - used to warn before it is replaced */
  current: string;
  /** called with the new body */
  onInsert: (body: any) => void;
  onClose: () => void;
}

export default function QueryTemplates({ fields, current, onInsert, onClose }: Props) {
  const [tplId, setTplId] = useState(QUERY_TEMPLATES[0].id);
  const [field, setField] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  const tpl = useMemo(
    () => QUERY_TEMPLATES.find((t) => t.id === tplId) ?? QUERY_TEMPLATES[0],
    [tplId]
  );

  const candidates = useMemo(() => templateFields(tpl, fields), [tpl, fields]);

  // pick a field that fits when the template changes
  useEffect(() => {
    if (!tpl.field) {
      setField("");
      return;
    }
    if (field && candidates.some((c) => c.name === field)) return;
    setField(candidates[0]?.name ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpl, candidates]);

  // close on outside click / Esc
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const canInsert = !tpl.field || !!field;

  const insert = () => {
    if (!canInsert) return;
    onInsert(tpl.build(field));
    onClose();
  };

  return (
    <div className="tpl-pop" ref={ref}>
      <div className="tpl-head">
        <span className="tpl-title">常用查询</span>
        <span className="tpl-sub">选一个模板，插入到请求体</span>
      </div>

      <div className="tpl-list">
        {QUERY_TEMPLATES.map((t) => (
          <button
            key={t.id}
            className={`tpl-item ${t.id === tplId ? "on" : ""}`}
            onClick={() => setTplId(t.id)}
            title={t.hint}
          >
            <span className="tpl-item-name">{t.name}</span>
            <span className="tpl-item-hint">{t.hint}</span>
          </button>
        ))}
      </div>

      {tpl.field && (
        <label className="tpl-field">
          <span className="tpl-field-label">{tpl.field.label}</span>
          <select
            className="input input-sm"
            value={field}
            onChange={(e) => setField(e.target.value)}
          >
            {!candidates.length && <option value="">（mapping 里没有字段）</option>}
            {candidates.map((f) => (
              <option key={f.name} value={f.name}>
                {f.name} · {f.type}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="tpl-preview" title="插入后请求体长这样">
        <pre>{JSON.stringify(tpl.build(field || (tpl.field ? "字段" : "")), null, 2)}</pre>
      </div>

      <div className="tpl-actions">
        {current.trim() && <span className="tpl-warn">会替换现在的请求体</span>}
        <button className="btn btn-xs" onClick={onClose}>
          取消
        </button>
        <button className="btn btn-xs btn-primary" onClick={insert} disabled={!canInsert}>
          插入
        </button>
      </div>
    </div>
  );
}
