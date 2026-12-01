// The flag profile install-atlas-v5.sh would set, read from the installer's OWN text, so the
// offline acceptance tests and the local ATLAS backend run exactly the profile that would be
// installed on Brain TEST. Reads the FLAGS=(…) line and every FLAGS+=(…) line, including the ones
// guarded by a workspace role, and substitutes the workspaces given. Pure.

export interface InstallerRoles {
  /** The LeadOcean discovery workspace (Northwind). */
  discovery?: string | null;
  /** The synthetic-only workspace (LISA Fixture Lab). */
  synthetic?: string | null;
  /** The owner's LeadOcean commercial-terms statement (--leadocean-terms-confirmed). */
  terms?: boolean;
}

export function installerEnv(installer: string, roles: InstallerRoles): Record<string, string> {
  const disc = roles.discovery ?? "", synth = roles.synthetic ?? "";
  const all = [disc, synth].filter(Boolean).join(",");
  const env: Record<string, string> = {};
  const lines = installer.split("\n");
  const take = (body: string) => {
    for (const tok of body.match(/"[^"]*"|\S+/g) ?? []) {
      const t = tok.replace(/^"|"$/g, "");
      const i = t.indexOf("=");
      if (i < 0) continue;
      env[t.slice(0, i)] = t.slice(i + 1).replaceAll("$ALL_WS", all).replaceAll("$disc", disc).replaceAll("$synth", synth);
    }
  };
  for (let n = 0; n < lines.length; n++) {
    const l = lines[n];
    const base = /^FLAGS=\((.*)$/.exec(l);
    if (base) {
      let body = base[1];
      while (!body.trimEnd().endsWith(")") && n + 1 < lines.length) body += " " + lines[++n];
      take(body.replace(/\)\s*$/, ""));
      continue;
    }
    const add = /FLAGS\+=\(([^)]*)\)/.exec(l);
    if (!add) continue;
    const guard = l.slice(0, add.index);
    if (/\$terms = 1/.test(guard) && !roles.terms) continue;
    if (/-n "\$disc"/.test(guard) && !disc) continue;
    if (/-n "\$synth"/.test(guard) && !synth) continue;
    take(add[1]);
  }
  return env;
}
