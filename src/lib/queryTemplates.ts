// Ready made query bodies for the composite query page.
//
// The composite query page is a raw ES client - it does not know what the
// user usually wants to ask. These templates cover the questions that come
// up over and over (group by a field, count the distinct values, bucket by
// time, ...) and put them into the editor with one click.
//
// The templates that work on a field use a placeholder until the user picks
// one - the editor autocompletes the field names, and the lint hints point
// out the ones that do not exist.

export interface QueryTemplate {
  id: string;
  /** the name shown in the list */
  name: string;
  /** one line explaining what it does */
  hint: string;
  /** the field the template works on, if any */
  field?: {
    label: string;
    /** the types the field should have - a date field for a date bucket */
    types?: string[];
  };
  /** build the body for the chosen field */
  build: (field: string) => any;
}

/** The templates, in the order they are shown. */
export const QUERY_TEMPLATES: QueryTemplate[] = [
  {
    id: "terms",
    name: "分组统计",
    hint: "按某个字段分组，看每一组有多少文档（terms 聚合）",
    field: { label: "分组字段" },
    build: (field) => ({
      size: 0,
      aggs: {
        分组: {
          terms: { field, size: 20 },
        },
      },
    }),
  },
  {
    id: "cardinality",
    name: "去重计数",
    hint: "统计某个字段有多少个不同的值（cardinality 聚合）",
    field: { label: "去重字段" },
    build: (field) => ({
      size: 0,
      aggs: {
        去重数: {
          cardinality: { field },
        },
      },
    }),
  },
  {
    id: "date_histogram",
    name: "按时间分桶",
    hint: "按时间间隔统计文档数（date_histogram 聚合）",
    field: { label: "时间字段", types: ["date"] },
    build: (field) => ({
      size: 0,
      aggs: {
        时间分桶: {
          date_histogram: { field, calendar_interval: "day", min_doc_count: 1 },
        },
      },
    }),
  },
  {
    id: "histogram",
    name: "数值分桶",
    hint: "按数值区间统计文档数（histogram 聚合）",
    field: { label: "数值字段", types: ["long", "integer", "short", "byte", "double", "float", "half_float", "scaled_float"] },
    build: (field) => ({
      size: 0,
      aggs: {
        数值分桶: {
          histogram: { field, interval: 10 },
        },
      },
    }),
  },
  {
    id: "percentiles",
    name: "百分位",
    hint: "算某个数值字段的 P50 / P95 / P99",
    field: { label: "数值字段", types: ["long", "integer", "short", "byte", "double", "float", "half_float", "scaled_float"] },
    build: (field) => ({
      size: 0,
      aggs: {
        百分位: {
          percentiles: { field, percents: [50, 95, 99] },
        },
      },
    }),
  },
  {
    id: "range",
    name: "范围查询",
    hint: "只返回某个字段落在区间里的文档",
    field: { label: "字段" },
    build: (field) => ({
      query: {
        range: {
          [field]: { gte: "", lte: "" },
        },
      },
    }),
  },
  {
    id: "terms_query",
    name: "多值匹配",
    hint: "字段的值在给定的几个值里（terms 查询）",
    field: { label: "字段" },
    build: (field) => ({
      query: {
        terms: {
          [field]: ["值一", "值二"],
        },
      },
    }),
  },
  {
    id: "prefix",
    name: "前缀匹配",
    hint: "字段的值以某段文字开头",
    field: { label: "字段" },
    build: (field) => ({
      query: {
        prefix: {
          [field]: "前缀",
        },
      },
    }),
  },
  {
    id: "exists",
    name: "存在该字段",
    hint: "只返回有这个字段的文档",
    field: { label: "字段" },
    build: (field) => ({
      query: {
        exists: { field },
      },
    }),
  },
  {
    id: "bool",
    name: "条件组合",
    hint: "多个条件组合在一起（bool 查询）",
    build: () => ({
      query: {
        bool: {
          must: [{ term: { "字段": "值" } }],
          filter: [{ range: { "字段": { gte: "" } } }],
        },
      },
    }),
  },
  {
    id: "sort",
    name: "排序取最新",
    hint: "按某个字段倒序，取前 N 条",
    field: { label: "排序字段" },
    build: (field) => ({
      size: 20,
      sort: [{ [field]: { order: "desc" } }],
    }),
  },
  {
    id: "source",
    name: "只返回部分字段",
    hint: "只取文档里的某几个字段（_source 过滤）",
    field: { label: "字段" },
    build: (field) => ({
      size: 20,
      _source: [field],
    }),
  },
  {
    id: "count",
    name: "只数个数",
    hint: "不取文档内容，只要命中的数量",
    build: () => ({
      size: 0,
      track_total_hits: true,
    }),
  },
];

/**
 * The fields that fit a template.
 *
 * A template that works on a date field only makes sense with a date field,
 * so the list is narrowed down when the types are known.
 */
export function templateFields(
  template: QueryTemplate,
  fields: { name: string; type: string }[]
): { name: string; type: string }[] {
  if (!template.field?.types?.length) return fields;
  const wanted = template.field.types;
  const matching = fields.filter((f) => wanted.includes(f.type));
  // if nothing matches the type, the user may still want it - show everything
  return matching.length ? matching : fields;
}
