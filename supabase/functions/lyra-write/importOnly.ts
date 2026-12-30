// Must stay the FIRST import of ./index.ts: modules run in import order, and run-agent reads the flag as it loads.
import { markRunAgentImported } from "../_shared/runAgentImported.ts";
markRunAgentImported();
