// A Chat Brain reading (RequestV1) written compactly, for workforce routing tests.
import type { RequestPart, RequestV1 } from "../../../supabase/functions/_shared/requestV1.ts";

export type P = {
  objective: RequestPart["objective"]; entity: string; events?: string[]; refs?: Array<[string, string, ("one" | "all")?]>;
  filters?: Array<[string, unknown]>; shape?: RequestPart["output"]["shape"]; count?: number | null; deps?: string[];
};
export function reading(utterance: string, parts: P[], may_spend = false): RequestV1 {
  return {
    version: "request-v1", utterance, objective: parts[0].objective, ambiguity: [], confidence: 0.95, provenance: {},
    authority: { may_spend, max_cost_units: null, requires_confirmation: true },
    parts: parts.map((p, i) => ({
      id: `p${i + 1}`, objective: p.objective,
      subject: { entity: p.entity as RequestPart["subject"]["entity"],
        references: (p.refs ?? []).map(([kind, value, cardinality]) => ({ kind: kind as "named", value, cardinality: cardinality ?? "one" })),
        filters: (p.filters ?? []).map(([field, value]) => ({ field, op: "in" as const, value })) },
      requirements: (p.events ?? []).map((event) => ({ event: event as never, subject: "company" as never, phrase: event, recency_days: 90 })),
      output: { shape: p.shape ?? "records", count: p.count ?? null },
      depends_on: p.deps ?? [],
    })),
  } as RequestV1;
}

