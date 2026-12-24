// The Recommendations panel actually renders (esbuild + react-dom/server, as orionBriefView.test.cjs):
// eligibility / product fit / opportunity apart, synthetic marked, approval and cost on the next step,
// and NO control that acts (the only button is the collapse toggle).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');
const ROOT = path.resolve(__dirname, '../..');

function load() {
  const out = esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'src/components/chat/workspace/bubbles/OrionRecommendationsPanel.tsx')],
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    alias: { '@': path.join(ROOT, 'src') }, external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react'], logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports.default;
}
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const card = (o = {}) => ({
  position: 1, name: 'Kestrel Fabrication', domain: 'kestrel-fab.example', synthetic: true, recommendable: true, not_recommended_because: null,
  identity: { status: 'record_verified', text: 'identity verified on the company record' },
  eligibility: { status: 'eligible', text: 'meets every mandatory rule on proven evidence — eligibility, not a sales qualification' },
  product_fit: { status: 'not_assessed', text: 'not assessed — no commercial assessment has been made' },
  opportunity: { score: 67.5, tier: 'consider', capped: false, text: '[SYNTHETIC TEST DATA] Consider: 67.5/100' },
  buyer: { status: 'none_found', text: 'no decision-maker on file (personas: COO)' },
  why_it_matters: 'meets every mandatory Company Brain rule', why_now: { status: 'this_quarter', date: '2026-11-10', date_basis: 'event', age_days: 43, verification: 'single_source', text: 'trigger this quarter: opens a plant — 2026-11-10 (43 days ago)' },
  refs: [1, 2], next_step: { department: 'ATLAS', action: 'find the decision-maker', requires_approval: true, paid: true, estimated_usd: 0.1, cost_note: '≤ $0.10 per company (hard cap)' },
  ...o,
});
const render = (cards) => renderToStaticMarkup(React.createElement(load(), { metadata: { orion_recommendations: { version: 'orion-card-view-1', cards } } }));

test('renders the four judgments apart, the freshness, the approval and the cost', () => {
  const html = render([card()]);
  for (const s of ['Eligibility', 'eligible', 'not a sales qualification', 'Product fit', 'not assessed', 'Opportunity', '67.5/100', 'consider',
    'Why now', 'this quarter', '2026-11-10', 'Next step', 'needs your approval', 'up to $0.10', 'synthetic test data', '[E1] [E2]', 'identity verified']) {
    assert.ok(html.includes(s), `missing: ${s}`);
  }
  assert.equal((html.match(/<button/g) || []).length, 1, 'only the collapse toggle; nothing that approves, contacts or spends');
  assert.ok(!/qualified lead|strong fit|ready to buy/i.test(html));
});
test('an ineligible company shows its reason and no score; nothing renders without cards', () => {
  const html = render([card({ recommendable: false, not_recommended_because: 'not actionable on its stored checks', opportunity: null, eligibility: { status: 'ineligible', text: 'fails a mandatory rule' } })]);
  assert.ok(html.includes('not recommended') && html.includes('no valid score') && html.includes('fails a mandatory rule'));
  assert.equal(render([]), '');
});
test('W7: the chat may pass a feedback slot; it renders under each card and the panel itself stays display-only', () => {
  const Panel = load();
  const cards = [card({ synthetic: false }), card({ position: 2, name: 'Second Co', synthetic: false })];
  const meta = { orion_recommendations: { version: 'orion-card-view-1', cards } };
  const html = renderToStaticMarkup(React.createElement(Panel, { metadata: meta, feedback: (c) => React.createElement('span', { 'data-fb': c.name }) }));
  assert.equal((html.match(/data-fb=/g) || []).length, 2);
  const bare = renderToStaticMarkup(React.createElement(Panel, { metadata: meta }));
  assert.equal((bare.match(/<button/g) || []).length, 1, 'without the slot: only the collapse toggle');
  const fs = require('node:fs');
  const src = fs.readFileSync(path.join(ROOT, 'src/components/chat/workspace/bubbles/OrionRecommendationsPanel.tsx'), 'utf8');
  assert.ok(!/supabase|memoryApi/.test(src), 'the panel never talks to the server itself');
});
