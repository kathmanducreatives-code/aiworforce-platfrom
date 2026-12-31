// THE REVIEW PAGE for the two people who write down the truth. It prints one HTML file that works offline: links to
// read, fields to fill in, and a button that saves the sheet. It fills in NO answer and approves nothing.
//
//   review.ts --sheet=out/truth-a.json --companies=out/companies.json > out/review-a.html       one person's own page
//   review.ts --settle=out/truth-a.json,out/truth-b.json --companies=out/companies.json > out/review-settled.html
//                                                     after both are done: agreed answers copied, the rest side by side
//   --profile=out/profile.json     the approved customer, if it is not profile.proposed.json
//
// The rules shown on the page are the checker's own functions (paired.ts), not a copy.

import { answerProblems, type Company, type Customer, customerOf, draftSettled, fitFrom, label, PEOPLE_KINDS, type Sheet, SIZES, template } from "./paired.ts";

export interface Links { companies: Record<string, { which: string; links: { url: string; what: string }[] }> }
interface Row { id: string; label: string; which: string; links: { url: string; what: string }[] }

/** Where to look. For a company without collected links: ordinary searches, and the register for US filings. */
export function rowsFor(cs: readonly Company[], links: Links): Row[] {
  return cs.map((c) => {
    const known = links.companies[c.name], q = (s: string) => `https://duckduckgo.com/?q=${encodeURIComponent(s)}`;
    return { id: c.id, label: label(c), which: known?.which ?? "The company as a whole, with all its offices.", links: [...(known?.links ?? []), { url: q(`"${c.name}" official website`), what: "search: its own website" }, { url: q(`"${c.name}" our team OR "team of" OR employees`), what: "search: how many people" },
      ...(c.under_20_people && !c.outside_us ? [{ url: q(`"${c.name}" business entity search secretary of state`), what: "search: the state's company register (address, not size)" }] : [])] };
  });
}

/** Safe inside a script element: no tag can end it. */
const data = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, "");

export function page(rows: Row[], sheet: Sheet, customer: Customer, file: string, open: ReturnType<typeof draftSettled>["open"] | null = null): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer"><title>${file}</title><style>
:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:52rem;margin:0 auto;padding:0 1rem 6rem}
header{position:sticky;top:0;background:Canvas;padding:.75rem 0;border-bottom:1px solid GrayText;z-index:1;display:flex;gap:1rem;align-items:center;flex-wrap:wrap}
section{border:1px solid GrayText;border-radius:8px;padding:1rem;margin:1.25rem 0}h2{margin:0;font-size:1.15rem}fieldset{border:0;border-top:1px solid GrayText;padding:.6rem 0 0;margin:.8rem 0 0;display:grid;grid-template-columns:11rem 1fr;gap:.4rem .8rem;align-items:center}
legend{font-weight:600;padding:0}input,select,textarea,button{font:inherit;padding:.3rem .45rem;box-sizing:border-box}fieldset input,fieldset select,fieldset textarea{width:100%}.bad{color:#b3261e}.ok{color:#1b6e3a}@media(prefers-color-scheme:dark){.bad{color:#ff9d94}.ok{color:#7fd39b}}
small,.quiet{color:GrayText}ul{margin:.4rem 0;padding-left:1.2rem}label.done{display:flex;gap:.5rem;margin-top:.8rem;font-weight:600}label.done input{width:auto}@media(max-width:36rem){fieldset{grid-template-columns:1fr}}
</style></head><body><header><strong id="count"></strong><button id="save">Save ${file}</button><span id="saved" class="quiet"></span></header>
<h1>${open ? "Settled answers" : "Your answers"}</h1>
<p>${open ? "Both of you go through this together. What you had both found is filled in. Everything else is open, with your two answers below it. Read the sources again and decide. Nothing found? Leave it unknown." : `Work alone. Open the links, read, and write down what <em>you</em> saw. "Unknown" is a good answer. Do not show this page to the other person, and do not change it after you have compared.`}</p>
<ul><li>Count the company as a whole, with all offices, unless the line under its name says otherwise.</li><li>Country is where its headquarters is. If it has none, use the address in its official record.</li><li>A size band from the company's LinkedIn page is fine for "size". The number of profiles there is not a number of staff, and directories guess.</li>
<li>The customer is ${customer.min} to ${customer.max} people in ${customer.country}. The band 11-50 does not show whether ${customer.min} is reached. Then a real number is needed, with the sentence that says it, from the last 12 months.</li><li>Leave out news about the company: it is not scored.</li></ul>
<p><label>${open ? "Names of both" : "Your name"} <input id="who"></label> <label>Finished on <input id="day" type="date"></label></p><main id="list"></main>
<script>
const fitFrom=${fitFrom.toString()};const answerProblems=${answerProblems.toString()};
const ROWS=${data(rows)},SHEET=${data(sheet)},CUSTOMER=${data(customer)},OPEN=${data(open)},SIZES=${data(SIZES)},KINDS=${data(PEOPLE_KINDS)},FILE=${data(file)};
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
let dirty=false;const boxes=[];
const field=(value,change,type="text")=>{const i=el("input",{type,value:value??""});i.oninput=()=>{change(i.value.trim());touch()};return i};
const pick=(value,options,change)=>{const s=el("select",{},...options.map(([v,t])=>el("option",{value:v,textContent:t})));s.value=value;s.onchange=()=>{change(s.value);touch()};return s};
const named=(text,input)=>{const id="f"+Math.random().toString(36).slice(2);input.id=id;return [el("label",{htmlFor:id,textContent:text}),input]};
function touch(){dirty=true;document.getElementById("saved").textContent="Not saved yet";draw()}
function draw(){let done=0;for(const b of boxes)done+=b();document.getElementById("count").textContent=done+" of "+ROWS.length+" approved"}
const who=document.getElementById("who"),day=document.getElementById("day");who.value=SHEET.filled_in_by;day.value=SHEET.finished_on;who.oninput=()=>{SHEET.filled_in_by=who.value.trim();touch()};day.oninput=()=>{SHEET.finished_on=day.value;touch()};
const told=t=>[["website",t.website],["country",t.country],["size",t.size]].map(([k,v])=>k+": "+v.value+(v.link?" ("+v.link+")":"")).concat("people: "+(t.people?t.people.count+", \\""+t.people.quote+"\\" ("+t.people.link+")":"-")).join("; ");
for(const r of ROWS){const t=SHEET.companies.find(x=>x.id===r.id);if(!t)continue;t.people??=null;t.approved??=false;t.events??=[];
 const p=()=>t.people??={count:0,kind:"company_says",link:"",quote:"",as_of:""},tidy=()=>{if(t.people&&!t.people.count&&!t.people.link&&!t.people.quote&&!t.people.as_of)t.people=null};
 const set=k=>[...(k==="size"?named("Size band",pick(t.size.value,[["unknown","unknown"],...SIZES.map(s=>[s,s.replace("over_1000","over 1000")])],v=>{t.size.value=v})):named(k==="website"?"Website":"Country (US, GB, DE …)",field(t[k].value==="unknown"?"":t[k].value,v=>{t[k].value=v||"unknown"}))),...named("Where you saw it",field(t[k].link,v=>{t[k].link=v||null},"url"))];
 const fit=el("strong"),bad=el("ul",{className:"bad"}),ok=el("input",{type:"checkbox",checked:t.approved});ok.onchange=()=>{t.approved=ok.checked;touch()};
 const links=el("ul",{},...r.links.map(l=>el("li",{},el("a",{href:l.url,target:"_blank",rel:"noopener noreferrer",textContent:l.url}),el("br"),el("small",{textContent:l.what}))));
 const o=OPEN&&OPEN[r.id];
 document.getElementById("list").append(el("section",{},el("h2",{textContent:r.id+"  "+r.label}),el("p",{textContent:r.which}),el("details",{open:!OPEN},el("summary",{textContent:"Where to look"}),links),
  ...(o?[el("p",{className:"bad",textContent:"Open: "+o.fields.join(", ")}),el("p",{textContent:"First person: "+told(o.first)}),el("p",{textContent:"Second person: "+told(o.second)})]:[]),
  el("fieldset",{},el("legend",{textContent:"Website"}),...set("website")),el("fieldset",{},el("legend",{textContent:"Headquarters"}),...set("country")),el("fieldset",{},el("legend",{textContent:"Size"}),...set("size")),
  el("fieldset",{},el("legend",{textContent:"Number of people (needed for 11-50)"}),...named("Number",field(t.people?.count||"",v=>{p().count=Number(v)||0;tidy()},"number")),...named("Kind of source",pick(t.people?.kind??"company_says",Object.entries(KINDS),v=>{if(t.people)t.people.kind=v;kind=v})),...named("Where you saw it",field(t.people?.link,v=>{p().link=v;tidy()},"url")),...named("The exact words",field(t.people?.quote,v=>{p().quote=v;tidy()})),...named("Published, or read on",field(t.people?.as_of,v=>{p().as_of=v;tidy()},"date"))),
  ...(OPEN?[el("fieldset",{},el("legend",{textContent:"Why"}),...named("Only if this differs from both of you",field(t.why,v=>{t.why=v})))]:[]),
  el("p",{},"Fit, from these answers: ",fit),bad,el("label",{className:"done"},ok,OPEN?"We both checked this and agree":"I opened the sources and stand by these answers")));
 let kind=t.people?.kind??"company_says";
 boxes.push(()=>{if(t.people)t.people.kind=kind;const c={...t,country:{...t.country,value:t.country.value==="unknown"?"unknown":t.country.value.toUpperCase()}};t.fits=c.fits=fitFrom(c,CUSTOMER);fit.textContent=t.fits===true?"yes":t.fits===false?"no":"unknown";
  const list=answerProblems(c,CUSTOMER,SHEET.finished_on,fitFrom);if(t.country.value!=="unknown"&&!/^[A-Za-z]{2}$/.test(t.country.value))list.push("write the country as two letters, like US or GB");
  bad.replaceChildren(...list.map(x=>el("li",{textContent:x})));ok.disabled=list.length>0;if(list.length&&t.approved){t.approved=false;ok.checked=false}return t.approved?1:0});
}
document.getElementById("save").onclick=()=>{const a=el("a",{href:URL.createObjectURL(new Blob([JSON.stringify(SHEET,null,1)],{type:"application/json"})),download:FILE});a.click();dirty=false;document.getElementById("saved").textContent="Saved to your downloads"};
addEventListener("beforeunload",e=>{if(dirty)e.preventDefault()});draw();
</script></body></html>`;
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, here = (f: string) => new URL(f, import.meta.url).pathname, read = (f: string) => JSON.parse(Deno.readTextFileSync(f));
  const companies = (read(flag("companies") ?? here("companies.proposed.json")) as { companies: Company[] }).companies, customer = customerOf(read(flag("profile") ?? here("profile.proposed.json"))), rows = rowsFor(companies, read(here("evidence.links.json")));
  const sheet = flag("sheet"), settle = flag("settle")?.split(",");
  if (sheet) console.log(page(rows, { ...template([]), ...read(sheet) as Sheet }, customer, sheet.split("/").pop()!));
  else if (settle?.length === 2) {
    const d = draftSettled(companies, read(settle[0]), read(settle[1]), customer);
    if (d.problems.length) { console.error(`Not yet:\n  ${d.problems.join("\n  ")}`); Deno.exit(1); }
    console.log(page(rows, d.sheet, customer, "truth-settled.json", d.open));
  } else { console.error("Use --sheet=FILE, or --settle=FILE,FILE"); Deno.exit(2); }
}
