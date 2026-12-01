/** Private cognition fields are never a hosted command surface. */

export const PRIVATE_COGNITION_KEYS = new Set([
  "cognition",
  "prompt",
  "prompt_text",
  "plan",
  "thought",
  "inner_monologue",
  "system_prompt",
  "private_cognition",
  "api_key",
  "secret",
  "access_token",
  "device_code",
  "chain_of_thought",
  "cot",
]);

const MAX_DEPTH = 16;

export function hasPrivateCognition(value: unknown, depth = 0): boolean {
  if (value == null || depth > MAX_DEPTH) return depth > MAX_DEPTH;
  if (Array.isArray(value)) {
    return value.some((child) => hasPrivateCognition(child, depth + 1));
  }
  if (typeof value !== "object") return false;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (PRIVATE_COGNITION_KEYS.has(key.toLowerCase())) return true;
    if (hasPrivateCognition(child, depth + 1)) return true;
  }
  return false;
}

/** Auth frames legitimately carry access_token, while prompt_text and all other private cognition keys remain forbidden. */
export function hasAuthPrivateCognition(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return hasPrivateCognition(value);
  const copy: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const k of Object.keys(copy)) {
    if (k.toLowerCase() === "access_token") delete copy[k];
  }
  if (copy.body && typeof copy.body === "object" && !Array.isArray(copy.body)) {
    const inner: Record<string, unknown> = { ...(copy.body as Record<string, unknown>) };
    for (const k of Object.keys(inner)) {
      if (k.toLowerCase() === "access_token") delete inner[k];
    }
    copy.body = inner;
  }
  return hasPrivateCognition(copy);
}
