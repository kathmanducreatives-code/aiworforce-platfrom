// LEAD V2 REPLAY LAB — THE CLOCK A FIXTURE WAS RECORDED UNDER.
//
// Production grades evidence by its age against the real clock. A fixture's
// records do not get younger, so a replay that reads today's clock changes its
// answer on the day they pass the age limit: canary8 was recorded on 2026-10-04,
// and its records passed 90 days on 2027-01-02. A test file that replays such a
// fixture starts its clock at the recorded instant; time runs forward from there.

/** From here on, this test file's `Date` starts at `at`. Each file has its own globals. */
export function startClockAt(at: string): void {
  const RealDate = globalThis.Date;
  const shift = RealDate.parse(at) - RealDate.now();
  if (Number.isNaN(shift)) throw new Error(`not a recorded instant: ${at}`);
  const now = () => RealDate.now() + shift;
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, self) => Reflect.construct(target, args.length ? args : [now()], self),
    get: (target, key) => key === "now" ? now : Reflect.get(target, key),
  });
}
