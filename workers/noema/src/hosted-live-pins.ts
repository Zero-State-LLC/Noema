/**
 * Build-time hosted_live pins for GET /version.
 *
 * Sourced from repo-root spec-compat.json so the running Worker reports the
 * official_client and specs_git it was built with. A later pin PR that has
 * not been deployed cannot change the live fields. Empty values are omitted
 * rather than guessed, matching CF_VERSION on the same endpoint.
 */
import specCompat from "../../../spec-compat.json";

type HostedLivePins = {
  hosted_live?: {
    official_client?: unknown;
    specs_git?: unknown;
  };
};

function pin(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

const hostedLive = (specCompat as HostedLivePins).hosted_live;

export const OFFICIAL_CLIENT = pin(hostedLive?.official_client);
export const SPECS_GIT = pin(hostedLive?.specs_git);
