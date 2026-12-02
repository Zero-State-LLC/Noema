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

/**
 * Maximum single-field length inspected by regex guards (checked before and
 * after NFKC normalization). Longer inputs fail closed so oversized payloads
 * stay O(1)-bounded and can never trigger ReDoS or hide secrets past a cap.
 */
export const MAX_LEAK_CHECK_LENGTH = 16_384;

/**
 * Invisible Unicode format/bidi/zero-width characters stripped before leak
 * matching so zero-width joiners, bidi overrides, soft hyphens, or BOMs cannot
 * split a token across a regex boundary.
 */
export const FORMAT_CHAR_SOURCE = String.raw`[\p{Cf}\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]+`;

// Exact canonical `[REDACTED]` placeholder guards. An attacker prefixing or
// embedding `[REDACTED]` next to real credential material (e.g.
// `Bearer [REDACTED]tok123`, `password=[REDACTED]hunter2`,
// `password="[REDACTED]hunter2"`, `?token=[REDACTED]abcd`) is still matched.
const REDACTED_TOKEN_GUARD = String.raw`(?!\[REDACTED\](?=$|[\s,;}\]"'&]|\.(?=$|\s)))`;
const REDACTED_ASSIGN_UNQUOTED_GUARD = String.raw`(?!\[REDACTED\](?=$|[\s"',;}\]]))`;
const REDACTED_URL_GUARD = String.raw`(?!\[REDACTED\](?=$|[\s&#"']))`;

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
    source: String.raw`\b(?:[Aa][Uu][Tt][Hh][Oo][Rr][Ii][Zz][Aa][Tt][Ii][Oo][Nn]\s*:\s*)?[Bb][Ee][Aa][Rr][Ee][Rr]\s+${REDACTED_TOKEN_GUARD}(?!${BEARER_PROSE_STOPWORDS}\b)(?:\[REDACTED\][A-Za-z0-9._~+/=-]+|(?=[A-Za-z0-9._~+/=-]*[0-9._~+/=-])[A-Za-z0-9._~+/=-]{2,}|(?=[A-Za-z]+[A-Z])(?=[A-Za-z]*[a-z])[A-Za-z]{8,}|[A-Z]{8,}|[A-Za-z0-9._~+/=-]{20,})`,
    flags: "",
  },
  {
    id: "authorization_header",
    source: String.raw`\bAuthorization\s*:\s*(?:Basic|Bearer|Token)\s+${REDACTED_TOKEN_GUARD}(?:\[REDACTED\][A-Za-z0-9._~+/=-]+|[A-Za-z0-9._~+/=-]+)`,
    flags: "i",
  },
  {
    id: "credential_header",
    source: String.raw`\b(?:X-API-Key|X-Auth-Token|X-Noema-Admin-Token|X-Supabase-Api-Key|Set-Cookie|Cookie)\s*:\s*${REDACTED_TOKEN_GUARD}(?:\[REDACTED\][^\s,;}\]"']+|[^\s,;}\]"']{4,})`,
    flags: "i",
  },
  {
    id: "secret_assignment",
    source: String.raw`\b(?:[A-Za-z0-9_]*_)?(?:token_hash|connect_code|api[_-]?key|apikey|auth[_-]?token|access[_-]?token|refresh[_-]?token|session[_-]?token|client[_-]?secret|admin[_-]?token|resume[_-]?token|bearer[_-]?token|signing[_-]?secret|token[_-]?signing[_-]?secret|webhook[_-]?secret|private[_-]?key|service[_-]?role[_-]?key|supabase_service_role_key|device[_-]?code|password|passwd|secret)\s*[:=]\s*(?:(?!"\[REDACTED\]")"[^"\r\n]+"|(?!'\[REDACTED\]')'[^'\r\n]+'|${REDACTED_ASSIGN_UNQUOTED_GUARD}(?:[^\s"',;}\[\]]+|\[REDACTED\]|\[(?!REDACTED\]))+)`,
    flags: "i",
  },
  {
    id: "url_secret_param",
    source: String.raw`[?&](?:access[_-]?token|auth[_-]?token|refresh[_-]?token|session[_-]?token|admin[_-]?token|resume[_-]?token|connect[_-]?code|client[_-]?secret|token|api[_-]?key|apikey|key|secret|password|passwd|sig|signature|x-amz-signature|x-amz-security-token)=${REDACTED_URL_GUARD}(?:\[REDACTED\][^\s&#"']+|[^\s&#"']{4,})`,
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
    source: String.raw`\b(?:nma_[A-Za-z0-9._-]{6,}|noema_(?:(?:live|test|tok|token|secret|key|pat|api|sess|auth|adm|admin)[_-][A-Za-z0-9._-]{4,}|(?=[A-Za-z0-9._-]*[0-9])[A-Za-z0-9._-]{8,}))`,
    flags: "i",
  },
  {
    id: "noema_play_token",
    source: String.raw`\bnoema\.play\.token(?:[=:]\S+)?`,
    flags: "i",
  },
  {
    id: "openai_style_key",
    source: String.raw`\bsk-(?:(?:proj|live|test|ant|svcacct|admin|org)[-_][A-Za-z0-9._-]{3,}|(?=[A-Za-z0-9._-]*[0-9A-Z_])[A-Za-z0-9._-]{8,}|[A-Za-z0-9._-]{12,})`,
    flags: "",
  },
  {
    id: "stripe_style_key",
    source: String.raw`\b(?:(?:sk|rk)_(?:(?:live|test)_[A-Za-z0-9._-]{6,}|(?=[A-Za-z0-9._-]*[0-9A-Z])[A-Za-z0-9._-]{8,})|whsec_[A-Za-z0-9]{16,})`,
    flags: "",
  },
  {
    id: "github_token",
    source: String.raw`\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|pat_(?:(?=[A-Za-z0-9._-]*[0-9A-Z])[A-Za-z0-9._-]{8,}|[A-Za-z0-9._-]{16,}))`,
    flags: "",
  },
  {
    id: "resend_key",
    source: String.raw`\bre_(?=[A-Za-z0-9_]*[A-Z0-9])[A-Za-z0-9_]{12,}`,
    flags: "",
  },
  {
    id: "supabase_key",
    source: String.raw`\b(?:sb_(?:(?:secret|publishable|anon|service)_[A-Za-z0-9._-]{6,}|(?=[A-Za-z0-9._-]*[0-9A-Z])[A-Za-z0-9._-]{10,})|sbp_[A-Za-z0-9_]{8,})`,
    flags: "",
  },
  {
    id: "aws_access_key",
    source: String.raw`\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b`,
    flags: "",
  },
  {
    id: "google_api_key",
    source: String.raw`\bAIza[0-9A-Za-z_-]{35}\b`,
    flags: "",
  },
  {
    id: "slack_token",
    source: String.raw`\bxox(?:b|p|a|r|s|o)-[A-Za-z0-9-]{10,}\b`,
    flags: "",
  },
  {
    id: "provider_api_key",
    source: String.raw`\b(?:npm_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{20,}|gsk_[A-Za-z0-9]{20,}|pplx-[A-Za-z0-9]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|SK[0-9a-f]{32}|(?:cfut|cfat)_[A-Za-z0-9_-]{16,}|glpat-[A-Za-z0-9_-]{16,}|dop_v1_[a-f0-9]{32,})\b`,
    flags: "",
  },
];

/** Build fresh non-global regexes (safe for `.test` with no lastIndex state). */
export function compileSecretPatterns(extraFlags = ""): RegExp[] {
  return SECRET_PATTERN_DEFS.map((d) => new RegExp(d.source, d.flags + extraFlags));
}

const FORMAT_CHAR_RE = new RegExp(FORMAT_CHAR_SOURCE, "gu");
const SECRET_RES = compileSecretPatterns();
const EMAIL_RE = new RegExp(EMAIL_SOURCE);

/** Apply Unicode NFKC normalization and strip invisible format/zero-width chars. */
export function normalizeForLeakCheck(text: string): string {
  return text.normalize("NFKC").replace(FORMAT_CHAR_RE, "");
}

/**
 * Return bounded inspection views for leak checks:
 *  1. raw input (preserves boundaries at invisible separators like `note\u200bghp_...`),
 *  2. NFKC-normalized with format chars intact (normalizes homoglyphs while keeping those boundaries),
 *  3. NFKC-normalized with format chars stripped (rejoins split tokens like `g\u200bhp_...`).
 * Returns `null` for empty input or `"OVERSIZED"` when raw or NFKC exceeds `MAX_LEAK_CHECK_LENGTH`.
 */
export function leakCheckViews(text: string | undefined | null): string[] | null | "OVERSIZED" {
  if (!text) return null;
  if (text.length > MAX_LEAK_CHECK_LENGTH) return "OVERSIZED";
  const nfkc = text.normalize("NFKC");
  if (nfkc.length > MAX_LEAK_CHECK_LENGTH) return "OVERSIZED";
  const stripped = nfkc.replace(FORMAT_CHAR_RE, "");
  const views: string[] = [text];
  if (nfkc !== text) views.push(nfkc);
  if (stripped !== nfkc) views.push(stripped);
  return views;
}

/** True when the text holds a credential-shaped string (or exceeds the safe scan length). */
export function hasSecretPattern(text: string | undefined | null): boolean {
  const views = leakCheckViews(text);
  if (views === null) return false;
  if (views === "OVERSIZED") return true;
  for (const view of views) {
    for (const re of SECRET_RES) if (re.test(view)) return true;
  }
  return false;
}

/** True when the text holds a credential-shaped string, an email address, or exceeds the safe scan length. */
export function hasSecretOrEmail(text: string | undefined | null): boolean {
  const views = leakCheckViews(text);
  if (views === null) return false;
  if (views === "OVERSIZED") return true;
  for (const view of views) {
    if (EMAIL_RE.test(view)) return true;
    for (const re of SECRET_RES) if (re.test(view)) return true;
  }
  return false;
}

/**
 * Browser-side copy of the same guard, generated from the definitions above
 * (never hand-written). Defines `noemaNormalizeForLeakCheck(text)`,
 * `noemaLeakCheckViews(text)`, and `noemaHasSecretOrEmail(text)` inside the /watch IIFE.
 */
export function leakGuardInlineSource(): string {
  const defs = SECRET_PATTERN_DEFS.map((d) => ({ s: d.source, f: d.flags }));
  return [
    `var NOEMA_LEAK_MAX_LEN = ${MAX_LEAK_CHECK_LENGTH};`,
    `var NOEMA_LEAK_FORMAT_RE = new RegExp(${JSON.stringify(FORMAT_CHAR_SOURCE)}, "gu");`,
    `var NOEMA_LEAK_DEFS = ${JSON.stringify(defs)};`,
    `var NOEMA_LEAK_EMAIL = ${JSON.stringify(EMAIL_SOURCE)};`,
    `var NOEMA_LEAK_RES = NOEMA_LEAK_DEFS.map(function (d) { return new RegExp(d.s, d.f); });`,
    `var NOEMA_LEAK_EMAIL_RE = new RegExp(NOEMA_LEAK_EMAIL);`,
    `function noemaNormalizeForLeakCheck(text) {`,
    `  return String(text || "").normalize("NFKC").replace(NOEMA_LEAK_FORMAT_RE, "");`,
    `}`,
    `function noemaLeakCheckViews(text) {`,
    `  var raw = String(text || "");`,
    `  if (!raw) return [];`,
    `  if (raw.length > NOEMA_LEAK_MAX_LEN) return null;`,
    `  var nfkc = raw.normalize("NFKC");`,
    `  if (nfkc.length > NOEMA_LEAK_MAX_LEN) return null;`,
    `  var stripped = nfkc.replace(NOEMA_LEAK_FORMAT_RE, "");`,
    `  var views = [raw];`,
    `  if (nfkc !== raw) views.push(nfkc);`,
    `  if (stripped !== nfkc) views.push(stripped);`,
    `  return views;`,
    `}`,
    `function noemaHasSecretOrEmail(text) {`,
    `  if (!text) return false;`,
    `  var views = noemaLeakCheckViews(text);`,
    `  if (views === null) return true;`,
    `  for (var v = 0; v < views.length; v++) {`,
    `    var s = views[v];`,
    `    if (NOEMA_LEAK_EMAIL_RE.test(s)) return true;`,
    `    for (var i = 0; i < NOEMA_LEAK_RES.length; i++) if (NOEMA_LEAK_RES[i].test(s)) return true;`,
    `  }`,
    `  return false;`,
    `}`,
  ].join("\n");
}
