import type { Tone } from "@/lib/leadLibrary/companyRecord";

/** One status everywhere in the library: a dot and a word. Emerald is a positive state, amber is unsettled. */
export function StatusPill({ label, tone = "neutral", title }: { label: string; tone?: Tone; title?: string }) {
  return <span className="lib-say" data-tone={tone} title={title}>{label}</span>;
}
