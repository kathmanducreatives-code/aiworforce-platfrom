// THE JUDGING PAGE for one of the two people who judge the claims. One HTML file that works offline. It fills in NO
// answer, and it shows no path, tool, price or machine check. It holds licensed provider answers: give it only to people
// who work for you or on your behalf, and delete it with the rest of out/.
//
//   judge.ts --sheet=out/judge.json --save-as=judge-a.json > out/judge-a.html

import type { JudgeSheet, Profile } from "./run.ts";

/** Safe inside a script element: no tag can end it. */
const data = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, "");
/** What is still missing in one person's sheet. Also runs on the page. */
export function unfinished(s: JudgeSheet): string[] {
  const open = s.claims.filter((c) => typeof c.supported !== "boolean" || typeof c.would_act !== "boolean" || ("worth_knowing" in c && typeof c.worth_knowing !== "boolean")).length;
  return [...(s.judged_by.trim() ? [] : ["your name"]), ...(open ? [`${open} of ${s.claims.length} lines`] : [])];
}
export function judgePage(sheet: JudgeSheet, customer: { country: string; min: number; max: number }, file: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer"><title>${file}</title><style>
:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:0 1rem 6rem}
header{position:sticky;top:0;background:Canvas;padding:.75rem 0;border-bottom:1px solid GrayText;display:flex;gap:1rem;align-items:center;flex-wrap:wrap}
section{border:1px solid GrayText;border-radius:8px;padding:1rem;margin:1.25rem 0}h2{margin:0;font-size:1.1rem}blockquote{margin:.6rem 0;padding-left:.8rem;border-left:3px solid GrayText}
fieldset{border:0;padding:0;margin:.7rem 0 0}legend{font-weight:600;padding:0}fieldset label{margin-right:1.2rem}input,select,button{font:inherit;padding:.3rem .45rem}select{max-width:100%}a{overflow-wrap:anywhere}.quiet{color:GrayText}
</style></head><body><header><strong id="count" aria-live="polite"></strong><button id="save">Save ${file}</button><span id="saved" class="quiet"></span></header>
<h1>Judge the claims</h1><p>Work alone, and do not talk about the answers before both of you are done. Open every link yourself. An AI may not answer for you.</p>
<ul><li><strong>Supported:</strong> does the page behind the link show exactly this? If you cannot open it, or it says something else, choose No.</li>
<li><strong>Would act:</strong> the customer sells to companies with ${customer.min} to ${customer.max} people in the ${customer.country}. Would you contact this company now, because of this line?</li>
<li><strong>Same as:</strong> choose another line only if it says the same thing about the same company.</li></ul>
<p><label>Your name <input id="who" autocomplete="name"></label></p><main id="list"></main><p><label><input type="checkbox" id="knew"> I could tell which product or provider some lines came from</label></p>
<script>
const unfinished=${unfinished.toString()};const SHEET=${data(sheet)},FILE=${data(file)};
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e},at=id=>document.getElementById(id);let dirty=false;
function draw(){const m=unfinished(SHEET);at("count").textContent=m.length?"Still missing: "+m.join(" and "):"Complete. Save it now."}
function touch(){dirty=true;at("saved").textContent="Not saved yet";draw()}
const yesNo=(c,k,text)=>el("fieldset",{},el("legend",{textContent:text}),...[[true,"Yes"],[false,"No"]].map(([v,t])=>{const i=el("input",{type:"radio",name:c.id+k,checked:c[k]===v});i.onchange=()=>{c[k]=v;touch()};return el("label",{},i," "+t)}));
at("who").value=SHEET.judged_by;at("who").oninput=e=>{SHEET.judged_by=e.target.value.trim();touch()};at("knew").checked=SHEET.knew_the_path;at("knew").onchange=e=>{SHEET.knew_the_path=e.target.checked;touch()};
SHEET.claims.forEach((c,n)=>{const others=SHEET.claims.map((o,m)=>[o,m]).filter(([o])=>o.about===c.about&&o!==c),same=el("select",{},el("option",{value:"",textContent:"no other line"}),...others.map(([o,m])=>el("option",{value:o.id,textContent:"line "+(m+1)})));same.value=c.same_as??"";same.onchange=()=>{c.same_as=same.value||null;touch()};
 const web=/^https?:\\/\\//i.test(c.link??"");
 at("list").append(el("section",{},el("h2",{textContent:(n+1)+". "+c.about}),el("p",{textContent:c.says}),el("p",{className:"quiet",textContent:c.date?"Date given: "+c.date:"No date given"}),...(c.quote?[el("blockquote",{textContent:c.quote})]:[]),
  web?el("a",{href:c.link,target:"_blank",rel:"noopener noreferrer",textContent:c.link}):el("p",{textContent:"No link"}),yesNo(c,"supported","Supported: does the page show exactly this?"),yesNo(c,"would_act","Would you contact this company because of it?"),...("worth_knowing" in c?[yesNo(c,"worth_knowing","Is it worth knowing, even if you would not contact them?")]:[]),
  ...(others.length?[el("fieldset",{},el("label",{},"Same as ",same))]:[])))});
at("save").onclick=()=>{const a=el("a",{href:URL.createObjectURL(new Blob([JSON.stringify(SHEET,null,1)],{type:"application/json"})),download:FILE});a.click();dirty=false;at("saved").textContent="Saved to your downloads"};
addEventListener("beforeunload",e=>{if(dirty)e.preventDefault()});draw();
</script></body></html>`;
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, read = (f: string | URL) => JSON.parse(Deno.readTextFileSync(f));
  if (!flag("sheet") || !/^judge-[a-z0-9]+\.json$/.test(flag("save-as") ?? "")) { console.error("Use --sheet=out/judge.json --save-as=judge-a.json"); Deno.exit(2); }
  let profile: Profile; try { profile = read("out/profile.json"); } catch { profile = read(new URL("profile.proposed.json", import.meta.url)); }
  const s = read(flag("sheet")!) as JudgeSheet; if (s.judged_by || s.claims.some((c) => c.supported !== null || c.would_act !== null)) { console.error("That sheet already holds answers. Use the empty out/judge.json, so nobody sees another person's."); Deno.exit(1); }
  console.log(judgePage(s, { country: profile.ideal_customer.country, ...profile.ideal_customer.employees }, flag("save-as")!));
}
