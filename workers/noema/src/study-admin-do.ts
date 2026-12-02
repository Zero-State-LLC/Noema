/**
 * Dedicated Durable Object (`StudyAdminDO`) for RFC-0131 Study Admin UI (ADR-0004).
 *
 * Provides single-writer linearizability and durable storage persistence for
 * single-use invite acceptance, superseding pending re-invites, and append-only
 * audit logging, completely isolated from the live world Durable Object.
 */

import { StudyAdminStore, type StudyAdminSnapshot, type StudyWorldType } from "./study-admin";
import { handleStudyAdminRequest, type StudyWorldMetadataProvider } from "./study-admin-http";
import type { StudyExportEnv } from "./study-export";

const STORAGE_KEY = "study_admin_state_v1";

export interface StudyAdminDOStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
}

export interface StudyAdminDOState {
  storage: StudyAdminDOStorage;
}

export interface StudyAdminDOEnv extends StudyExportEnv {
  STUDY_ADMIN_UI_ENABLED?: string;
}

export class StudyAdminDO {
  private readonly store = new StudyAdminStore();
  private readonly state: StudyAdminDOState;
  private readonly env: StudyAdminDOEnv;
  private hydrated = false;

  constructor(state: StudyAdminDOState, env: StudyAdminDOEnv) {
    this.state = state;
    this.env = env;
  }

  private async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    const snapshot = await this.state.storage.get<StudyAdminSnapshot>(STORAGE_KEY);
    this.store.hydrate(snapshot);
    this.hydrated = true;
  }

  private buildWorldMetadataProvider(): StudyWorldMetadataProvider | undefined {
    const worldDo = this.env.WORLD_DO;
    if (!worldDo || typeof worldDo.idFromName !== "function" || typeof worldDo.get !== "function") {
      return undefined;
    }
    return async (worldId: string) => {
      const stub = worldDo.get(worldDo.idFromName(worldId));
      const res = await stub.fetch("https://world-do/do/world-metadata", {
        method: "GET",
        headers: { "x-noema-world-id": worldId },
      });
      if (!res.ok) return { world_type: "PLAY" as const };
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        exists?: boolean;
        world_type?: StudyWorldType | null;
        classification_source?: "explicit" | "unset";
      } | null;
      if (!body || body.ok !== true) return { world_type: "PLAY" as const };
      return {
        exists: body.exists === true,
        world_type:
          body.world_type === "PLAY" || body.world_type === "STUDY" ? body.world_type : null,
      };
    };
  }

  async fetch(request: Request): Promise<Response> {
    await this.ensureHydrated();
    const pathname = new URL(request.url).pathname;
    const isAcceptAttempt =
      request.method === "POST" && /^\/api\/study-admin\/invites\/[^/]+\/accept$/.test(pathname);
    const res = await handleStudyAdminRequest(request, {
      store: this.store,
      envFlag: this.env.STUDY_ADMIN_UI_ENABLED,
      acceptAttempts: this.store.acceptAttempts,
      env: this.env,
      worldMetadataProvider: this.buildWorldMetadataProvider(),
    });
    if (res) {
      if (request.method !== "GET" && request.method !== "HEAD" && (res.ok || isAcceptAttempt)) {
        await this.state.storage.put(STORAGE_KEY, this.store.serialize());
      }
      return res;
    }
    return new Response(
      JSON.stringify({ ok: false, code: "NOT_FOUND", message: "Unknown StudyAdminDO route." }),
      { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" } },
    );
  }
}
