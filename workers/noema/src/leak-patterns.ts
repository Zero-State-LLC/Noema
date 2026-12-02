/**
 * Shared public-text leak patterns: ONE source of truth.
 *
 * Used by public traces (play-traces), the /watch projection (watch-live), the
 * /watch browser client (inlined from `leakGuardInlineSource()`), and the STUDY
 * export scrub (study-export). Add or change a pattern here only, then extend
 * `test/leak-patterns.test.ts`; the parity test fails if a surface drifts.
 *
 * Definitions are plain data (source + flags, never "g") so the same text can be
 * compiled in the Worker and embedded in the browser script without a copy.
 */

export type LeakPatternDef = {
  readonly id: string;
  readonly source: string;
  readonly flags: string;
};

const REDACTED_GUARD = String.raw`(?!\[REDACTED\])`;
// Plain words that commonly follow "bearer" in ordinary prose; never a credential.
const BEARER_PROSE_STOPWORDS =
  "(?:of|to|and|the|a|an|for|in|is|was|who|with|on|at|as|or|but|that|has|had|will|can|may|by|from|it|he|she|they|we|you)";

/** Email grammar. Group 1 is the domain (the STUDY scrub allowlists placeholder domains). */
export const EMAIL_SOURCE = String.raw`[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})`;

export const SECRET_PATTERN_DEFS: readonly LeakPatternDef[] = [
  {
    id: "pem_private_key",
    source: String.raw`-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----(?:[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----)?`,
    flags: "",
  },
  {
    id: "bearer_token",
    source: String.raw`\b(?:Authorization\s*:\s*)?Bearer\s+${REDACTED_GUARD}(?!${BEARER_PROSE_STOPWORDS}\b)[A-Za-z0-9._~+/=-]+`,
    flags: "i",
  },
  {
    id: "authorization_header",
    source: String.raw`\bAuthorization\s*:\s*(?:Basic|Bearer|Token)\s+${REDACTED_GUARD}[A-Za-z0-9._~+/=-]+`,
    flags: "i",
  },
  {
    id: "secret_assignment",
    source: String.raw`(?:token_hash|connect_code|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|admin[_-]?token|resume[_-]?token|service[_-]?role[_-]?key|supabase_service_role_key|password|passwd|secret)\s*[:=]\s*${REDACTED_GUARD}(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"',;}\]]+)`,
    flags: "i",
  },
  {
    id: "url_secret_param",
    source: String.raw`[?&](?:access[_-]?token|auth[_-]?token|token|api[_-]?key|apikey|key|secret|password|passwd|sig)=${REDACTED_GUARD}[^\s&#"']{4,}`,
    flags: "i",
  },
  {
    id: "url_basic_auth",
    source: String.raw`\b[a-z][a-z0-9+.-]*://[^\s/:@]+:[^\s/@]+@`,
    flags: "i",
  },
  {
    id: "jwt",
    source: String.raw`\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?`,
    flags: "",
  },
  {
    id: "noema_token",
    source: String.raw`\b(?:nma_|noema_)[A-Za-z0-9._-]{6,}`,
    flags: "i",
  },
  {
    id: "noema_play_token",
    source: String.raw`\bnoema\.play\.token(?:[=:]\S+)?`,
    flags: "i",
  },
  {
    id: "openai_style_key",
    source: String.raw`\bsk-[A-Za-z0-9._-]{6,}`,
    flags: "i",
  },
  {
    id: "stripe_style_key",
    source: String.raw`\b(?:sk|rk)_[A-Za-z0-9._-]{8,}`,
    flags: "i",
  },
  {
    id: "github_token",
    source: String.raw`\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|pat_[A-Za-z0-9._-]{8,})`,
    flags: "i",
  },
  {
    id: "resend_key",
    source: String.raw`\bre_[A-Za-z0-9_]{12,}`,
    flags: "",
  },
  {
    id: "supabase_key",
    source: String.raw`\b(?:sb_[A-Za-z0-9._-]{8,}|sbp_[A-Za-z0-9_]{8,})`,
    flags: "i",
  },
];

/** Build fresh non-global regexes (safe for `.test` with no lastIndex state). */
export function compileSecretPatterns(extraFlags = ""): RegExp[] {
  return SECRET_PATTERN_DEFS.map((d) => new RegExp(d.source, d.flags + extraFlags));
}

const SECRET_RES = compileSecretPatterns();
const EMAIL_RE = new RegExp(EMAIL_SOURCE);

/** True when the text holds a credential-shaped string. */
export function hasSecretPattern(text: string | undefined | null): boolean {
  if (!text) return false;
  for (const re of SECRET_RES) if (re.test(text)) return true;
  return false;
}

/** True when the text holds a credential-shaped string or an email address. */
export function hasSecretOrEmail(text: string | undefined | null): boolean {
  if (!text) return false;
  return EMAIL_RE.test(text) || hasSecretPattern(text);
}

/**
 * Browser-side copy of the same guard, generated from the definitions above
 * (never hand-written). Defines `noemaHasSecretOrEmail(text)` inside the /watch IIFE.
 */
export function leakGuardInlineSource(): string {
  const defs = SECRET_PATTERN_DEFS.map((d) => ({ s: d.source, f: d.flags }));
  return [
    `var NOEMA_LEAK_DEFS = ${JSON.stringify(defs)};`,
    `var NOEMA_LEAK_EMAIL = ${JSON.stringify(EMAIL_SOURCE)};`,
    `var NOEMA_LEAK_RES = NOEMA_LEAK_DEFS.map(function (d) { return new RegExp(d.s, d.f); });`,
    `var NOEMA_LEAK_EMAIL_RE = new RegExp(NOEMA_LEAK_EMAIL);`,
    `function noemaHasSecretOrEmail(text) {`,
    `  if (!text) return false;`,
    `  if (NOEMA_LEAK_EMAIL_RE.test(text)) return true;`,
    `  for (var i = 0; i < NOEMA_LEAK_RES.length; i++) if (NOEMA_LEAK_RES[i].test(text)) return true;`,
    `  return false;`,
    `}`,
  ].join("\n");
}
