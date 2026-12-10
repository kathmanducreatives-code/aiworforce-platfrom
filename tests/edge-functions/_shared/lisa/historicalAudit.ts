// READ-ONLY fixture: the Brain TEST historical audit of the V2.1 scans on 2026-12-09, supplied by
// the user as psql output. 17 stored signal rows (as stored; workspace id replaced) and the run
// diagnostics. HIST_HITS are the distinct search hits from the run funnels; a hit's description is
// the stored row's text when one exists (the funnel keeps no snippet), and a funnel title cut at
// 120 characters is completed from the stored row's title. Nothing here is ever written.
// deno-lint-ignore-file
import type { SearchHit } from "../../../../supabase/functions/_shared/lisa/types.ts";

export const HIST_NOW = new Date("2026-12-09T14:00:00Z");
export const HIST_ROWS = [
 {
  "id": "f6c050c3-d9aa-45a0-a85c-e5405ec271fa",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|dtna|geographic_expansion|plant-united-states-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "dtna",
  "observed_at": "2026-12-09T13:56:38.315085Z",
  "occurred_at_basis": "source_reported",
  "lifecycle_status": "active",
  "source_url": "https://ttnews.com/articles/dtna-new-truck-plant-2029",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "DTNA to open new U.S. truck manufacturing plant in 2029",
    "schema": "lisa-v2.1",
    "company": {
     "name": "DTNA",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "medium",
     "score": 40,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "Relates to your goal: Acquire 20 new B2B customers in the United States within the (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced on 2026-08-07: a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:57:23.679Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it relates to your goal \"Acquire 20 new B2B customers in the United States within the\".",
     "suggested_action": "Research DTNA in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": "2026-08-07",
    "source_url": "https://ttnews.com/articles/dtna-new-truck-plant-2029",
    "description": "# DTNA to open new U.S. truck manufacturing plant in 2029\n## Construction to start by end of 2026 on what will be the OEM's largest U.S. facility\n### Key Takeaways:![Toggle View of Key Takeaways](https://www.ttnews.com/sites/default/files/2025-09/expand.png)\n- Daimler Truck North America said Aug. 6 it plans a new U.S. truck plant, with construction starting by year-end 2026 and operations beginning in 2029.\n\nDaimler Truck North America plans to build an additional truck manufacturing plant in the United States that is expected to begin operations in 2029, the company said Aug. 6, citing [grow",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "ttnews.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "plant-united-states-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "DTNA to open new U.S. truck manufacturing plant in 2029",
   "summary": "# DTNA to open new U.S. truck manufacturing plant in 2029\n## Construction to start by end of 2026 on what will be the OEM's largest U.S. facility\n### Key Takeaways:![Toggle View of Key Takeaways](https://www.ttnews.com/sites/default/files/2025-09/expand.png)\n- Daimler Truck North America said Aug. 6 it plans a new U.S. truck plant, with construction starting by year-end 2026 and operations beginning in 2029.\n\nDaimler Truck North America plans to build an additional truck manufacturing plant in the United States that is expected to begin operations in 2029, the company said Aug. 6, citing [grow",
   "company_name": "DTNA",
   "company_domain": null
  }
 },
 {
  "id": "9d00e4bd-9a1d-4697-a6aa-79b5845fbcbc",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|oobotic|geographic_expansion|site-melbourne-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "oobotic",
  "observed_at": "2026-12-09T13:56:39.08044Z",
  "occurred_at_basis": "source_reported",
  "lifecycle_status": "active",
  "source_url": "https://talkbusiness.net/2026/07/oobotic-to-open-facility-in-melbourne",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Oobotic to open facility in Melbourne",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Oobotic",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "low",
     "score": 10,
     "reasons": [
      "Company expansion (+25)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced on 2026-07-06: a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:57:23.679Z",
     "excluded_by": null,
     "why_it_matters": "No direct link to your ICP, goals or competitors was found.",
     "suggested_action": "Research Oobotic in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": "2026-07-06",
    "source_url": "https://talkbusiness.net/2026/07/oobotic-to-open-facility-in-melbourne",
    "description": "Oobotic to open facility in Melbourne. .",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "talkbusiness.net"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "site-melbourne-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Oobotic to open facility in Melbourne",
   "summary": "Oobotic to open facility in Melbourne. .",
   "company_name": "Oobotic",
   "company_domain": null
  }
 },
 {
  "id": "e19eae74-f799-4424-a49b-a99315d82124",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|bayer|geographic_expansion|site-new-manufacturing-site-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "bayer",
  "observed_at": "2026-12-09T13:56:39.509933Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://governor.ohio.gov/media/news-and-media/bayer-to-invest-2-2-billion-in-new-manufacturing-site-in-ohio",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Bayer to Invest $2.2 Billion in New Manufacturing Site in Ohio",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Bayer",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "low",
     "score": 30,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:54.650Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to.",
     "suggested_action": "Research Bayer in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://governor.ohio.gov/media/news-and-media/bayer-to-invest-2-2-billion-in-new-manufacturing-site-in-ohio",
    "description": "(COLUMBUS, Ohio)— Ohio Governor Mike DeWine joined Bayer and JobsOhio today to announce Bayer’s plans to invest $2.2 billion in a new pharmaceutical manufacturing site in New Albany, Ohio.",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "governor.ohio.gov"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "site-new-manufacturing-site-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Bayer to Invest $2.2 Billion in New Manufacturing Site in Ohio",
   "summary": "(COLUMBUS, Ohio)— Ohio Governor Mike DeWine joined Bayer and JobsOhio today to announce Bayer’s plans to invest $2.2 billion in a new pharmaceutical manufacturing site in New Albany, Ohio.",
   "company_name": "Bayer",
   "company_domain": null
  }
 },
 {
  "id": "4075d99c-170f-4050-aaf5-5d588cd3f070",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|bayer|geographic_expansion|site-new-albany-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "bayer",
  "observed_at": "2026-12-09T13:56:39.95976Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://bayer.com/media/en-us/bayer-to-invest-2-billion-us-dollars-in-a-new-manufacturing-site-in-the-united-states",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Bayer to invest 2.2 billion U.S. dollars in a new manufacturing site in the ...",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Bayer",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "high",
     "score": 65,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "In your target geography: United States (+15)",
      "Announced by the company itself (+5)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:24.461Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it is in United States, where you sell.",
     "suggested_action": "Research Bayer in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://bayer.com/media/en-us/bayer-to-invest-2-billion-us-dollars-in-a-new-manufacturing-site-in-the-united-states",
    "description": "Company plans to build state-of-the-art site in New Albany, Ohio, U.S., to serve patients in the U.S. as well as globally / Bayer expects to create around ...",
    "source_type": "company_site",
    "verification": {
     "level": "self_reported",
     "sources": [
      "bayer.com"
     ],
     "retracted": false,
     "confidence": "medium",
     "column_status": "self_reported",
     "contradictions": [],
     "independent_sources": 0
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "site-new-albany-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Bayer to invest 2.2 billion U.S. dollars in a new manufacturing site in the ...",
   "summary": "Company plans to build state-of-the-art site in New Albany, Ohio, U.S., to serve patients in the U.S. as well as globally / Bayer expects to create around ...",
   "company_name": "Bayer",
   "company_domain": null
  }
 },
 {
  "id": "6d73c3c9-c46b-407d-958a-5003ee330eb7",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|johnson-and-johnson|geographic_expansion|plant-next-generation-cell-therapy-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "johnson-and-johnson",
  "observed_at": "2026-12-09T13:56:40.366518Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://jnj.com/media-center/press-releases/johnson-johnson-expands-u-s-footprint-with-more-than-1-billion-investment-in-next-generation-cell-therapy-manufacturing-facility-in-pennsylvania",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Johnson & Johnson Expands U.S. Footprint with more than $1 Billion ...",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Johnson & Johnson",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "low",
     "score": 30,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:57:23.679Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to.",
     "suggested_action": "Research Johnson & Johnson in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://jnj.com/media-center/press-releases/johnson-johnson-expands-u-s-footprint-with-more-than-1-billion-investment-in-next-generation-cell-therapy-manufacturing-facility-in-pennsylvania",
    "description": "# Johnson & Johnson Expands U.S. Footprint with more than $1 Billion Investment in Next Generation Cell Therapy Manufacturing Facility in Pennsylvania\n## • _Advanced manufacturing site will utilize cutting‑edge cell therapy technologies to help deliver the company’s portfolio of transformational medicines_  • _Facility will boost Pennsylvania’s economy by creating more than 4,000 construction jobs and 500 biomanufacturing jobs, while further strengthening the Company’s annual $10 billion economic impact across the state_  • _Investment is part of Company’s $55 billion U.S. investment by early ",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "jnj.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "plant-next-generation-cell-therapy-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Johnson & Johnson Expands U.S. Footprint with more than $1 Billion ...",
   "summary": "# Johnson & Johnson Expands U.S. Footprint with more than $1 Billion Investment in Next Generation Cell Therapy Manufacturing Facility in Pennsylvania\n## • _Advanced manufacturing site will utilize cutting‑edge cell therapy technologies to help deliver the company’s portfolio of transformational medicines_  • _Facility will boost Pennsylvania’s economy by creating more than 4,000 construction jobs and 500 biomanufacturing jobs, while further strengthening the Company’s annual $10 billion economic impact across the state_  • _Investment is part of Company’s $55 billion U.S. investment by early ",
   "company_name": "Johnson & Johnson",
   "company_domain": null
  }
 },
 {
  "id": "5b8407ca-3bb8-4dd1-93ea-efc41d496626",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|technology|geographic_expansion|distribution-center-september-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "technology",
  "observed_at": "2026-12-09T13:56:40.743799Z",
  "occurred_at_basis": "source_reported",
  "lifecycle_status": "active",
  "source_url": "https://industryselect.com/blog/new-us-factories-unveiled-in-september-2026",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "New U.S. Manufacturing Operations Announced in September 2026",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Technology",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "low",
     "score": 30,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced on 2026-09-01: a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:54.650Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to.",
     "suggested_action": "Research Technology in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": "2026-09-01",
    "source_url": "https://industryselect.com/blog/new-us-factories-unveiled-in-september-2026",
    "description": "## Food And Beverage Manufacturing\n### [King Technology Opens $17 Million Manufacturing And Distribution Center In St. Peters, Missouri](https://www.prnewswire.com/news-releases/king-technology-opens-17-million-manufacturing-and-distribution-center-in-missouri-[redacted].html)\n![King Technology Opens $17 Million Manufacturing And Distribution Center In St. Peters, Missouri](https://www.industryselect.com/files/blog/newplants_9.26_kingtechnologies.jpg)\n\nKing Technology, a manufacturer of water sanitization and chemical delivery systems for hot tubs, swim spas, and pools, opened a new 208,000-squ",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "industryselect.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "distribution-center-september-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "New U.S. Manufacturing Operations Announced in September 2026",
   "summary": "## Food And Beverage Manufacturing\n### [King Technology Opens $17 Million Manufacturing And Distribution Center In St. Peters, Missouri](https://www.prnewswire.com/news-releases/king-technology-opens-17-million-manufacturing-and-distribution-center-in-missouri-[redacted].html)\n![King Technology Opens $17 Million Manufacturing And Distribution Center In St. Peters, Missouri](https://www.industryselect.com/files/blog/newplants_9.26_kingtechnologies.jpg)\n\nKing Technology, a manufacturer of water sanitization and chemical delivery systems for hot tubs, swim spas, and pools, opened a new 208,000-squ",
   "company_name": "Technology",
   "company_domain": null
  }
 },
 {
  "id": "f4f6e26a-d2af-4b33-9c8a-398f19f59565",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|slated|geographic_expansion|distribution-center-atlanta-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "slated",
  "observed_at": "2026-12-09T13:56:41.104554Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://investor.fastenal.com/news/news-details/2026/Fastenal-to-Break-Ground-on-New-Southeast-U-S--Distribution-Facility/default.aspx",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Fastenal to Break Ground on New Southeast U.S. Distribution Facility",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Slated",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "low",
     "score": 30,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Distribution (+20)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:24.461Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Distribution, an industry you sell to.",
     "suggested_action": "Research Slated in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://investor.fastenal.com/news/news-details/2026/Fastenal-to-Break-Ground-on-New-Southeast-U-S--Distribution-Facility/default.aspx",
    "description": "Slated to open in spring 2027, the new facility will be significantly larger than Fastenal's current 252,000 square-foot regional distribution center in Atlanta ...",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "investor.fastenal.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "distribution-center-atlanta-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Fastenal to Break Ground on New Southeast U.S. Distribution Facility",
   "summary": "Slated to open in spring 2027, the new facility will be significantly larger than Fastenal's current 252,000 square-foot regional distribution center in Atlanta ...",
   "company_name": "Slated",
   "company_domain": null
  }
 },
 {
  "id": "e5b8f280-26bc-476d-8a9f-c3e17390d3cc",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|continental|geographic_expansion|distribution-center-mount-vernon-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "continental",
  "observed_at": "2026-12-09T13:56:41.708995Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://morningsentinel.com/news/continental-breaks-ground-on-automated-warehouse-4983e1c4",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Continental breaks ground on automated warehouse - Morning Sentinel",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Continental",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "low",
     "score": 10,
     "reasons": [
      "Company expansion (+25)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:24.461Z",
     "excluded_by": null,
     "why_it_matters": "No direct link to your ICP, goals or competitors was found.",
     "suggested_action": "Research Continental in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://morningsentinel.com/news/continental-breaks-ground-on-automated-warehouse-4983e1c4",
    "description": "Continental Tire has broken ground on a $76 million automated warehouse in Mount Vernon, by late 2027. Construction is now under way, with operations ...",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "morningsentinel.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "distribution-center-mount-vernon-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Continental breaks ground on automated warehouse - Morning Sentinel",
   "summary": "Continental Tire has broken ground on a $76 million automated warehouse in Mount Vernon, by late 2027. Construction is now under way, with operations ...",
   "company_name": "Continental",
   "company_domain": null
  }
 },
 {
  "id": "5d0426ea-b0fd-4a69-a78c-e6e428eb6b1a",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|framery|geographic_expansion|distribution-center-united-states-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "framery",
  "observed_at": "2026-12-09T13:56:42.134536Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://framery.com/sijoittajat/en/tiedote/inside-information-framery-to-open-a-factory-in-the-united-states-logistics-center-converted-into-full-scale-manufacturing-operations",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Inside Information: Framery to open a factory in the United States: logistics center converted into full-scale manufacturing operations",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Framery",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "high",
     "score": 75,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "In your target geography: United States (+15)",
      "Relates to your goal: Acquire 20 new B2B customers in the United States within the (+10)",
      "Announced by the company itself (+5)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:54.650Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it is in United States, where you sell, and it relates to your goal \"Acquire 20 new B2B customers in the United States within the\".",
     "suggested_action": "Research Framery in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://framery.com/sijoittajat/en/tiedote/inside-information-framery-to-open-a-factory-in-the-united-states-logistics-center-converted-into-full-scale-manufacturing-operations",
    "description": "The company's logistics center located in Zeeland, Michigan, will be converted into full-scale manufacturing operations during the second half of 2026.",
    "source_type": "company_site",
    "verification": {
     "level": "self_reported",
     "sources": [
      "framery.com"
     ],
     "retracted": false,
     "confidence": "medium",
     "column_status": "self_reported",
     "contradictions": [],
     "independent_sources": 0
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "distribution-center-united-states-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Inside Information: Framery to open a factory in the United States: logistics center converted into full-scale manufacturing operations",
   "summary": "The company's logistics center located in Zeeland, Michigan, will be converted into full-scale manufacturing operations during the second half of 2026.",
   "company_name": "Framery",
   "company_domain": null
  }
 },
 {
  "id": "81a2bf22-2834-4a12-a450-6108de00474a",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|trump-administration|geographic_expansion|plant-american-fertilizer-manufacturing-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "trump-administration",
  "observed_at": "2026-12-09T13:56:42.493144Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://usda.gov/about-usda/news/press-releases/2026/10/22/trump-administration-announces-major-investment-american-fertilizer-manufacturing-strengthen",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Trump Administration Announces Major Investment in ...",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Trump Administration",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "medium",
     "score": 40,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "Relates to your goal: Acquire 20 new B2B customers in the United States within the (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:57:23.679Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it relates to your goal \"Acquire 20 new B2B customers in the United States within the\".",
     "suggested_action": "Research Trump Administration in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://usda.gov/about-usda/news/press-releases/2026/10/22/trump-administration-announces-major-investment-american-fertilizer-manufacturing-strengthen",
    "description": "# Trump Administration Announces Major Investment in American Fertilizer Manufacturing to Strengthen National Security and Support Farmers\nThe projects will support new and expanded manufacturing capacity for nitrogen, phosphorus, potassium, and sulfur fertilizers across the United States.\n\n- **AdvanSix – Virginia:** Selected for approximately $47.4 million in proposed USDA funding toward a $98.1 million project to modernize and expand an existing ammonia manufacturing facility in Hopewell, Virginia. The project is expected to produce approximately 84,000 tons of anhydrous ammonia annually.\n- ",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "usda.gov"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:24.461Z",
    "event_instance": "plant-american-fertilizer-manufacturing-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Trump Administration Announces Major Investment in ...",
   "summary": "# Trump Administration Announces Major Investment in American Fertilizer Manufacturing to Strengthen National Security and Support Farmers\nThe projects will support new and expanded manufacturing capacity for nitrogen, phosphorus, potassium, and sulfur fertilizers across the United States.\n\n- **AdvanSix – Virginia:** Selected for approximately $47.4 million in proposed USDA funding toward a $98.1 million project to modernize and expand an existing ammonia manufacturing facility in Hopewell, Virginia. The project is expected to produce approximately 84,000 tons of anhydrous ammonia annually.\n- ",
   "company_name": "Trump Administration",
   "company_domain": null
  }
 },
 {
  "id": "f500702f-ff3c-4da1-84a6-658e9b63a7d1",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|toyota|geographic_expansion|plant-york-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "toyota",
  "observed_at": "2026-12-09T13:57:09.629987Z",
  "occurred_at_basis": "source_reported",
  "lifecycle_status": "active",
  "source_url": "https://industryselect.com/blog/new-us-factories-announced-in-july-2026",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "New U.S. Manufacturing Operations Announced In July 2026",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Toyota",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "medium",
     "score": 40,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "Relates to your goal: Monitor competitors for pricing changes, product launches, n (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced on 2026-07-01: a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:57:23.679Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it relates to your goal \"Monitor competitors for pricing changes, product launches, n\".",
     "suggested_action": "Research Toyota in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": "2026-07-01",
    "source_url": "https://industryselect.com/blog/new-us-factories-announced-in-july-2026",
    "description": "## Automotive Manufacturing\n### Toyota Announces $3.6 Billion Expansion And 2,000 New Jobs At Its San Antonio Plant\n![NewPlants_Toyota-San-Antonio](https://www.industryselect.com/files/blog/NewPlants_Toyota-San-Antonio.jpg)\n\nToyota Motor North America announced on July 6 that it will [invest $3.6 billion to expand its San Antonio manufacturing campus](https://www.prnewswire.com/news-releases/toyota-announces-3-6b-expansion-2-000-new-jobs-at-its-san-antonio-plant-[redacted].html) with a second vehicle assembly line dedicated to the Tacoma truck.\n\n(PRNewswire / Toyota Newsroom)\n\n## Aerospace, Avi",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "industryselect.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 0
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:54.650Z",
    "event_instance": "plant-york-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "New U.S. Manufacturing Operations Announced In July 2026",
   "summary": "## Automotive Manufacturing\n### Toyota Announces $3.6 Billion Expansion And 2,000 New Jobs At Its San Antonio Plant\n![NewPlants_Toyota-San-Antonio](https://www.industryselect.com/files/blog/NewPlants_Toyota-San-Antonio.jpg)\n\nToyota Motor North America announced on July 6 that it will [invest $3.6 billion to expand its San Antonio manufacturing campus](https://www.prnewswire.com/news-releases/toyota-announces-3-6b-expansion-2-000-new-jobs-at-its-san-antonio-plant-[redacted].html) with a second vehicle assembly line dedicated to the Tacoma truck.\n\n(PRNewswire / Toyota Newsroom)\n\n## Aerospace, Avi",
   "company_name": "Toyota",
   "company_domain": null
  }
 },
 {
  "id": "60f102fd-a596-4fb9-9693-d985906914d3",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|jabil|geographic_expansion|plant-marshall-county-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "jabil",
  "observed_at": "2026-12-09T13:57:09.987924Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://governorreeves.ms.gov/jabil-to-open-manufacturing-facility-in-marshall-county",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Jabil to Open Manufacturing Facility in Marshall County",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Jabil",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "medium",
     "score": 40,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "Relates to your goal: Monitor competitors for pricing changes, product launches, n (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:54.650Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it relates to your goal \"Monitor competitors for pricing changes, product launches, n\".",
     "suggested_action": "Research Jabil in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://governorreeves.ms.gov/jabil-to-open-manufacturing-facility-in-marshall-county",
    "description": "# Jabil to Open Manufacturing Facility in Marshall County\n**JACKSON, Miss**. – [Jabil](https://us.list-manage.com/8wr8WmXg9rj?e=62233a47c5&c2id=6e7f74a3494359a600b2bfaf48e1b01b), a global engineering, supply chain and manufacturing solutions provider, plans to open a new production facility in Marshall County.",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "governorreeves.ms.gov"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:54.650Z",
    "event_instance": "plant-marshall-county-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Jabil to Open Manufacturing Facility in Marshall County",
   "summary": "# Jabil to Open Manufacturing Facility in Marshall County\n**JACKSON, Miss**. – [Jabil](https://us.list-manage.com/8wr8WmXg9rj?e=62233a47c5&c2id=6e7f74a3494359a600b2bfaf48e1b01b), a global engineering, supply chain and manufacturing solutions provider, plans to open a new production facility in Marshall County.",
   "company_name": "Jabil",
   "company_domain": null
  }
 },
 {
  "id": "ca0fffb4-8887-4a63-8835-3aa049fd7590",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|future-form|geographic_expansion|distribution-center-cartersville-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "future-form",
  "observed_at": "2026-12-09T13:57:10.732136Z",
  "occurred_at_basis": "source_reported",
  "lifecycle_status": "active",
  "source_url": "https://cincinnati.com/press-release/story/159824/future-form-expands-to-the-southeast-with-new-facility-in-cartersville-georgia",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Future Form Expands to the Southeast with New Facility in Cartersville, Georgia",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Future Form",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "high",
     "score": 65,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "In your target geography: United States (+15)",
      "Relates to your goal: Acquire 20 new B2B customers in the United States within the (+10)",
      "Happened in the last two weeks (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced 2 days ago: a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:54.650Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it is in United States, where you sell, and it relates to your goal \"Acquire 20 new B2B customers in the United States within the\".",
     "suggested_action": "Research Future Form in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": "2026-12-08",
    "source_url": "https://cincinnati.com/press-release/story/159824/future-form-expands-to-the-southeast-with-new-facility-in-cartersville-georgia",
    "description": "### most recent stories\nCARTERSVILLE, GA, UNITED STATES, December 8, 2026 / [EINPresswire.com](https://www.einpresswire.com/)/ — Future Form, an advanced manufacturer of mission-critical infrastructure for data centers, today announced that it is expanding its operations with 52,989 square feet of warehouse and distribution space at 14 Hillview Ave., Suite 200, in Cartersville, Georgia.",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "cincinnati.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:54.650Z",
    "event_instance": "distribution-center-cartersville-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Future Form Expands to the Southeast with New Facility in Cartersville, Georgia",
   "summary": "### most recent stories\nCARTERSVILLE, GA, UNITED STATES, December 8, 2026 / [EINPresswire.com](https://www.einpresswire.com/)/ — Future Form, an advanced manufacturer of mission-critical infrastructure for data centers, today announced that it is expanding its operations with 52,989 square feet of warehouse and distribution space at 14 Hillview Ave., Suite 200, in Cartersville, Georgia.",
   "company_name": "Future Form",
   "company_domain": null
  }
 },
 {
  "id": "f2ddd1b8-faf2-4857-b636-fff99bc02019",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|group|geographic_expansion|distribution-center-georgia-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "group",
  "observed_at": "2026-12-09T13:57:11.114735Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://ajot.com/news/stow-group-opens-first-u.s-manufacturing-plant-in-georgia-expanding-north-american-presence",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "stow Group opens first U.S. manufacturing plant in Georgia, expanding North American presence",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Group",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "medium",
     "score": 55,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "In your target geography: United States (+15)",
      "Relates to your goal: Acquire 20 new B2B customers in the United States within the (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:54.650Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it is in United States, where you sell, and it relates to your goal \"Acquire 20 new B2B customers in the United States within the\".",
     "suggested_action": "Research Group in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://ajot.com/news/stow-group-opens-first-u.s-manufacturing-plant-in-georgia-expanding-north-american-presence",
    "description": "# stow Group opens first U.S. manufacturing plant in Georgia, expanding North American presence\nstow's move into the United States is backed by the group's major shareholder, Blackstone, since 2018, supporting the group's development from a European racking manufacturer into an international storage and warehouse automation business — including the build-out of its automation brand Movu Robotics, sustained investment in robotics and production technology, and now its entry into North America.",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "ajot.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:54.650Z",
    "event_instance": "distribution-center-georgia-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "stow Group opens first U.S. manufacturing plant in Georgia, expanding North American presence",
   "summary": "# stow Group opens first U.S. manufacturing plant in Georgia, expanding North American presence\nstow's move into the United States is backed by the group's major shareholder, Blackstone, since 2018, supporting the group's development from a European racking manufacturer into an international storage and warehouse automation business — including the build-out of its automation brand Movu Robotics, sustained investment in robotics and production technology, and now its entry into North America.",
   "company_name": "Group",
   "company_domain": null
  }
 },
 {
  "id": "300bc7b0-b7f7-4949-8119-ab923e516b29",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|energy|geographic_expansion|plant-september-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "energy",
  "observed_at": "2026-12-09T13:57:11.827742Z",
  "occurred_at_basis": "source_reported",
  "lifecycle_status": "active",
  "source_url": "https://industryselect.com/blog/new-us-factories-unveiled-in-september-2026",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "New U.S. Manufacturing Operations Announced in September 2026",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Energy",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "medium",
     "score": 40,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "Relates to your goal: Monitor competitors for pricing changes, product launches, n (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced on 2026-09-01: a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:54.650Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it relates to your goal \"Monitor competitors for pricing changes, product launches, n\".",
     "suggested_action": "Research Energy in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": "2026-09-01",
    "source_url": "https://industryselect.com/blog/new-us-factories-unveiled-in-september-2026",
    "description": "## Automotive, Appliances, And Consumer Products Manufacturing\n### [Pirelli Announces $1.2 Billion Expansion Of Rome, Georgia Tire Manufacturing Campus](https://georgia.org/press-releases/2026/pirelli-invest-12-billion-georgia-expansion)\nThe expansion of our Rome facility strengthens our ‘local for local’ strategy, increasing our manufacturing capacity in the U.S. while introducing the latest-generation technologies, such as the Cyber Tyre, and advanced robotics.\n\n## Electrical Infrastructure And Energy Manufacturing\n### [Hitachi Energy Announces $528 Million Mississippi Transformer Factory In",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "industryselect.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:54.650Z",
    "event_instance": "plant-september-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "New U.S. Manufacturing Operations Announced in September 2026",
   "summary": "## Automotive, Appliances, And Consumer Products Manufacturing\n### [Pirelli Announces $1.2 Billion Expansion Of Rome, Georgia Tire Manufacturing Campus](https://georgia.org/press-releases/2026/pirelli-invest-12-billion-georgia-expansion)\nThe expansion of our Rome facility strengthens our ‘local for local’ strategy, increasing our manufacturing capacity in the U.S. while introducing the latest-generation technologies, such as the Cyber Tyre, and advanced robotics.\n\n## Electrical Infrastructure And Energy Manufacturing\n### [Hitachi Energy Announces $528 Million Mississippi Transformer Factory In",
   "company_name": "Energy",
   "company_domain": null
  }
 },
 {
  "id": "80841c7b-d5cb-4ce2-9766-d265abb5a58c",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|myer-industries|geographic_expansion|plant-grand-bay-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "myer-industries",
  "observed_at": "2026-12-09T13:57:12.171506Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://imts.com/read/article-details.cfm?articleid=2414&type=1",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "12 New Manufacturing Investments This Week: July 20",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Myer Industries",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "medium",
     "score": 55,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "In your target geography: United States (+15)",
      "Relates to your goal: Monitor competitors for pricing changes, product launches, n (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:56:54.650Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it is in United States, where you sell, and it relates to your goal \"Monitor competitors for pricing changes, product launches, n\".",
     "suggested_action": "Research Myer Industries in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://imts.com/read/article-details.cfm?articleid=2414&type=1",
    "description": "When completed, the campus is expected to have the capacity to produce nearly 4.5 gigawatts of new advanced nuclear power, enough to power 3.3 million U.S. households. New Manufacturing, Production Facility Coming to Mobile County: Myer Industries LLC plans to invest $2.3 million to establish a new manufacturing headquarters and production facility in Grand Bay, Alabama, creating 24 jobs over the next four years. Composites Manufacturing: Cambium is expanding its U.S. manufacturing base with a 60,000-square-foot facility in Mooresville, North Carolina. This expansion will quadruple the domesti",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "imts.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:56:54.650Z",
    "event_instance": "plant-grand-bay-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "12 New Manufacturing Investments This Week: July 20",
   "summary": "When completed, the campus is expected to have the capacity to produce nearly 4.5 gigawatts of new advanced nuclear power, enough to power 3.3 million U.S. households. New Manufacturing, Production Facility Coming to Mobile County: Myer Industries LLC plans to invest $2.3 million to establish a new manufacturing headquarters and production facility in Grand Bay, Alabama, creating 24 jobs over the next four years. Composites Manufacturing: Cambium is expanding its U.S. manufacturing base with a 60,000-square-foot facility in Mooresville, North Carolina. This expansion will quadruple the domesti",
   "company_name": "Myer Industries",
   "company_domain": null
  }
 },
 {
  "id": "18bdd624-ee2a-4848-8d85-0bfdc8bc2a04",
  "workspace_id": "ws-hist",
  "dedupe_key": "company|mayville-engineering|geographic_expansion|plant-georgia-2026",
  "subject_type": "company",
  "signal_type": "geographic_expansion",
  "subject_key": "mayville-engineering",
  "observed_at": "2026-12-09T13:57:38.038503Z",
  "occurred_at_basis": "unknown",
  "lifecycle_status": "active",
  "source_url": "https://plantservices.com/industry-news/news/55409556/mayville-engineering-company-plans-metal-fabrication-manufacturing-facility-in-georgia",
  "evidence_rows": 1,
  "normalized_value": {
   "lisa": {
    "title": "Mayville Engineering Company plans metal fabrication manufacturing facility in Georgia",
    "schema": "lisa-v2.1",
    "company": {
     "name": "Mayville Engineering",
     "domain": null
    },
    "category": "expansion",
    "relevance": {
     "band": "medium",
     "score": 55,
     "reasons": [
      "Company expansion (+25)",
      "Matches your target industry: Manufacturing (+20)",
      "In your target geography: United States (+15)",
      "Relates to your goal: Acquire 20 new B2B customers in the United States within the (+10)",
      "Only one independent source (−15)"
     ],
     "why_now": "Announced recently (the source gives no date): a new site means new suppliers, equipment and hiring decisions are being made now.",
     "computed_at": "2026-12-09T13:57:23.679Z",
     "excluded_by": null,
     "why_it_matters": "Relevant because it is in Manufacturing, an industry you sell to, and it is in United States, where you sell, and it relates to your goal \"Acquire 20 new B2B customers in the United States within the\".",
     "suggested_action": "Research Mayville Engineering in Leads to see whether they fit your ICP (approval required before any spend)."
    },
    "event_date": null,
    "source_url": "https://plantservices.com/industry-news/news/55409556/mayville-engineering-company-plans-metal-fabrication-manufacturing-facility-in-georgia",
    "description": "# Mayville Engineering Company plans metal fabrication manufacturing facility in Georgia\n## Manufacturers investing in Georgia\nThe project will be the Belgium-based company’s first factory in the United States.",
    "source_type": "news",
    "verification": {
     "level": "single_source",
     "sources": [
      "plantservices.com"
     ],
     "retracted": false,
     "confidence": "low",
     "column_status": "unverified",
     "contradictions": [],
     "independent_sources": 1
    },
    "watch_origin": "icp",
    "discovered_at": "2026-12-09T13:57:23.679Z",
    "event_instance": "plant-georgia-2026",
    "collection_method": "lisa_v2_on_demand"
   },
   "title": "Mayville Engineering Company plans metal fabrication manufacturing facility in Georgia",
   "summary": "# Mayville Engineering Company plans metal fabrication manufacturing facility in Georgia\n## Manufacturers investing in Georgia\nThe project will be the Belgium-based company’s first factory in the United States.",
   "company_name": "Mayville Engineering",
   "company_domain": null
  }
 }
] as const;

export const HIST_HITS: SearchHit[] = [
 {
  "url": "https://www.deere.com/en-us/john-deere-news/two-new-us-facilities",
  "title": "Two New US Facilities",
  "description": null,
  "published_at": "2026-01-29",
  "kind": "news"
 },
 {
  "url": "https://www.ttnews.com/articles/dtna-new-truck-plant-2029",
  "title": "DTNA to open new U.S. truck manufacturing plant in 2029",
  "description": "# DTNA to open new U.S. truck manufacturing plant in 2029\n## Construction to start by end of 2026 on what will be the OEM's largest U.S. facility\n### Key Takeaways:![Toggle View of Key Takeaways](https://www.ttnews.com/sites/default/files/2025-09/expand.png)\n- Daimler Truck North America said Aug. 6 it plans a new U.S. truck plant, with construction starting by year-end 2026 and operations beginning in 2029.\n\nDaimler Truck North America plans to build an additional truck manufacturing plant in the United States that is expected to begin operations in 2029, the company said Aug. 6, citing [grow",
  "published_at": "2026-08-07",
  "kind": "news"
 },
 {
  "url": "https://www.moderntiredealer.com/suppliers/news/55393315/kenda-martin-wheel-opens-new-ohio-manufacturing-facility",
  "title": "Kenda's Martin Wheel Opens New Ohio Manufacturing Facility",
  "description": null,
  "published_at": "2026-07-23",
  "kind": "news"
 },
 {
  "url": "https://www.manufacturingdive.com/news/siemens-diageo-oxbo-open-us-facilities-in-april/818823/",
  "title": "Siemens, Diageo, Oxbo and others open US facilities in April",
  "description": null,
  "published_at": "2026-04-30",
  "kind": "news"
 },
 {
  "url": "https://talkbusiness.net/2026/07/oobotic-to-open-facility-in-melbourne/",
  "title": "Oobotic to open facility in Melbourne",
  "description": "Oobotic to open facility in Melbourne. .",
  "published_at": "2026-07-06",
  "kind": "news"
 },
 {
  "url": "https://www.industryselect.com/blog/new-us-factories-announced-in-july-2026/",
  "title": "New U.S. Manufacturing Operations Announced In July 2026",
  "description": "## Automotive Manufacturing\n### Toyota Announces $3.6 Billion Expansion And 2,000 New Jobs At Its San Antonio Plant\n![NewPlants_Toyota-San-Antonio](https://www.industryselect.com/files/blog/NewPlants_Toyota-San-Antonio.jpg)\n\nToyota Motor North America announced on July 6 that it will [invest $3.6 billion to expand its San Antonio manufacturing campus](https://www.prnewswire.com/news-releases/toyota-announces-3-6b-expansion-2-000-new-jobs-at-its-san-antonio-plant-[redacted].html) with a second vehicle assembly line dedicated to the Tacoma truck.\n\n(PRNewswire / Toyota Newsroom)\n\n## Aerospace, Avi",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.facebook.com/gordongazette/posts/stow-celebrates-opening-of-gordon-county-plant-manufacturers-first-facility-in-t/1583533703789355/",
  "title": "STOW CELEBRATES OPENING OF GORDON COUNTY PLANT; MANUFACTURER'S FIRST FACILITY IN THE UNITED STATES",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.deere.com/en-us/john-deere-news/two-new-us-facilities",
  "title": "John Deere Announces Major Expansion with Two New U.S. Facilities Coming",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.facebook.com/AustinPowderCompany/videos/red-diamond-austin-powders-flagship-manufacturing-site-for-the-united-states-and/1484508843457803/",
  "title": "Austin Powder Invests $20M in Helix Booster at Red Diamond, Ohio",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.plantservices.com/industry-news/news/55409556/mayville-engineering-company-plans-metal-fabrication-manufacturing-facility-in-georgia",
  "title": "Mayville Engineering Company plans metal fabrication manufacturing facility in Georgia",
  "description": "# Mayville Engineering Company plans metal fabrication manufacturing facility in Georgia\n## Manufacturers investing in Georgia\nThe project will be the Belgium-based company’s first factory in the United States.",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.governor.ny.gov/news/governor-hochul-announces-warehouse-opening-ahead-holidays-feedmore-wnys-new-115-million",
  "title": "Governor Hochul Announces Warehouse Opening Ahead of the Holidays at FeedMore WNY's New $115 Million Regional Headquarte",
  "description": null,
  "published_at": "2026-11-18",
  "kind": "news"
 },
 {
  "url": "https://www.nestleusa.com/media/pressreleases/largest-distribution-center-arvin",
  "title": "Nestlé USA Opens Its Largest and Most Technologically Advanced Distribution Center in Arvin, California",
  "description": null,
  "published_at": "2026-06-10",
  "kind": "news"
 },
 {
  "url": "https://www.supplychaindive.com/news/la-z-boy-plans-23m-missouri-manufacturing-expansion-distribution-center/829366/",
  "title": "La-Z-Boy plans $23M Missouri manufacturing expansion, distribution center",
  "description": null,
  "published_at": "2026-09-08",
  "kind": "news"
 },
 {
  "url": "https://berksweekly.com/news/business/east-penn-manufacturing-opens-930000-square-foot-distribution-center-in-maidencreek-township/",
  "title": "East Penn Manufacturing opens 930,000-square-foot distribution center in Maidencreek Township",
  "description": null,
  "published_at": "2026-04-10",
  "kind": "news"
 },
 {
  "url": "https://www.linklogistics.com/news-insights/industry-expertise/how-data-center-construction-is-driving-warehouse-demand-across-the-u.s/",
  "title": "How Data Center Construction Is Driving Warehouse Demand Across the U.S.",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.instagram.com/reel/DXxJc3MBEsJ/",
  "title": "We recently held an Open House for our new 380000 sq ft distribution center in NC! Allows us to expand not only warehous",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.facebook.com/albanybusinessreview/posts/distributor-opens-new-20m-warehouse-in-queensbury-see-the-full-article-below-%EF%B8%8F/1567766185359629/",
  "title": "Distributor opens new $20M warehouse in Queensbury >> See the full article below ⬇️",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://en.wikipedia.org/wiki/Distribution_center",
  "title": "Distribution center",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.nipponexpress.com/us/en/service/solutions/warehouse/",
  "title": "Warehouse & Distribution | NX Group - United States",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.jnj.com/media-center/press-releases/johnson-johnson-expands-u-s-footprint-with-more-than-1-billion-investment-in-next-generation-cell-therapy-manufacturing-facility-in-pennsylvania",
  "title": "Johnson & Johnson Expands U.S. Footprint with more than $1 Billion Investment in Next Generation Cell Therapy Manufactur",
  "description": "# Johnson & Johnson Expands U.S. Footprint with more than $1 Billion Investment in Next Generation Cell Therapy Manufacturing Facility in Pennsylvania\n## • _Advanced manufacturing site will utilize cutting‑edge cell therapy technologies to help deliver the company’s portfolio of transformational medicines_  • _Facility will boost Pennsylvania’s economy by creating more than 4,000 construction jobs and 500 biomanufacturing jobs, while further strengthening the Company’s annual $10 billion economic impact across the state_  • _Investment is part of Company’s $55 billion U.S. investment by early ",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.usda.gov/about-usda/news/press-releases/2026/10/22/trump-administration-announces-major-investment-american-fertilizer-manufacturing-strengthen",
  "title": "Trump Administration Announces Major Investment in American Fertilizer Manufacturing to Strengthen National Security and",
  "description": "# Trump Administration Announces Major Investment in American Fertilizer Manufacturing to Strengthen National Security and Support Farmers\nThe projects will support new and expanded manufacturing capacity for nitrogen, phosphorus, potassium, and sulfur fertilizers across the United States.\n\n- **AdvanSix – Virginia:** Selected for approximately $47.4 million in proposed USDA funding toward a $98.1 million project to modernize and expand an existing ammonia manufacturing facility in Hopewell, Virginia. The project is expected to produce approximately 84,000 tons of anhydrous ammonia annually.\n- ",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://investors.nvent.com/press-releases/press-release-details/2026/nVent-Expands-Engineered-Buildings-Manufacturing-Capacity-with-New-U-S--Production-Facility/default.aspx",
  "title": "nVent Expands Engineered Buildings Manufacturing Capacity with New U.S. Production Facility",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.facebook.com/Jabil/posts/jabil-and-siemens-infrastructure-plan-to-open-a-new-manufacturing-site-at-the-cr/1510316071133396/",
  "title": "Jabil and Siemens Infrastructure plan to open a new manufacturing site at the Crosspointe ...",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.globalxetfs.com/articles/product-research/u-s-manufacturing-resurgence-boosts-opportunities-for-infrastructure-development",
  "title": "U.S. Manufacturing Resurgence Boosts Opportunities for Infrastructure Development",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://governor.maryland.gov/news/press-releases/governor-moore-celebrates-opening-samsung-biologics-first-us-manufacturing-facility-retaining-500",
  "title": "Governor Moore Celebrates Opening of Samsung Biologics' First U.S. ...",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://governor.ohio.gov/media/news-and-media/bayer-to-invest-2-2-billion-in-new-manufacturing-site-in-ohio",
  "title": "Bayer to Invest $2.2 Billion in New Manufacturing Site in Ohio",
  "description": "(COLUMBUS, Ohio)— Ohio Governor Mike DeWine joined Bayer and JobsOhio today to announce Bayer’s plans to invest $2.2 billion in a new pharmaceutical manufacturing site in New Albany, Ohio.",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.jnj.com/media-center/press-releases/johnson-johnson-expands-u-s-footprint-with-more-than-1-billion-investment-in-next-generation-cell-therapy-manufacturing-facility-in-pennsylvania",
  "title": "Johnson & Johnson Expands U.S. Footprint with more than $1 Billion ...",
  "description": "# Johnson & Johnson Expands U.S. Footprint with more than $1 Billion Investment in Next Generation Cell Therapy Manufacturing Facility in Pennsylvania\n## • _Advanced manufacturing site will utilize cutting‑edge cell therapy technologies to help deliver the company’s portfolio of transformational medicines_  • _Facility will boost Pennsylvania’s economy by creating more than 4,000 construction jobs and 500 biomanufacturing jobs, while further strengthening the Company’s annual $10 billion economic impact across the state_  • _Investment is part of Company’s $55 billion U.S. investment by early ",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://governorreeves.ms.gov/jabil-to-open-manufacturing-facility-in-marshall-county/",
  "title": "Jabil to Open Manufacturing Facility in Marshall County",
  "description": "# Jabil to Open Manufacturing Facility in Marshall County\n**JACKSON, Miss**. – [Jabil](https://us.list-manage.com/8wr8WmXg9rj?e=62233a47c5&c2id=6e7f74a3494359a600b2bfaf48e1b01b), a global engineering, supply chain and manufacturing solutions provider, plans to open a new production facility in Marshall County.",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.supplychainbrain.com/articles/43358-john-deere-to-open-pair-of-new-us-facilities-in-2026",
  "title": "John Deere to Open Pair of New U.S. Facilities in 2026",
  "description": null,
  "published_at": "2026-01-28",
  "kind": "news"
 },
 {
  "url": "https://www.industryselect.com/blog/new-us-factories-unveiled-in-september-2026/",
  "title": "New U.S. Manufacturing Operations Announced in September 2026",
  "description": "## Automotive, Appliances, And Consumer Products Manufacturing\n### [Pirelli Announces $1.2 Billion Expansion Of Rome, Georgia Tire Manufacturing Campus](https://georgia.org/press-releases/2026/pirelli-invest-12-billion-georgia-expansion)\nThe expansion of our Rome facility strengthens our ‘local for local’ strategy, increasing our manufacturing capacity in the U.S. while introducing the latest-generation technologies, such as the Cyber Tyre, and advanced robotics.\n\n## Electrical Infrastructure And Energy Manufacturing\n### [Hitachi Energy Announces $528 Million Mississippi Transformer Factory In",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.facebook.com/blockclubchi/posts/the-company-expects-its-new-distribution-center-to-open-by-late-2027-or-early-20/1565915648899241/",
  "title": "The company expects its new distribution center to open by late 2027 or early 2028 after it makes renovations to an empt",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.cincinnati.com/press-release/story/159824/future-form-expands-to-the-southeast-with-new-facility-in-cartersville-georgia/",
  "title": "Future Form Expands to the Southeast with New Facility in Cartersville, Georgia",
  "description": "### most recent stories\nCARTERSVILLE, GA, UNITED STATES, December 8, 2026 / [EINPresswire.com](https://www.einpresswire.com/)/ — Future Form, an advanced manufacturer of mission-critical infrastructure for data centers, today announced that it is expanding its operations with 52,989 square feet of warehouse and distribution space at 14 Hillview Ave., Suite 200, in Cartersville, Georgia.",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.ajot.com/news/stow-group-opens-first-u.s-manufacturing-plant-in-georgia-expanding-north-american-presence",
  "title": "stow Group opens first U.S. manufacturing plant in Georgia, expanding North American presence",
  "description": "# stow Group opens first U.S. manufacturing plant in Georgia, expanding North American presence\nstow's move into the United States is backed by the group's major shareholder, Blackstone, since 2018, supporting the group's development from a European racking manufacturer into an international storage and warehouse automation business — including the build-out of its automation brand Movu Robotics, sustained investment in robotics and production technology, and now its entry into North America.",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://framery.com/sijoittajat/en/tiedote/inside-information-framery-to-open-a-factory-in-the-united-states-logistics-center-converted-into-full-scale-manufacturing-operations/",
  "title": "Inside Information: Framery to open a factory in the United States: logistics center converted into full-scale manufacturing operations",
  "description": "The company's logistics center located in Zeeland, Michigan, will be converted into full-scale manufacturing operations during the second half of 2026.",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://investors.nvent.com/press-releases/press-release-details/2026/nVent-Expands-Engineered-Buildings-Manufacturing-Capacity-with-New-U-S--Production-Facility/default.aspx",
  "title": "nVent Expands Engineered Buildings Manufacturing Capacity with New ...",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.imts.com/read/article-details.cfm?articleid=2414&type=1",
  "title": "12 New Manufacturing Investments This Week: July 20",
  "description": "When completed, the campus is expected to have the capacity to produce nearly 4.5 gigawatts of new advanced nuclear power, enough to power 3.3 million U.S. households. New Manufacturing, Production Facility Coming to Mobile County: Myer Industries LLC plans to invest $2.3 million to establish a new manufacturing headquarters and production facility in Grand Bay, Alabama, creating 24 jobs over the next four years. Composites Manufacturing: Cambium is expanding its U.S. manufacturing base with a 60,000-square-foot facility in Mooresville, North Carolina. This expansion will quadruple the domesti",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://nvidianews.nvidia.com/news/nvidia-and-partners-expand-us-manufacturing-create-jobs-and-invest-in-american-workers",
  "title": "NVIDIA and Partners Expand US Manufacturing, Create Jobs and ...",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.globalxetfs.com/articles/product-research/u-s-manufacturing-resurgence-boosts-opportunities-for-infrastructure-development",
  "title": "U.S. Manufacturing Resurgence Boosts Opportunities for ...",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.bayer.com/media/en-us/bayer-to-invest-2-billion-us-dollars-in-a-new-manufacturing-site-in-the-united-states/",
  "title": "Bayer to invest 2.2 billion U.S. dollars in a new manufacturing site in the ...",
  "description": "Company plans to build state-of-the-art site in New Albany, Ohio, U.S., to serve patients in the U.S. as well as globally / Bayer expects to create around ...",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.facebook.com/wsoctv/posts/the-company-plans-to-build-its-first-us-manufacturing-plant-in-york-county/1505892574911000/",
  "title": "The company plans to build its first U.S. manufacturing plant in York County.",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://investor.fastenal.com/news/news-details/2026/Fastenal-to-Break-Ground-on-New-Southeast-U-S--Distribution-Facility/default.aspx",
  "title": "Fastenal to Break Ground on New Southeast U.S. Distribution Facility",
  "description": "Slated to open in spring 2027, the new facility will be significantly larger than Fastenal's current 252,000 square-foot regional distribution center in Atlanta ...",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.facebook.com/thekcscene/posts/wagner-logistics-is-opening-a-new-warehouse-and-manufacturing-support-operation-/1107733642224563/",
  "title": "Wagner Logistics is opening a new warehouse and manufacturing support operation in Liberty, and the company says it will",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.morningsentinel.com/news/continental-breaks-ground-on-automated-warehouse-4983e1c4",
  "title": "Continental breaks ground on automated warehouse - Morning Sentinel",
  "description": "Continental Tire has broken ground on a $76 million automated warehouse in Mount Vernon, by late 2027. Construction is now under way, with operations ...",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.usda.gov/about-usda/news/press-releases/2026/10/22/trump-administration-announces-major-investment-american-fertilizer-manufacturing-strengthen",
  "title": "Trump Administration Announces Major Investment in ...",
  "description": "# Trump Administration Announces Major Investment in American Fertilizer Manufacturing to Strengthen National Security and Support Farmers\nThe projects will support new and expanded manufacturing capacity for nitrogen, phosphorus, potassium, and sulfur fertilizers across the United States.\n\n- **AdvanSix – Virginia:** Selected for approximately $47.4 million in proposed USDA funding toward a $98.1 million project to modernize and expand an existing ammonia manufacturing facility in Hopewell, Virginia. The project is expected to produce approximately 84,000 tons of anhydrous ammonia annually.\n- ",
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://investors.nvent.com/press-releases/press-release-details/2026/nVent-Expands-Engineered-Buildings-Manufacturing-Capacity-with-New-U-S--Production-Facility/default.aspx",
  "title": "Press Release Details",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://media.defense.gov/2026/May/11/2003928909/-1/-1/1/NAVY%20SHIPBUILDING%20PLAN%20MAY%202026.PDF",
  "title": "U.S. Navy Shipbuilding Plan",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.google.com/goto?url=CAEShgEBxCJF19XuAlSj0R78atjCgQFyo_ffwAhWD3k15PT3wuTPjrWYMGPKnUBvwANSIEEpIEqvhMKlak4YVXBe05OnRZcFnhJ9BSFTAPtYQAjc62FlFKF4ZR5Lmz3AkQSYrYMIQDg_FhKf0C5czfKbW7hlCKsZinK_DTRO7yRuf7Vj_ilUfy6bsQ&gsessionid=qBBjE1iRRKkLKYe2mTTT7JfKZyzd8wVwTvmUB1Edhmr8QM08f5OZfA",
  "title": "Trump Administration Science & Technology Highlights",
  "description": null,
  "published_at": null,
  "kind": "web"
 },
 {
  "url": "https://www.google.com/goto?url=CAESyQEBxCJF10_8lfkyie8oSSQIxJbb4pAbaaHTOw-WpH0oV01DKOk2uCK2GZlW-Pi8Pc1-nc5Gk-8OQR40KCHOtiRarAyifGTQtxsJ2DR4KtXHkHRgIt5Vy3MUQryaURxHgfoGbOaWWVkyynn2dhLEKskoWqOigFFAT4QZTT6M5cLcqKv3lIBpuIjPunZh5H1eekrGsRPunmLqHzeOJV-NCntODS1Ber38le5EOQ97jrwdjojQrjYuy-32iJzVSPO10uTzG2Ys",
  "title": "Manufacturing investment isn't just about buildings—it's ...",
  "description": null,
  "published_at": null,
  "kind": "web"
 }
];

export const HIST_FUNNEL = [
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.deere.com/en-us/john-deere-news/two-new-us-facilities",
  "title": "Two New US Facilities",
  "date": "2026-01-29",
  "v21_company": null,
  "v21_outcome": "not_an_event"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.ttnews.com/articles/dtna-new-truck-plant-2029",
  "title": "DTNA to open new U.S. truck manufacturing plant in 2029",
  "date": "2026-08-07",
  "v21_company": "DTNA",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.moderntiredealer.com/suppliers/news/55393315/kenda-martin-wheel-opens-new-ohio-manufacturing-facility",
  "title": "Kenda's Martin Wheel Opens New Ohio Manufacturing Facility",
  "date": "2026-07-23",
  "v21_company": null,
  "v21_outcome": "below_significance"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.manufacturingdive.com/news/siemens-diageo-oxbo-open-us-facilities-in-april/818823/",
  "title": "Siemens, Diageo, Oxbo and others open US facilities in April",
  "date": "2026-04-30",
  "v21_company": "April Oxbo",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://talkbusiness.net/2026/07/oobotic-to-open-facility-in-melbourne/",
  "title": "Oobotic to open facility in Melbourne",
  "date": "2026-07-06",
  "v21_company": "Oobotic",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.industryselect.com/blog/new-us-factories-announced-in-july-2026/",
  "title": "New U.S. Manufacturing Operations Announced In July 2026",
  "date": null,
  "v21_company": "Toyota",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.facebook.com/gordongazette/posts/stow-celebrates-opening-of-gordon-county-plant-manufacturers-first-facility-in-t/1583533703789355/",
  "title": "STOW CELEBRATES OPENING OF GORDON COUNTY PLANT; MANUFACTURER'S FIRST FACILITY IN THE UNITED STATES",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.deere.com/en-us/john-deere-news/two-new-us-facilities",
  "title": "John Deere Announces Major Expansion with Two New U.S. Facilities Coming",
  "date": null,
  "v21_company": null,
  "v21_outcome": "not_an_event"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.facebook.com/AustinPowderCompany/videos/red-diamond-austin-powders-flagship-manufacturing-site-for-the-united-states-and/1484508843457803/",
  "title": "Austin Powder Invests $20M in Helix Booster at Red Diamond, Ohio",
  "date": null,
  "v21_company": null,
  "v21_outcome": "not_an_event"
 },
 {
  "run": "476cf54a",
  "qi": 0,
  "url": "https://www.plantservices.com/industry-news/news/55409556/mayville-engineering-company-plans-metal-fabrication-manufacturing-facility-in-georgia",
  "title": "Mayville Engineering Company plans metal fabrication manufacturing facility in Georgia",
  "date": null,
  "v21_company": "Mayville Engineering",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://www.deere.com/en-us/john-deere-news/two-new-us-facilities",
  "title": "Two New US Facilities",
  "date": "2026-01-29",
  "v21_company": "John Deere",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://www.governor.ny.gov/news/governor-hochul-announces-warehouse-opening-ahead-holidays-feedmore-wnys-new-115-million",
  "title": "Governor Hochul Announces Warehouse Opening Ahead of the Holidays at FeedMore WNY's New $115 Million Regional Headquarte",
  "date": "2026-11-18",
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://www.nestleusa.com/media/pressreleases/largest-distribution-center-arvin",
  "title": "Nestlé USA Opens Its Largest and Most Technologically Advanced Distribution Center in Arvin, California",
  "date": "2026-06-10",
  "v21_company": "USA",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://www.supplychaindive.com/news/la-z-boy-plans-23m-missouri-manufacturing-expansion-distribution-center/829366/",
  "title": "La-Z-Boy plans $23M Missouri manufacturing expansion, distribution center",
  "date": "2026-09-08",
  "v21_company": null,
  "v21_outcome": "below_significance"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://berksweekly.com/news/business/east-penn-manufacturing-opens-930000-square-foot-distribution-center-in-maidencreek-township/",
  "title": "East Penn Manufacturing opens 930,000-square-foot distribution center in Maidencreek Township",
  "date": "2026-04-10",
  "v21_company": "East Penn Manufacturing",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://www.linklogistics.com/news-insights/industry-expertise/how-data-center-construction-is-driving-warehouse-demand-across-the-u.s/",
  "title": "How Data Center Construction Is Driving Warehouse Demand Across the U.S.",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://www.instagram.com/reel/DXxJc3MBEsJ/",
  "title": "We recently held an Open House for our new 380000 sq ft distribution center in NC! Allows us to expand not only warehous",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://www.facebook.com/albanybusinessreview/posts/distributor-opens-new-20m-warehouse-in-queensbury-see-the-full-article-below-%EF%B8%8F/1567766185359629/",
  "title": "Distributor opens new $20M warehouse in Queensbury >> See the full article below ⬇️",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://en.wikipedia.org/wiki/Distribution_center",
  "title": "Distribution center",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 1,
  "url": "https://www.nipponexpress.com/us/en/service/solutions/warehouse/",
  "title": "Warehouse & Distribution | NX Group - United States",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 2,
  "url": "https://www.jnj.com/media-center/press-releases/johnson-johnson-expands-u-s-footprint-with-more-than-1-billion-investment-in-next-generation-cell-therapy-manufacturing-facility-in-pennsylvania",
  "title": "Johnson & Johnson Expands U.S. Footprint with more than $1 Billion Investment in Next Generation Cell Therapy Manufactur",
  "date": null,
  "v21_company": "Johnson & Johnson",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 2,
  "url": "https://www.usda.gov/about-usda/news/press-releases/2026/10/22/trump-administration-announces-major-investment-american-fertilizer-manufacturing-strengthen",
  "title": "Trump Administration Announces Major Investment in American Fertilizer Manufacturing to Strengthen National Security and",
  "date": null,
  "v21_company": "Trump Administration",
  "v21_outcome": "observation"
 },
 {
  "run": "476cf54a",
  "qi": 2,
  "url": "https://investors.nvent.com/press-releases/press-release-details/2026/nVent-Expands-Engineered-Buildings-Manufacturing-Capacity-with-New-U-S--Production-Facility/default.aspx",
  "title": "nVent Expands Engineered Buildings Manufacturing Capacity with New U.S. Production Facility",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 2,
  "url": "https://www.facebook.com/Jabil/posts/jabil-and-siemens-infrastructure-plan-to-open-a-new-manufacturing-site-at-the-cr/1510316071133396/",
  "title": "Jabil and Siemens Infrastructure plan to open a new manufacturing site at the Crosspointe ...",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "476cf54a",
  "qi": 2,
  "url": "https://www.globalxetfs.com/articles/product-research/u-s-manufacturing-resurgence-boosts-opportunities-for-infrastructure-development",
  "title": "U.S. Manufacturing Resurgence Boosts Opportunities for Infrastructure Development",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://www.deere.com/en-us/john-deere-news/two-new-us-facilities",
  "title": "Two New US Facilities",
  "date": "2026-01-29",
  "v21_company": null,
  "v21_outcome": "not_an_event"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://www.moderntiredealer.com/suppliers/news/55393315/kenda-martin-wheel-opens-new-ohio-manufacturing-facility",
  "title": "Kenda's Martin Wheel Opens New Ohio Manufacturing Facility",
  "date": "2026-07-23",
  "v21_company": null,
  "v21_outcome": "below_significance"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://www.manufacturingdive.com/news/siemens-diageo-oxbo-open-us-facilities-in-april/818823/",
  "title": "Siemens, Diageo, Oxbo and others open US facilities in April",
  "date": "2026-04-30",
  "v21_company": "April Oxbo",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://www.ttnews.com/articles/dtna-new-truck-plant-2029",
  "title": "DTNA to open new U.S. truck manufacturing plant in 2029",
  "date": "2026-08-07",
  "v21_company": "DTNA",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://talkbusiness.net/2026/07/oobotic-to-open-facility-in-melbourne/",
  "title": "Oobotic to open facility in Melbourne",
  "date": "2026-07-06",
  "v21_company": "Oobotic",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://governor.maryland.gov/news/press-releases/governor-moore-celebrates-opening-samsung-biologics-first-us-manufacturing-facility-retaining-500",
  "title": "Governor Moore Celebrates Opening of Samsung Biologics' First U.S. ...",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://governor.ohio.gov/media/news-and-media/bayer-to-invest-2-2-billion-in-new-manufacturing-site-in-ohio",
  "title": "Bayer to Invest $2.2 Billion in New Manufacturing Site in Ohio",
  "date": null,
  "v21_company": "Bayer",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://www.jnj.com/media-center/press-releases/johnson-johnson-expands-u-s-footprint-with-more-than-1-billion-investment-in-next-generation-cell-therapy-manufacturing-facility-in-pennsylvania",
  "title": "Johnson & Johnson Expands U.S. Footprint with more than $1 Billion ...",
  "date": null,
  "v21_company": "Johnson & Johnson",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://www.industryselect.com/blog/new-us-factories-announced-in-july-2026/",
  "title": "New U.S. Manufacturing Operations Announced In July 2026",
  "date": null,
  "v21_company": "Toyota",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 0,
  "url": "https://governorreeves.ms.gov/jabil-to-open-manufacturing-facility-in-marshall-county/",
  "title": "Jabil to Open Manufacturing Facility in Marshall County",
  "date": null,
  "v21_company": "Jabil",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://www.deere.com/en-us/john-deere-news/two-new-us-facilities",
  "title": "Two New US Facilities",
  "date": "2026-01-29",
  "v21_company": "John Deere",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://www.governor.ny.gov/news/governor-hochul-announces-warehouse-opening-ahead-holidays-feedmore-wnys-new-115-million",
  "title": "Governor Hochul Announces Warehouse Opening Ahead of the Holidays at FeedMore WNY's New $115 Million Regional Headquarte",
  "date": "2026-11-18",
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://www.supplychaindive.com/news/la-z-boy-plans-23m-missouri-manufacturing-expansion-distribution-center/829366/",
  "title": "La-Z-Boy plans $23M Missouri manufacturing expansion, distribution center",
  "date": "2026-09-08",
  "v21_company": null,
  "v21_outcome": "below_significance"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://berksweekly.com/news/business/east-penn-manufacturing-opens-930000-square-foot-distribution-center-in-maidencreek-township/",
  "title": "East Penn Manufacturing opens 930,000-square-foot distribution center in Maidencreek Township",
  "date": "2026-04-10",
  "v21_company": "East Penn Manufacturing",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://www.supplychainbrain.com/articles/43358-john-deere-to-open-pair-of-new-us-facilities-in-2026",
  "title": "John Deere to Open Pair of New U.S. Facilities in 2026",
  "date": "2026-01-28",
  "v21_company": null,
  "v21_outcome": "not_an_event"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://www.industryselect.com/blog/new-us-factories-unveiled-in-september-2026/",
  "title": "New U.S. Manufacturing Operations Announced in September 2026",
  "date": null,
  "v21_company": "Technology",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://www.facebook.com/blockclubchi/posts/the-company-expects-its-new-distribution-center-to-open-by-late-2027-or-early-20/1565915648899241/",
  "title": "The company expects its new distribution center to open by late 2027 or early 2028 after it makes renovations to an empt",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://www.cincinnati.com/press-release/story/159824/future-form-expands-to-the-southeast-with-new-facility-in-cartersville-georgia/",
  "title": "Future Form Expands to the Southeast with New Facility in Cartersville, Georgia",
  "date": null,
  "v21_company": "Future Form",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://www.ajot.com/news/stow-group-opens-first-u.s-manufacturing-plant-in-georgia-expanding-north-american-presence",
  "title": "stow Group opens first U.S. manufacturing plant in Georgia, expanding North American presence",
  "date": null,
  "v21_company": "Group",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 1,
  "url": "https://framery.com/sijoittajat/en/tiedote/inside-information-framery-to-open-a-factory-in-the-united-states-logistics-center-converted-into-full-scale-manufacturing-operations/",
  "title": "Inside Information: Framery to open a factory in the United States: logistics center converted into full-scale manufactu",
  "date": null,
  "v21_company": "Framery",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 2,
  "url": "https://www.industryselect.com/blog/new-us-factories-unveiled-in-september-2026/",
  "title": "New U.S. Manufacturing Operations Announced in September 2026",
  "date": null,
  "v21_company": "Energy",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 2,
  "url": "https://investors.nvent.com/press-releases/press-release-details/2026/nVent-Expands-Engineered-Buildings-Manufacturing-Capacity-with-New-U-S--Production-Facility/default.aspx",
  "title": "nVent Expands Engineered Buildings Manufacturing Capacity with New ...",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "c6a59fb0",
  "qi": 2,
  "url": "https://www.imts.com/read/article-details.cfm?articleid=2414&type=1",
  "title": "12 New Manufacturing Investments This Week: July 20",
  "date": null,
  "v21_company": "Myer Industries",
  "v21_outcome": "observation"
 },
 {
  "run": "c6a59fb0",
  "qi": 2,
  "url": "https://nvidianews.nvidia.com/news/nvidia-and-partners-expand-us-manufacturing-create-jobs-and-invest-in-american-workers",
  "title": "NVIDIA and Partners Expand US Manufacturing, Create Jobs and ...",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "c6a59fb0",
  "qi": 2,
  "url": "https://www.globalxetfs.com/articles/product-research/u-s-manufacturing-resurgence-boosts-opportunities-for-infrastructure-development",
  "title": "U.S. Manufacturing Resurgence Boosts Opportunities for ...",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://www.deere.com/en-us/john-deere-news/two-new-us-facilities",
  "title": "Two New US Facilities",
  "date": "2026-01-29",
  "v21_company": null,
  "v21_outcome": "not_an_event"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://www.moderntiredealer.com/suppliers/news/55393315/kenda-martin-wheel-opens-new-ohio-manufacturing-facility",
  "title": "Kenda's Martin Wheel Opens New Ohio Manufacturing Facility",
  "date": "2026-07-23",
  "v21_company": null,
  "v21_outcome": "below_significance"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://www.manufacturingdive.com/news/siemens-diageo-oxbo-open-us-facilities-in-april/818823/",
  "title": "Siemens, Diageo, Oxbo and others open US facilities in April",
  "date": "2026-04-30",
  "v21_company": "April Oxbo",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://www.ttnews.com/articles/dtna-new-truck-plant-2029",
  "title": "DTNA to open new U.S. truck manufacturing plant in 2029",
  "date": "2026-08-07",
  "v21_company": "DTNA",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://talkbusiness.net/2026/07/oobotic-to-open-facility-in-melbourne/",
  "title": "Oobotic to open facility in Melbourne",
  "date": "2026-07-06",
  "v21_company": "Oobotic",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://governor.ohio.gov/media/news-and-media/bayer-to-invest-2-2-billion-in-new-manufacturing-site-in-ohio",
  "title": "Bayer to Invest $2.2 Billion in New Manufacturing Site in Ohio",
  "date": null,
  "v21_company": "Bayer",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://www.bayer.com/media/en-us/bayer-to-invest-2-billion-us-dollars-in-a-new-manufacturing-site-in-the-united-states/",
  "title": "Bayer to invest 2.2 billion U.S. dollars in a new manufacturing site in the ...",
  "date": null,
  "v21_company": "Bayer",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://governor.maryland.gov/news/press-releases/governor-moore-celebrates-opening-samsung-biologics-first-us-manufacturing-facility-retaining-500",
  "title": "Governor Moore Celebrates Opening of Samsung Biologics' First U.S. ...",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://www.facebook.com/wsoctv/posts/the-company-plans-to-build-its-first-us-manufacturing-plant-in-york-county/1505892574911000/",
  "title": "The company plans to build its first U.S. manufacturing plant in York County.",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "19f793a7",
  "qi": 0,
  "url": "https://www.jnj.com/media-center/press-releases/johnson-johnson-expands-u-s-footprint-with-more-than-1-billion-investment-in-next-generation-cell-therapy-manufacturing-facility-in-pennsylvania",
  "title": "Johnson & Johnson Expands U.S. Footprint with more than $1 Billion ...",
  "date": null,
  "v21_company": "Johnson & Johnson",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 1,
  "url": "https://www.industryselect.com/blog/new-us-factories-unveiled-in-september-2026/",
  "title": "New U.S. Manufacturing Operations Announced in September 2026",
  "date": null,
  "v21_company": "Technology",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 1,
  "url": "https://investor.fastenal.com/news/news-details/2026/Fastenal-to-Break-Ground-on-New-Southeast-U-S--Distribution-Facility/default.aspx",
  "title": "Fastenal to Break Ground on New Southeast U.S. Distribution Facility",
  "date": null,
  "v21_company": "Slated",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 1,
  "url": "https://www.facebook.com/thekcscene/posts/wagner-logistics-is-opening-a-new-warehouse-and-manufacturing-support-operation-/1107733642224563/",
  "title": "Wagner Logistics is opening a new warehouse and manufacturing support operation in Liberty, and the company says it will",
  "date": null,
  "v21_company": "Wagner Logistics",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 1,
  "url": "https://www.morningsentinel.com/news/continental-breaks-ground-on-automated-warehouse-4983e1c4",
  "title": "Continental breaks ground on automated warehouse - Morning Sentinel",
  "date": null,
  "v21_company": "Continental",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 1,
  "url": "https://framery.com/sijoittajat/en/tiedote/inside-information-framery-to-open-a-factory-in-the-united-states-logistics-center-converted-into-full-scale-manufacturing-operations/",
  "title": "Inside Information: Framery to open a factory in the United States: logistics center converted into full-scale manufactu",
  "date": null,
  "v21_company": "Framery",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 2,
  "url": "https://www.usda.gov/about-usda/news/press-releases/2026/10/22/trump-administration-announces-major-investment-american-fertilizer-manufacturing-strengthen",
  "title": "Trump Administration Announces Major Investment in ...",
  "date": null,
  "v21_company": "Trump Administration",
  "v21_outcome": "observation"
 },
 {
  "run": "19f793a7",
  "qi": 2,
  "url": "https://investors.nvent.com/press-releases/press-release-details/2026/nVent-Expands-Engineered-Buildings-Manufacturing-Capacity-with-New-U-S--Production-Facility/default.aspx",
  "title": "Press Release Details",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "19f793a7",
  "qi": 2,
  "url": "https://media.defense.gov/2026/May/11/2003928909/-1/-1/1/NAVY%20SHIPBUILDING%20PLAN%20MAY%202026.PDF",
  "title": "U.S. Navy Shipbuilding Plan",
  "date": null,
  "v21_company": null,
  "v21_outcome": "not_an_event"
 },
 {
  "run": "19f793a7",
  "qi": 2,
  "url": "https://www.google.com/goto?url=CAEShgEBxCJF19XuAlSj0R78atjCgQFyo_ffwAhWD3k15PT3wuTPjrWYMGPKnUBvwANSIEEpIEqvhMKlak4YVXBe05OnRZcFnhJ9BSFTAPtYQAjc62FlFKF4ZR5Lmz3AkQSYrYMIQDg_FhKf0C5czfKbW7hlCKsZinK_DTRO7yRuf7Vj_ilUfy6bsQ&gsessionid=qBBjE1iRRKkLKYe2mTTT7JfKZyzd8wVwTvmUB1Edhmr8QM08f5OZfA",
  "title": "Trump Administration Science & Technology Highlights",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 },
 {
  "run": "19f793a7",
  "qi": 2,
  "url": "https://www.google.com/goto?url=CAESyQEBxCJF10_8lfkyie8oSSQIxJbb4pAbaaHTOw-WpH0oV01DKOk2uCK2GZlW-Pi8Pc1-nc5Gk-8OQR40KCHOtiRarAyifGTQtxsJ2DR4KtXHkHRgIt5Vy3MUQryaURxHgfoGbOaWWVkyynn2dhLEKskoWqOigFFAT4QZTT6M5cLcqKv3lIBpuIjPunZh5H1eekrGsRPunmLqHzeOJV-NCntODS1Ber38le5EOQ97jrwdjojQrjYuy-32iJzVSPO10uTzG2Ys",
  "title": "Manufacturing investment isn't just about buildings—it's ...",
  "date": null,
  "v21_company": null,
  "v21_outcome": "no_company"
 }
];

export const HIST_RUNS = [
 {
  "run_key": "plan:1b465c0e-fe15-40eb-a799-b7f5f798ca02:ui_214b5ae92bb6474b98671765476cf54a",
  "status": "ok",
  "started_at": "2026-12-09 13:57:24.819495+00",
  "provider_calls": "3",
  "credits": "6",
  "model_usd": "0.0000",
  "error": "",
  "counts": {
   "new": 1,
   "cost": {
    "caps": {
     "max_usd": 1,
     "max_requests": 12
    },
    "refused": [],
    "model_usd": 0,
    "total_usd": 0.03,
    "job_results": 0,
    "provider_usd": 0.03,
    "firecrawl_credits": 6,
    "provider_requests": 3
   },
   "hits": 25,
   "events": 6,
   "credits": 6,
   "dropped": {
    "stale": 4,
    "no_company": 10,
    "not_an_event": 3,
    "below_significance": 2
   },
   "queries": [
    {
     "q": "manufacturing company opens new plant facility United States",
     "hits": 10,
     "category": "expansion"
    },
    {
     "q": "manufacturing new distribution center warehouse opening United States",
     "hits": 10,
     "category": "expansion"
    },
    {
     "q": "manufacturing expands production capacity new facility United States",
     "hits": 5,
     "category": "expansion"
    }
   ],
   "updated": 0,
   "verified": 0,
   "duplicate": 5,
   "job_results": 0,
   "observations": 10,
   "queries_sent": 3,
   "budget_refused": 0,
   "merged_sources": 0,
   "persist_failed": 0,
   "provider_errors": 0,
   "queries_planned": 3,
   "queries_completed": 3
  }
 },
 {
  "run_key": "plan:1b465c0e-fe15-40eb-a799-b7f5f798ca02:ui_1e1a612b0a4a4de2a5db4340c6a59fb0",
  "status": "ok",
  "started_at": "2026-12-09 13:56:57.565121+00",
  "provider_calls": "3",
  "credits": "6",
  "model_usd": "0.0000",
  "error": "",
  "counts": {
   "new": 6,
   "cost": {
    "caps": {
     "max_usd": 1,
     "max_requests": 12
    },
    "refused": [],
    "model_usd": 0,
    "total_usd": 0.03,
    "job_results": 0,
    "provider_usd": 0.03,
    "firecrawl_credits": 6,
    "provider_requests": 3
   },
   "hits": 25,
   "events": 12,
   "credits": 6,
   "dropped": {
    "stale": 3,
    "no_company": 6,
    "not_an_event": 2,
    "below_significance": 2
   },
   "queries": [
    {
     "q": "manufacturing company opens new plant facility United States",
     "hits": 10,
     "category": "expansion"
    },
    {
     "q": "manufacturing new distribution center warehouse opening United States",
     "hits": 10,
     "category": "expansion"
    },
    {
     "q": "manufacturing expands production capacity new facility United States",
     "hits": 5,
     "category": "expansion"
    }
   ],
   "updated": 0,
   "verified": 1,
   "duplicate": 6,
   "job_results": 0,
   "observations": 15,
   "queries_sent": 3,
   "budget_refused": 0,
   "merged_sources": 0,
   "persist_failed": 0,
   "provider_errors": 0,
   "queries_planned": 3,
   "queries_completed": 3
  }
 },
 {
  "run_key": "plan:1b465c0e-fe15-40eb-a799-b7f5f798ca02:ui_3893d6cb83fe4812abcd769d19f793a7",
  "status": "partial",
  "started_at": "2026-12-09 13:56:26.925881+00",
  "provider_calls": "3",
  "credits": "6",
  "model_usd": "0.0000",
  "error": "persist: sanitization_rejected",
  "counts": {
   "new": 10,
   "cost": {
    "caps": {
     "max_usd": 1,
     "max_requests": 12
    },
    "refused": [],
    "model_usd": 0,
    "total_usd": 0.03,
    "job_results": 0,
    "provider_usd": 0.03,
    "firecrawl_credits": 6,
    "provider_requests": 3
   },
   "hits": 20,
   "events": 11,
   "credits": 6,
   "dropped": {
    "stale": 1,
    "no_company": 5,
    "not_an_event": 2,
    "below_significance": 1
   },
   "queries": [
    {
     "q": "manufacturing company opens new plant facility United States",
     "hits": 10,
     "category": "expansion"
    },
    {
     "q": "manufacturing new distribution center warehouse opening United States",
     "hits": 5,
     "category": "expansion"
    },
    {
     "q": "manufacturing expands production capacity new facility United States",
     "hits": 5,
     "category": "expansion"
    }
   ],
   "updated": 0,
   "verified": 2,
   "duplicate": 0,
   "job_results": 0,
   "observations": 12,
   "queries_sent": 3,
   "budget_refused": 0,
   "merged_sources": 0,
   "persist_failed": 1,
   "provider_errors": 0,
   "queries_planned": 3,
   "queries_completed": 3
  }
 },
 {
  "run_key": "plan:c8f4249d-4395-4056-9433-5e2a28ce1b13:ui_4cbc012348be4bcd8ae2f384399a517d",
  "status": "empty",
  "started_at": "2026-12-03 22:45:08.287084+00",
  "provider_calls": "5",
  "credits": "10",
  "model_usd": "0.0000",
  "error": "",
  "counts": {
   "new": 0,
   "cost": {
    "caps": {
     "max_usd": 1,
     "max_requests": 12
    },
    "refused": [],
    "model_usd": 0,
    "total_usd": 0.05,
    "job_results": 0,
    "provider_usd": 0.05,
    "firecrawl_credits": 10,
    "provider_requests": 5
   },
   "hits": 25,
   "events": 0,
   "credits": 10,
   "dropped": {
    "no_company": 24,
    "below_significance": 1
   },
   "updated": 0,
   "verified": 0,
   "duplicate": 0,
   "job_results": 0,
   "observations": 0,
   "queries_sent": 5,
   "budget_refused": 0,
   "merged_sources": 0,
   "persist_failed": 0,
   "provider_errors": 0,
   "queries_planned": 5,
   "queries_completed": 5
  }
 }
];
