// Is `run-agent` being used as a library by another function in the same bundle?
//
// The worker says so with an environment variable. A hosted function cannot rely on that: if the variable were
// missing, run-agent would open its whole surface next to the narrow one. So the importing function sets a flag
// in memory, in a module that is evaluated before run-agent is.

const FLAG = Symbol.for("agentory.run-agent.imported");
type Marked = { [k: symbol]: unknown };

export const runAgentIsImported = (): boolean => (globalThis as unknown as Marked)[FLAG] === true;
export const markRunAgentImported = (): void => { (globalThis as unknown as Marked)[FLAG] = true; };
