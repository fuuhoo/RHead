// Convert between the visual clause rows and the ES query DSL.
//
// The structured query page has two ways to write the same query: the clause
// rows and the raw DSL editor. This module translates in both directions so
// switching modes carries the query across instead of dropping it.
//
// The translation is deliberately strict: anything the clause rows cannot
// express (a nested bool, gt/lt on a range, per-clause options such as boost,
// query_string, ...) is reported back instead of being silently dropped. A
// conversion that would lose part of the query is refused by the caller, so
// switching modes never destroys work.

import { Clause, newClause } from "./queryBuilder";

/** A clause row as the UI holds it (the id is only for React keys). */
export interface ClauseRow {
  id?: number;
  must: Clause["must"];
  type: Clause["type"];
  field: string;
  value: string;
  gte: string;
  lte: string;
}

/** A clause in the shape the UI rows use. */
export interface ParsedClause {
  must: Clause["must"];
  type: Clause["type"];
  field: string;
  value: string;
  gte: string;
  lte: string;
}

export interface ParseResult {
  clauses: ParsedClause[];
  /**
   * Parts of the DSL the clause rows cannot express. A non-empty list means
   * the caller must refuse the conversion rather than silently losing them.
   */
  unsupported: string[];
}
const blankClause = (p: Partial<ParsedClause> = {}): ParsedClause => ({
  must: "must",
  type: "match_all",
  field: "",
  value: "",
  gte: "",
  lte: "",
  ...p,
});

// ---------------------------------------------------------------------------
// clauses -> DSL
// ---------------------------------------------------------------------------

/**
 * The UI rows -> the clauses the search runs.
 *
 * Incomplete rows are skipped (an empty value, a field that was never picked),
 * which is what makes an untouched builder search everything.
 */
export function rowsToClauses(rows: ClauseRow[]): Clause[] {
  const out: Clause[] = [];
  for (const c of rows) {
    if (c.type === "match_all") continue;
    if (!c.field) continue;
    if (c.type === "range") {
      const v: any = {};
      if (c.gte.trim()) v.gte = c.gte.trim();
      if (c.lte.trim()) v.lte = c.lte.trim();
      if (!Object.keys(v).length) continue;
      out.push(newClause({ field: c.field, type: "range", value: v, must: c.must }));
    } else if (c.type === "terms") {
      const arr = c.value.split(",").map((s) => s.trim()).filter(Boolean);
      if (!arr.length) continue;
      out.push(newClause({ field: c.field, type: "terms", value: arr, must: c.must }));
    } else if (c.type === "exists") {
      out.push(newClause({ field: c.field, type: "exists", value: "", must: c.must }));
    } else {
      if (!c.value.trim()) continue;
      out.push(newClause({ field: c.field, type: c.type, value: c.value.trim(), must: c.must }));
    }
  }
  return out;
}

/** The query types whose body is a { field: value } map. */
const FIELD_MAP_TYPES = new Set([
  "term",
  "terms",
  "match",
  "match_phrase",
  "wildcard",
  "prefix",
  "range",
]);

/** One clause -> the ES query object it stands for. */
function clauseObject(c: Clause): any | null {
  if (c.type === "match_all") return null;
  if (c.type === "exists") return { exists: { field: c.field } };
  if (!FIELD_MAP_TYPES.has(c.type)) return null;
  if (c.value === "" || c.value == null) return null;

  if (c.type === "range") {
    // an empty range would be rejected by ES
    if (typeof c.value !== "object" || !Object.keys(c.value).length) return null;
    return { range: { [c.field]: c.value } };
  }
  if (c.type === "wildcard") {
    // same wrapping the search itself applies, so the preview is what runs
    const v = String(c.value).includes("*") ? c.value : `*${c.value}*`;
    return { wildcard: { [c.field]: v } };
  }
  return { [c.type]: { [c.field]: c.value } };
}

/**
 * The clauses -> the query object, in a readable shape.
 *
 * Empty bool arrays are left out (ES treats them as no-ops, and the editor is
 * much easier to read without them). A query with no usable clause becomes
 * `match_all`, which is what the builder actually searches for.
 */
export function clausesToQuery(clauses: Clause[]): any {
  const groups: Record<Clause["must"], any[]> = {
    must: [],
    must_not: [],
    should: [],
    filter: [],
  };
  for (const c of clauses) {
    const obj = clauseObject(c);
    if (obj) groups[c.must]?.push(obj);
  }
  const bool: any = {};
  if (groups.must.length) bool.must = groups.must;
  if (groups.must_not.length) bool.must_not = groups.must_not;
  if (groups.should.length) bool.should = groups.should;
  if (groups.filter.length) bool.filter = groups.filter;
  if (!Object.keys(bool).length) return { match_all: {} };
  return { bool };
}

// ---------------------------------------------------------------------------
// DSL -> clauses
// ---------------------------------------------------------------------------

const BOOL_GROUPS = new Set(["must", "must_not", "should", "filter"]);
/** bool options the clause rows have no control for */
const BOOL_KNOWN_EXTRA = new Set(["minimum_should_match", "boost", "adjust_pure_negative"]);

const isObj = (v: any): v is Record<string, any> =>
  v != null && typeof v === "object" && !Array.isArray(v);

/** A value that fits a single text input. */
function scalarText(v: any): string | null {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "boolean") return String(v);
  return null;
}

/**
 * The value of a `field: value` query.
 *
 * ES accepts both `{"term": {"a": 1}}` and the longer `{"term": {"a": {"value": 1}}}`.
 * The latter may carry options (boost, case_insensitive, ...) that a clause
 * row cannot hold, so only the bare `value` form converts.
 */
function fieldValue(
  type: string,
  field: string,
  raw: any
): { value?: string; unsupported?: string } {
  if (!isObj(raw)) {
    const t = scalarText(raw);
    if (t === null) {
      return { unsupported: `${type} 的 ${field} 不是字符串/数字/布尔值` };
    }
    return { value: t };
  }
  const keys = Object.keys(raw);
  if (keys.length === 1 && keys[0] === "value") {
    const t = scalarText(raw.value);
    if (t === null) return { unsupported: `${type} 的 ${field}.value 不是标量` };
    return { value: t };
  }
  const extra = keys.filter((k) => k !== "value");
  return {
    unsupported: `${type} 的 ${field} 带了选项（${extra.join(", ") || "非 value 形式"}），条件行没法表示`,
  };
}

interface LeafResult {
  clause?: ParsedClause;
  /** omitted when the clause converted cleanly */
  unsupported?: string[];
}

/** One leaf query object -> a clause. */
function parseLeaf(node: any, must: Clause["must"]): LeafResult {
  if (!isObj(node)) return { unsupported: ["子句不是 JSON 对象"] };
  const keys = Object.keys(node);
  if (keys.length !== 1) {
    return {
      unsupported: [
        keys.length
          ? `一个子句里混了多个查询（${keys.join(", ")}）`
          : "有一个空子句 {}",
      ],
    };
  }

  const type = keys[0];
  const body = node[type];

  if (type === "match_all") {
    // buildDSL drops match_all clauses, so any option on it would be lost
    if (isObj(body) && Object.keys(body).length) {
      return { unsupported: [`match_all 带了 ${Object.keys(body).join(", ")}`] };
    }
    return { clause: blankClause({ must, type: "match_all" }) };
  }

  if (type === "exists") {
    if (!isObj(body) || typeof body.field !== "string" || !body.field) {
      return { unsupported: ["exists 缺 field"] };
    }
    const extra = Object.keys(body).filter((k) => k !== "field");
    if (extra.length) return { unsupported: [`exists 带了 ${extra.join(", ")}`] };
    return { clause: blankClause({ must, type: "exists", field: body.field }) };
  }

  if (type === "bool") {
    return { unsupported: ["嵌套的 bool（条件行是平铺的，套不了两层）"] };
  }

  if (!FIELD_MAP_TYPES.has(type)) {
    return { unsupported: [`${type} 查询（条件行只支持 term/terms/match/match_phrase/range/wildcard/prefix/exists）`] };
  }

  if (!isObj(body)) return { unsupported: [`${type} 的内容不是 {字段: 值} 的形式`] };
  const fields = Object.keys(body);
  if (fields.length !== 1) {
    return {
      unsupported: [`${type} 里写了 ${fields.length} 个字段（${fields.join(", ")}），一行条件只能一个`] };
  }
  const field = fields[0];
  const raw = body[field];

  if (type === "range") {
    if (!isObj(raw)) return { unsupported: [`range 的 ${field} 不是 {gte/lte} 的形式`] };
    const rk = Object.keys(raw);
    const bad = rk.filter((k) => k !== "gte" && k !== "lte");
    if (bad.length) {
      return {
        unsupported: [`range 的 ${field} 用了 ${bad.join(", ")}（条件行只有 gte 和 lte）`],
      };
    }
    const gte = raw.gte != null ? scalarText(raw.gte) : "";
    const lte = raw.lte != null ? scalarText(raw.lte) : "";
    if (gte === null || lte === null) {
      return { unsupported: [`range 的 ${field} 边界值不是标量`] };
    }
    return { clause: blankClause({ must, type: "range", field, gte, lte }) };
  }

  if (type === "terms") {
    if (Array.isArray(raw)) {
      const vals = raw.map(scalarText);
      if (vals.some((v) => v === null)) {
        return { unsupported: [`terms 的 ${field} 里有非标量的值`] };
      }
      return {
        clause: blankClause({ must, type: "terms", field, value: vals.join(", ") }),
      };
    }
    const one = fieldValue("terms", field, raw);
    if (one.unsupported) return { unsupported: [one.unsupported] };
    return { clause: blankClause({ must, type: "terms", field, value: one.value ?? "" }) };
  }

  const v = fieldValue(type, field, raw);
  if (v.unsupported) return { unsupported: [v.unsupported] };
  return {
    clause: blankClause({
      must,
      type: type as Clause["type"],
      field,
      value: v.value ?? "",
    }),
  };
}

/** A bool query -> the clauses of every group. */
function parseBool(bool: any): ParseResult {
  if (!isObj(bool)) return { clauses: [], unsupported: ["bool 不是 JSON 对象"] };

  const clauses: ParsedClause[] = [];
  const unsupported: string[] = [];

  for (const key of Object.keys(bool)) {
    const v = bool[key];
    if (BOOL_GROUPS.has(key)) {
      // ES accepts both an array of clauses and a single clause object
      const list = Array.isArray(v) ? v : [v];
      for (const item of list) {
        const r = parseLeaf(item, key as Clause["must"]);
        if (r.clause) clauses.push(r.clause);
        unsupported.push(...(r.unsupported ?? []));
      }
    } else if (BOOL_KNOWN_EXTRA.has(key)) {
      unsupported.push(`bool 上的 ${key}`);
    } else {
      unsupported.push(`bool.${key}`);
    }
  }

  if (!clauses.length && !unsupported.length) {
    // an empty bool matches everything - the same as a match_all row
    return { clauses: [blankClause({ type: "match_all" })], unsupported: [] };
  }
  return { clauses, unsupported };
}

/**
 * A query object -> the clause rows that produce it.
 *
 * Accepts what the DSL editor holds: a bare query (`{"term": {...}}`), a bool
 * query, or a full request body (its `query` is taken, the same way the
 * search itself does).
 *
 * When `unsupported` is not empty the caller must refuse the conversion -
 * `clauses` then only holds the part that did convert and must not be used.
 */
export function queryToClauses(query: any): ParseResult {
  if (!isObj(query)) {
    return { clauses: [], unsupported: ["查询不是 JSON 对象"] };
  }
  const keys = Object.keys(query);
  if (!keys.length) {
    return { clauses: [blankClause({ type: "match_all" })], unsupported: [] };
  }

  if (keys.includes("bool")) {
    if (keys.length > 1) {
      return {
        clauses: [],
        unsupported: [`bool 和 ${keys.filter((k) => k !== "bool").join(", ")} 混在同一个对象里`],
      };
    }
    return parseBool(query.bool);
  }

  const r = parseLeaf(query, "must");
  return { clauses: r.clause ? [r.clause] : [], unsupported: r.unsupported ?? [] };
}

/** A sort field. */
export interface SortField {
  field: string;
  order: "asc" | "desc";
}

/**
 * The top-level keys the clause rows can express.
 *
 * `query` becomes the condition rows, `sort` the sort rows, `size` the
 * "显示数量" dropdown. `track_total_hits` and `version` are always added by
 * the app, so they are harmless here.
 */
const ALLOWED_TOP_LEVEL = new Set(["query", "sort", "size", "from", "track_total_hits", "version"]);

export interface BodyParseResult {
  clauses: ParsedClause[];
  sorts: SortField[];
  size?: number;
  from?: number;
  /**
   * The top-level keys the clause rows cannot express (aggs, _source, ...).
   * They are kept as they are instead of being reported as a problem.
   */
  extras: Record<string, any>;
  /**
   * Parts of the query or the sort the clause rows cannot express. A
   * non-empty list means the rows cannot represent the DSL.
   */
  unsupported: string[];
}

/**
 * The parts of a request body that the clause rows cannot show.
 *
 * Switching to the visual form drops them - the caller has to warn about
 * them before the conversion.
 */
export function lossyParts(parsed: any): string[] {
  const r = parseBody(parsed);
  const out = [...r.unsupported];
  for (const k of Object.keys(r.extras)) out.push(`请求体里的 ${k}`);
  return out;
}

/**
 * Pull the query out of whatever the DSL editor holds.
 *
 * A full request body is reduced to its `query` - the same thing the search
 * does, so both modes agree on what the text means.
 */
export function extractQuery(parsed: any): any {
  if (isObj(parsed) && parsed.query != null) return parsed.query;
  return parsed;
}

/**
 * The sort of a request body -> the sort fields.
 *
 * ES accepts several shapes for a sort entry:
 *   "field"                      - ascending
 *   {"field": "asc"}             - the order as a string
 *   {"field": {"order": "asc"}}  - the order as an object
 *   {"_score": {"order": "desc"}}
 * All of them are understood; anything else (a missing order, extra options
 * like `missing` or `unmapped_type`) is reported instead of being dropped.
 */
export function parseSort(sort: any): { sorts: SortField[]; unsupported: string[] } {
  const unsupported: string[] = [];
  if (sort == null) return { sorts: [], unsupported };

  const list = Array.isArray(sort) ? sort : [sort];
  const sorts: SortField[] = [];
  for (const item of list) {
    if (typeof item === "string") {
      sorts.push({ field: item, order: "asc" });
      continue;
    }
    if (!isObj(item)) {
      unsupported.push(`排序项 ${JSON.stringify(item)} 认不出来`);
      continue;
    }
    const keys = Object.keys(item);
    if (keys.length !== 1) {
      unsupported.push(`一个排序项里混了多个字段（${keys.join(", ")}）`);
      continue;
    }
    const field = keys[0];
    const v = item[field];

    if (typeof v === "string") {
      const o = v.toLowerCase();
      if (o === "asc" || o === "desc") {
        sorts.push({ field, order: o });
      } else {
        unsupported.push(`排序字段 ${field} 的值 "${v}" 不是 asc/desc`);
      }
      continue;
    }
    if (isObj(v)) {
      const extra = Object.keys(v).filter((k) => k !== "order");
      if (extra.length) {
        unsupported.push(`排序字段 ${field} 带了 ${extra.join("、")}（条件行只有升序/降序）`);
        continue;
      }
      const order = typeof v.order === "string" ? v.order.toLowerCase() : "";
      if (order !== "asc" && order !== "desc") {
        unsupported.push(`排序字段 ${field} 的 order 不是 asc/desc`);
        continue;
      }
      sorts.push({ field, order });
      continue;
    }
    unsupported.push(`排序字段 ${field} 的值认不出来`);
  }
  return { sorts, unsupported };
}

/**
 * A request body -> everything the clause rows can hold.
 *
 * A body with a `query` key is treated as a request body; anything else is
 * treated as a bare query (the same rule the search itself uses).
 */
export function parseBody(parsed: any): BodyParseResult {
  if (!isObj(parsed)) {
    return { clauses: [], sorts: [], extras: {}, unsupported: ["请求体不是 JSON 对象"] };
  }

  const unsupported: string[] = [];
  const extras: Record<string, any> = {};
  const isBody = parsed.query != null;

  if (isBody) {
    // the keys the rows cannot express are kept as they are - they are not a
    // problem, they just stay in the DSL
    for (const [k, v] of Object.entries(parsed)) {
      if (ALLOWED_TOP_LEVEL.has(k)) continue;
      extras[k] = v;
    }
  }

  const q = queryToClauses(isBody ? parsed.query : parsed);
  unsupported.push(...q.unsupported);

  const s = parseSort(isBody ? parsed.sort : undefined);
  unsupported.push(...s.unsupported);

  const size =
    isBody && typeof parsed.size === "number" && parsed.size > 0 ? parsed.size : undefined;
  const from =
    isBody && typeof parsed.from === "number" && parsed.from >= 0 ? parsed.from : undefined;

  return { clauses: q.clauses, sorts: s.sorts, size, from, extras, unsupported };
}

/**
 * The clause rows and the sort rows -> the request body.
 *
 * This is the counterpart of `parseBody`: whatever the rows describe becomes
 * the body, and the parts the rows cannot express (`extras`) are put back in.
 */
export function buildBody(
  clauses: Clause[],
  sorts: SortField[],
  size: number,
  extras: Record<string, any>
): any {
  const out: any = { query: clausesToQuery(clauses) };
  if (sorts.length) out.sort = sorts.map((s) => ({ [s.field]: { order: s.order } }));
  if (size > 0) out.size = size;
  return { ...out, ...extras };
}

