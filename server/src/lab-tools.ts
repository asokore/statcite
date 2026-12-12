// Lab tool definitions, served on /lab/mcp and /all/mcp only. The /mcp tool
// list (tools.ts TOOLS) is not touched by anything in this file.

import type { Ctx } from "./core/types.ts";
import { ToolError } from "./core/types.ts";
import type { ToolDef } from "./tools.ts";
import { MAX_STR_LEN } from "./tools.ts";
import { asOfCapableIndicators } from "./core/series.ts";
import { revisionRecords, forecastTrackRecord, methodRules, METHOD_RULE_IDS, LAB_SOURCES, HORIZONS, OUTTURN_MODES } from "./core/lab.ts";
import { publishedParameterRanges, PARAMETER_FAMILIES, PARAMETER_SCOPES } from "./core/parameter-ranges.ts";

type Json = Record<string, unknown>;

function str(args: Json, key: string, required = true): string {
  const v = args[key];
  if (v == null || v === "") {
    if (required) throw new ToolError(`Missing required parameter '${key}'.`);
    return "";
  }
  if (typeof v !== "string") throw new ToolError(`Parameter '${key}' must be a string.`);
  if (v.length > MAX_STR_LEN) throw new ToolError(`Parameter '${key}' is too long (max ${MAX_STR_LEN} characters).`);
  return v;
}

// A lab citation carries what differs from value to value. The licence is in
// the result's sources block, under the record's source, so the schema
// requires it there: once per source, and on every block.
const LAB_CITATION_SCHEMA = {
  type: "object",
  properties: {
    dataset: { type: "string" },
    series_id: { type: "string" },
    source_url: { type: "string" },
    retrieved_at: { type: "string" },
    citation_text: { type: "string" },
  },
  required: ["dataset", "series_id", "source_url", "retrieved_at", "citation_text"],
  additionalProperties: true,
};

const LAB_SOURCE_SCHEMA = {
  type: "object",
  properties: {
    publisher: { type: "string" },
    delivered_by: { type: "string" },
    license: { type: "string", minLength: 1 },
    terms_url: { type: "string" },
    attribution_format: { type: "string" },
    attribution_fill: { type: "string" },
    api_url_rule: { type: "string" },
  },
  required: ["publisher", "license", "terms_url", "attribution_format"],
  additionalProperties: true,
};

export const LAB_TOOLS: ToolDef[] = [
  {
    name: "revision_records",
    title: "WEO edition records for one figure (lab)",
    description:
      `For one indicator, country and year, list the value in every IMF World Economic Outlook edition StatCite can reach, from 2008-04 to the current edition. Each value carries its own citation naming the edition, the series id and the retrieval date. Where the IMF's dated vintage states them, a record also carries BASE_YEAR and LATEST_ACTUAL_ANNUAL_DATA, and the year is classified as actual or projection against them. An edition StatCite cannot reach is listed as missing with the reason, never filled. Each record's source names its block in sources, which gives the licence, terms and attribution format once for every value from that source. The records carry no score. Indicators: ${asOfCapableIndicators().join(", ")}. The lab tools cover the single economies in StatCite's country table. Regional and income aggregates are not covered by the lab tools. Definitions: method_rules.`,
    inputSchema: {
      type: "object",
      properties: {
        indicator: { type: "string", enum: asOfCapableIndicators(), description: "Registry key with dated WEO editions." },
        country: { type: "string", description: "ISO3/ISO2 code or English name of a single economy." },
        year: { type: "string", description: "The year the value refers to, e.g. '2023'." },
      },
      required: ["indicator", "country", "year"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        indicator: { type: "string" },
        country: { type: "object", additionalProperties: true },
        year: { type: "string" },
        sources: { type: "object", additionalProperties: LAB_SOURCE_SCHEMA },
        records: {
          type: "array",
          items: {
            type: "object",
            properties: {
              edition: { type: "string" },
              status: { type: "string", enum: ["value", "missing"] },
              value: { type: ["number", "null"] },
              source: { type: "string", enum: Object.keys(LAB_SOURCES) },
              citation: LAB_CITATION_SCHEMA,
              missing_reason: { type: "string" },
            },
            required: ["edition", "status", "value", "source"],
            additionalProperties: true,
          },
        },
        notes: { type: "array", items: { type: "string" } },
      },
      required: ["indicator", "country", "year", "sources", "records", "notes"],
      additionalProperties: true,
    },
    handler: async (ctx, args) => revisionRecords(ctx, str(args, "indicator"), str(args, "country"), str(args, "year")),
  },
  {
    name: "forecast_track_record",
    title: "IMF WEO forecast errors for one figure (lab)",
    description:
      `For one indicator and country, compare the IMF World Economic Outlook forecasts of each target year with an outturn. Four horizons per year: the April and October editions of the year before (next-year forecasts) and of the target year (current-year forecasts). outturn 'first_autumn' (default) takes the value in the October edition of the following year. 'latest' takes the newest edition StatCite reads from that one onward with a value, and is missing as upstream_unavailable or not_retrievable if a newer edition could not be read. Each error is forecast minus outturn, in the indicator's units (percentage points for these indicators), so a positive error means the forecast was too high. Per horizon the summary gives n, mean error, mean absolute error, root mean squared error and the count of years over-predicted, with excluded years and their reasons, a count of included outturns an IMF vintage marks as estimate or projection, and a note when n is under 5. Every value names its edition, cited once in editions, and its source, whose licence is in sources. Missing editions are listed with the reason, never filled. No ranking, no significance tests. Indicators: ${asOfCapableIndicators().join(", ")}. The lab tools cover the single economies in StatCite's country table. Regional and income aggregates are not covered by the lab tools. Definitions: method_rules rule outturn.`,
    inputSchema: {
      type: "object",
      properties: {
        indicator: { type: "string", enum: asOfCapableIndicators(), description: "Registry key with dated WEO editions." },
        country: { type: "string", description: "ISO3/ISO2 code or English name of a single economy." },
        from_year: { type: "string", description: "Optional: first target year, e.g. '2012'. Defaults to the first year with an outturn and a forecast." },
        to_year: { type: "string", description: "Optional: last target year, e.g. '2024'. Defaults to the last year with an outturn and a forecast." },
        outturn: { type: "string", enum: [...OUTTURN_MODES], description: "Optional: 'first_autumn' (default) or 'latest'." },
      },
      required: ["indicator", "country"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        indicator: { type: "string" },
        country: { type: "object", additionalProperties: true },
        outturn: { type: "string", enum: [...OUTTURN_MODES] },
        error_unit: { type: "string" },
        sources: { type: "object", additionalProperties: LAB_SOURCE_SCHEMA },
        editions: { type: "object", additionalProperties: LAB_CITATION_SCHEMA },
        years: {
          type: "array",
          items: {
            type: "object",
            properties: {
              year: { type: "string" },
              outturn: { type: "object", additionalProperties: true },
              forecasts: { type: "object", additionalProperties: true },
            },
            required: ["year", "outturn", "forecasts"],
            additionalProperties: true,
          },
        },
        summary: {
          type: "array",
          items: {
            type: "object",
            properties: {
              horizon: { type: "string", enum: HORIZONS.map((h) => h.id) },
              n: { type: "integer" },
              mean_error: { type: ["number", "null"] },
              mean_absolute_error: { type: ["number", "null"] },
              root_mean_squared_error: { type: ["number", "null"] },
              over_predicted: { type: "integer" },
              outturn_estimate_or_projection: { type: "integer" },
              excluded: { type: "array", items: { type: "object", additionalProperties: true } },
            },
            required: ["horizon", "n", "mean_error", "mean_absolute_error", "root_mean_squared_error", "over_predicted", "outturn_estimate_or_projection", "excluded"],
            additionalProperties: true,
          },
        },
        notes: { type: "array", items: { type: "string" } },
      },
      required: ["indicator", "country", "outturn", "error_unit", "sources", "editions", "years", "summary", "notes"],
      additionalProperties: true,
    },
    handler: async (ctx, args) =>
      forecastTrackRecord(ctx, str(args, "indicator"), str(args, "country"), str(args, "from_year", false), str(args, "to_year", false), str(args, "outturn", false)),
  },
  {
    name: "method_rules",
    title: "Definitions behind the edition records (lab)",
    description:
      "Static, cited text on what a WEO edition is, what first release means in these records, the actual or projection boundary, how a base-year change is flagged, how missing editions are shown, and the horizons, outturns and error sign of the forecast track record. Each rule says whether it restates an IMF source or is a StatCite convention. Pass 'rule' for one rule, or nothing for all.",
    inputSchema: {
      type: "object",
      properties: {
        rule: { type: "string", enum: METHOD_RULE_IDS, description: "Optional: one rule id." },
      },
      additionalProperties: false,
    },
    handler: async (_ctx, args) => methodRules(str(args, "rule", false) || undefined),
  },
  {
    name: "published_parameter_ranges",
    title: "Published IMF parameter estimates and ranges (lab)",
    description:
      "Static, cited estimates and ranges that IMF publications print for fiscal multipliers, tax buoyancy, exchange rate pass-through and the interest-growth differential, read from seven IMF publications, including ECCU, Caribbean and Suriname studies. Each entry gives the figure as printed in value_text (with about or around, fractions and minus signs kept), numeric low, high or point where the text is unambiguous, the horizon, the scope, the sample and method, the conditions and caveats the source states, and a citation with the page or section. Point estimates stay point estimates. The tool chooses no value for you, and entries from different studies are not comparable without reading their conditions. It takes no country and makes no upstream request. Filter by family, scope or id, or pass nothing for all entries.",
    inputSchema: {
      type: "object",
      properties: {
        family: { type: "string", enum: [...PARAMETER_FAMILIES], description: "Optional: one parameter family." },
        scope: { type: "string", enum: [...PARAMETER_SCOPES], description: "Optional: entries whose scope includes this group. The ECCU and Suriname entries also carry caribbean, and the regional pass-through entries also carry emerging." },
        id: { type: "string", description: "Optional: one entry id, as listed in an unfiltered result." },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        count: { type: "integer" },
        filters: { type: "object", additionalProperties: true },
        entries: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              family: { type: "string", enum: [...PARAMETER_FAMILIES] },
              parameter: { type: "string" },
              unit: { type: "string" },
              value_text: { type: "string" },
              low: { type: ["number", "null"] },
              high: { type: ["number", "null"] },
              point: { type: ["number", "null"] },
              approximate: { type: "boolean" },
              significant: { type: ["boolean", "null"] },
              horizon: { type: ["string", "null"] },
              horizon_basis: { type: "string", enum: ["stated", "believed", "not_recorded"] },
              scope: { type: "array", items: { type: "string", enum: [...PARAMETER_SCOPES] } },
              conditions: { type: "array", items: { type: "string" } },
              caveats: { type: "array", items: { type: "string" } },
              source: {
                type: "object",
                properties: {
                  publisher: { type: "string" },
                  title: { type: "string" },
                  year: { type: "integer" },
                  url: { type: "string" },
                  read_on: { type: "string" },
                  basis: { type: "string", enum: ["imf_published"] },
                },
                required: ["publisher", "title", "year", "url", "read_on", "basis"],
                additionalProperties: true,
              },
            },
            required: ["id", "family", "parameter", "unit", "value_text", "low", "high", "point", "approximate", "significant", "horizon", "horizon_basis", "scope", "conditions", "caveats", "source"],
            additionalProperties: true,
          },
        },
        notes: { type: "array", items: { type: "string" } },
      },
      required: ["count", "filters", "entries", "notes"],
      additionalProperties: true,
    },
    handler: async (_ctx, args) =>
      publishedParameterRanges(str(args, "family", false) || undefined, str(args, "scope", false) || undefined, str(args, "id", false) || undefined),
  },
];

export const labToolByName = new Map(LAB_TOOLS.map((t) => [t.name, t]));
