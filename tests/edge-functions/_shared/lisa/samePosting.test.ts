// The same vacancy reported by several tools is one vacancy. Invented companies; address formats are the job systems' own.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { foldRepeatedPostings, type Posting, repeatsAmong } from "../../../../supabase/functions/_shared/lisa/samePosting.ts";
import { mapOpenings, observeOpenings } from "../../../../supabase/functions/_shared/lisa/alexandriaMap.ts";
import { verify } from "../../../../supabase/functions/_shared/lisa/verify.ts";

const ID = "4d5ac23c-5824-427d-96c6-4e8d50a4241a", ID2 = "5d5ac23c-5824-427d-96c6-4e8d50a4241a";
const job = (source: string, url: string | null, x: Partial<Posting> = {}): Posting => ({ company: "Tarn Valley", company_domain: "tarnvalley.example", title: "Account Executive", url, location: "London", source, provider_job_id: null, requisition: null, ...x });
const by = (...p: Posting[]) => repeatsAmong(p).map((r) => [r.kept, r.repeated, r.by]);

Deno.test("the employer's own job number is found in every way it is written", () => {
  const gh = job("greenhouse", "https://job-boards.greenhouse.io/tarn/jobs/8806482002", { provider_job_id: "8806482002" });
  for (const u of ["https://boards.greenhouse.io/tarn/jobs/8806482002?gh_src=abc", "https://tarnvalley.example/careers/open?gh_jid=8806482002", "https://job-boards.eu.greenhouse.io/tarn/jobs/8806482002/"]) assertEquals(by(gh, job("predictleads", u, { title: "Something else", provider_job_id: ID })), [[0, 1, "same_job_number"]], u);
  assertEquals(by(job("lever", `https://jobs.lever.co/tarn/${ID}`), job("predictleads", `https://jobs.lever.co/tarn/${ID}/apply?lever-source=x`)), [[0, 1, "same_job_number"]]);
  assertEquals(by(job("ashby", `https://jobs.ashbyhq.com/tarn/${ID}`), job("hirebase", `https://tarnvalley.example/jobs?ashby_jid=${ID.toUpperCase()}`)), [[0, 1, "same_job_number"]]);
  assertEquals(by(job("workable", "https://apply.workable.com/tarn/j/AB12CD34EF/"), job("predictleads", "https://apply.workable.com/j/AB12CD34EF")), [[0, 1, "same_job_number"]]);
});

Deno.test("the employer's board is kept, whatever the order, and two numbers are two vacancies", () => {
  const board = job("greenhouse", "https://job-boards.greenhouse.io/tarn/jobs/111111", { provider_job_id: "111111" }), seen = job("predictleads", "https://job-boards.greenhouse.io/tarn/jobs/111111");
  assertEquals(by(job("hirebase", "https://job-boards.greenhouse.io/tarn/jobs/111111"), seen, board).map(([k, r]) => [k, r]), [[2, 1], [2, 0]]);
  assertEquals(by(board, job("predictleads", "https://job-boards.greenhouse.io/tarn/jobs/222222")), [], "same title and place, but the employer gave it another number");
  assertEquals(by(job("lever", `https://jobs.lever.co/tarn/${ID}`), job("predictleads", `https://jobs.lever.co/tarn/${ID2}`)), []);
});

Deno.test("title and place decide only between two tools, and only when they fit", () => {
  const a = job("greenhouse", "https://job-boards.greenhouse.io/tarn/jobs/111111");
  const other = (x: Partial<Posting>) => by(a, job("predictleads", "https://tarnvalley.example/jobs/ae", x));
  assertEquals(other({ title: "Account  executive", location: "London, United Kingdom, Northern Europe, Europe" }), [[0, 1, "same_title_and_place"]]);
  assertEquals([other({ location: null }), other({ location: "Remote" })], [[[0, 1, "same_title_place_unknown"]], [[0, 1, "same_title_place_unknown"]]]);
  assertEquals([other({ location: "Londonderry" }), other({ title: "Senior Account Executive" }), other({ company_domain: "hask.example" }), other({ title: "" })], [[], [], [], []]);
  assertEquals(by(job("predictleads", "https://t.example/1"), job("predictleads", "https://t.example/2")), [], "one tool's two adverts are two vacancies");
  assertEquals(by(job("x", "https://t.example/1/?utm_source=a"), job("x", "https://www.t.example/1")), [[0, 1, "same_address"]]);
  assertEquals(by({ ...a, requisition: "7" }, { ...a, url: "https://job-boards.greenhouse.io/tarn/jobs/333333", location: "Berlin", requisition: "7" }), [[0, 1, "same_requisition"]]);
  // One job advertised in two towns, and another tool's copy of the second advert: still one vacancy.
  const second = { ...a, url: "https://job-boards.greenhouse.io/tarn/jobs/333333", location: "Berlin", requisition: "7" };
  assertEquals(by({ ...a, requisition: "7" }, second, job("predictleads", second.url, { location: "Berlin" })), [[0, 1, "same_requisition"], [0, 2, "same_job_number"]]);
});

Deno.test("across answers: each vacancy once, no extra source, and other evidence untouched", () => {
  const about = { name: "Tarn Valley", domain: "tarnvalley.example", board_confirmed: true }, ctx = { watchTitles: ["Account Executive"], now: new Date("2026-12-30T00:00:00Z"), windowDays: 30 };
  const board = observeOpenings(mapOpenings("greenhouse", { items: [{ id: 111111, internal_job_id: 9, title: "Account Executive", company_name: "Tarn Valley", location: "London", absolute_url: "https://job-boards.greenhouse.io/tarn/jobs/111111", first_published: "2026-12-10T00:00:00Z" }] }, about).rows, ctx).rows;
  const pl = (id: string, url: string, location: string) => ({ id, type: "job_opening", attributes: { title: "Account Executive", url, first_seen_at: "2026-12-12T00:00:00Z", location } });
  const seen = observeOpenings(mapOpenings("predictleads", { data: [pl(ID, "https://job-boards.greenhouse.io/tarn/jobs/111111", "London"), pl(ID2, "https://tarnvalley.example/jobs/paris", "Paris")] }, about).rows, ctx).rows;
  const news = { ...board[0], category: "expansion" as const, attributes: { facility: "plant" } };
  const f = foldRepeatedPostings([seen, board, [news]]);
  assertEquals([f.groups.map((g) => g.length), f.repeated], [[1, 1, 1], [1, 0, 0]]);
  assertEquals([f.groups[0][0].attributes.location, f.groups[1][0].attributes.repeat_postings, f.groups[1][0].attributes.also_advertised_on], ["Paris", 1, "job-boards.greenhouse.io"]);
  assertEquals([f.groups[2][0], board[0].attributes.requisition], [news, "9"]);
  // Even unfolded, any number of adverts is no independent source.
  const v = verify([...seen, ...board, ...board]);
  assertEquals([v.level, v.independent_sources], ["provider_structured", 0]);
  assertEquals(foldRepeatedPostings([]), { groups: [], repeated: [] });
});
