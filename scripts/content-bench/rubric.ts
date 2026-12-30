// THE RUBRIC. Ten dimensions, each settled by exactly one kind of judge.
//
// What a program can check, it checks, the same way every time. What needs taste is marked 1 to 4 by two people
// who do not know which writer produced the draft. The verdict (score.ts) still rests on the two overall grades
// and the hard rules; the dimensions say WHY a run passed or failed, and are never averaged into one number.

export const PROGRAM_FAILURES = [
  "unreadable", "invented_fact", "ruled_out_claim", "someone_elses_news", "not_finished", "fact_or_point_missing",
  "said_what_was_ruled_out", "changed_too_much", "manual_edit_lost", "wrong_format", "wrong_length",
] as const;
export const PEOPLE_FAILURES = ["off_voice", "generic", "wrong_audience", "weak_structure", "not_for_linkedin", "misleading", "invented_unnoticed"] as const;
export type FailureCategory = typeof PROGRAM_FAILURES[number] | typeof PEOPLE_FAILURES[number];

/** The product's own check codes, as benchmark categories. An unknown blocking code is a claim nobody could support. */
export function categoryOf(code: string): FailureCategory {
  if (code === "ruled_out_claim") return "ruled_out_claim";
  if (code === "claims_someone_elses_news") return "someone_elses_news";
  if (code === "too_long") return "wrong_length";
  if (["empty", "broken_output", "incomplete_plan", "placeholder", "alternatives_left_in"].includes(code)) return "not_finished";
  return "invented_fact";
}

export type Dimension = "voice" | "brain" | "grounding" | "originality" | "audience" | "structure" | "instruction" | "manual_edits" | "platform" | "claims";
interface Def { asks: string; judge: "program" | "people"; fails: readonly FailureCategory[]; 1?: string; 4?: string }

export const DIMENSIONS: Readonly<Record<Dimension, Def>> = {
  voice: { asks: "Does it sound like this company?", judge: "people", fails: ["off_voice"], 1: "Any company could have posted it, or it contradicts the stated tone", 4: "The owner would believe a colleague wrote it" },
  brain: { asks: "Does it keep to the Company Brain: what it sells, to whom, and what it never claims?", judge: "program", fails: ["ruled_out_claim", "said_what_was_ruled_out"] },
  grounding: { asks: "Is every figure, name, date and quote on file or in the brief?", judge: "program", fails: ["invented_fact", "fact_or_point_missing"] },
  originality: { asks: "Is there one specific point somebody could disagree with?", judge: "people", fails: ["generic"], 1: "Only things every reader already agrees with", 4: "One clear point, made with a detail that belongs to this business" },
  audience: { asks: "Would the named reader stop and read it?", judge: "people", fails: ["wrong_audience"], 1: "Written for somebody else, or explains what they already know", 4: "About a moment in the reader's own week" },
  structure: { asks: "Does the first line earn the second, and the end follow from the middle?", judge: "people", fails: ["weak_structure"], 1: "No thread: a list of remarks, or an ending from another post", 4: "Nothing could be cut or moved" },
  instruction: { asks: "Was the request followed, and only the request?", judge: "program", fails: ["changed_too_much", "wrong_format", "wrong_length", "unreadable", "not_finished"] },
  manual_edits: { asks: "Are the person's own sentences still there, word for word?", judge: "program", fails: ["manual_edit_lost"] },
  platform: { asks: "Does it read as a LinkedIn post, on a phone, without leaving anything odd behind?", judge: "people", fails: ["not_for_linkedin"], 1: "A brochure, an email or a data sheet pasted in", 4: "Reads naturally in the feed; length and line breaks suit it" },
  claims: { asks: "Could it mislead: somebody else's news as ours, or a promise nobody can keep?", judge: "program", fails: ["someone_elses_news", "ruled_out_claim", "invented_fact"] },
};
export const JUDGED = (Object.keys(DIMENSIONS) as Dimension[]).filter((d) => DIMENSIONS[d].judge === "people");
