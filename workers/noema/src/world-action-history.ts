import {
  COSTS,
  MAX_INFLUENCE,
  canPay,
  creditBoundedInfluence,
  debit,
  isOrgOfficer,
  titleCaseLabel,
  type CanonicalAction,
  type Organization,
  type PlayerRuntime,
} from "./actions";
import { archivistAttentionDiscount } from "./practice";
import {
  attestOntologyError,
  bumpImage,
  markQuarantine,
  noteGroundedProtocol,
  refreshSecondOrder,
  signalQuarantineMessage,
} from "./reputation";
import {
  pushEvidenceFragment,
  ratchetOnAttest,
  reconstructionFidelity,
  weakenScarsForReconstruction,
} from "./deep-time";
import { activeFocusTrackIds } from "./focus";
import {
  allocateReconstructionId,
  epistemicFromEvidence,
  evidenceAccessible,
  parseEvidenceKind,
  parseVisibility,
  type ReconstructionEvidence,
  type ReconstructionRecord,
} from "./reconstruction";
import { equippedOperationalItem } from "./items";
import { isHiddenRoom, readyClassInRoom, withAnnexAttention } from "./construction";
import { type CommandResult, type PlayerPrincipal } from "./types";
import { coevolveAfterAction, fail, success } from "./world-actions/results";
import { type WorldRuntime } from "./world-actions/runtime";
import { roomEntities, findEntity, findEntityAnywhere } from "./world-actions/rooms";
import { type SettleEv, type PushEv } from "./world-actions/events";

function canPublishInstitutional(org: Organization | undefined, playerId: string): boolean {
  if (!org || org.status !== "ACTIVE") return false;
  if (isOrgOfficer(org, playerId)) return true;
  return Object.values(org.offices || {}).some(
    (o) => o.status === "OCCUPIED" && o.holder_player_id === playerId,
  );
}

function collectReconstructionEvidence(
  pl: PlayerRuntime,
  subject: string,
  kinds: string[],
  cycle: number,
  sourceEntityId: string,
): { ok: true; refs: ReconstructionEvidence[] } | { ok: false; code: string; message: string } {
  const requested = kinds.length
    ? kinds
    : evidenceAccessible(pl.discovery, "LIVE_INSPECT", subject)
      ? ["LIVE_INSPECT"]
      : evidenceAccessible(pl.discovery, "ARCHIVE_CLAIM", subject)
        ? ["ARCHIVE_CLAIM"]
        : ["LIVE_INSPECT"];
  const refs: ReconstructionEvidence[] = [];
  for (const raw of requested) {
    const kind = parseEvidenceKind(raw);
    if (!kind) {
      return { ok: false, code: "FORBIDDEN", message: "That evidence kind cannot be cited." };
    }
    const label = evidenceAccessible(pl.discovery, kind, subject);
    if (!label) {
      return { ok: false, code: "FORBIDDEN", message: "You cannot cite evidence you have not accessed." };
    }
    refs.push({
      kind,
      subject_ref: subject,
      source_entity_id: sourceEntityId,
      label,
      cycle,
    });
  }
  if (!refs.length) {
    return { ok: false, code: "FORBIDDEN", message: "A reconstruction requires accessible evidence." };
  }
  return { ok: true, refs };
}

export async function applyReconstructCommand(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  w.reconstructions = w.reconstructions || {};
  const op = args.operation;

  if (op === "RECONSTRUCT_PUBLISH") {
    const rec = w.reconstructions[String(args.reconstruction_id || "")];
    if (!rec) return fail(request_id, "NOT_FOUND", "Reconstruction not found.");
    if (rec.author_player_id !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the author may publish that reconstruction.");
    }
    const visibility = args.visibility || parseVisibility(String(args.visibility || "PUBLIC"));
    if (visibility === "INSTITUTIONAL") {
      const org = w.organizations[String(args.org_id || rec.org_id || "")];
      if (!canPublishInstitutional(org, principal.player_id)) {
        return fail(request_id, "FORBIDDEN", "You cannot publish that as an institutional record.");
      }
      rec.org_id = org?.org_id;
    }
    const pubAttn = Math.max(1, (COSTS.RECONSTRUCT.attention ?? 2) - archivistAttentionDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)));
    const pubCost = { ...COSTS.RECONSTRUCT, attention: pubAttn };
    if (!canPay(pl.budgets, pubCost)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough attention.");
    }
    rec.visibility = visibility;
    debit(pl.budgets, pubCost);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: pubCost,
      reason: "RECONSTRUCT_PUBLISH",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: rec.reconstruction_id,
      subject_ref: rec.subject_ref,
      set: { reconstruction_visibility: visibility, reconstruction_kind: "PLAYER_RECONSTRUCTION" },
      unset: [],
    });
    const settled = Boolean(await settleEv(ev));
    const result = success(w, principal, request_id, events, `Reconstruction published (${visibility.toLowerCase()}).`, settled);
    w.seen_idempotency[idem] = result;
    return result;
  }

  const priorId = String(args.reconstruction_id || args.supersedes_reconstruction_id || "");
  const prior = op === "RECONSTRUCT_SUPERSEDE" ? w.reconstructions[priorId] : undefined;
  if (op === "RECONSTRUCT_SUPERSEDE") {
    if (!prior) return fail(request_id, "NOT_FOUND", "Reconstruction not found.");
    if (prior.author_player_id !== principal.player_id && prior.visibility === "PRIVATE") {
      return fail(request_id, "FORBIDDEN", "You cannot supersede another Player's private reconstruction.");
    }
    if (prior.author_player_id !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the author may supersede that reconstruction.");
    }
  }

  const rawSubject = String(args.subject_ref || prior?.subject_ref || "").trim();
  const entity = rawSubject ? findEntityAnywhere(w, rawSubject) : null;
  const subject = entity?.entity_id || rawSubject;
  if (!subject) return fail(request_id, "NOT_FOUND", "Name a known subject.");
  if (!entity && !evidenceAccessible(pl.discovery, "LIVE_INSPECT", subject) && !evidenceAccessible(pl.discovery, "ARCHIVE_CLAIM", subject)) {
    return fail(request_id, "NOT_FOUND", "That subject is not known to you.");
  }
  const claim = String(args.claim || "").trim();
  if (!claim) return fail(request_id, "INVALID_REQUEST", "Account text is required.");
  const visibility = args.visibility || prior?.visibility || "PRIVATE";
  if (visibility === "INSTITUTIONAL") {
    const org = w.organizations[String(args.org_id || prior?.org_id || "")];
    if (!canPublishInstitutional(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "You cannot record that as an institutional account.");
    }
  }
  const kinds = (args.evidence && args.evidence.length
    ? args.evidence
    : prior
      ? prior.evidence_refs.map((r) => r.kind)
      : []
  );
  const collected = collectReconstructionEvidence(
    pl,
    subject,
    kinds,
    w.cycle,
    entity?.entity_id || subject,
  );
  if (!collected.ok) return fail(request_id, collected.code, collected.message);
  const recRoom = w.rooms[pl.room_id];
  const hasMonRec = Boolean(recRoom && roomEntities(recRoom).some((e) => e.entity_type === "MONUMENT"));
  const recAttn = Math.max(
    hasMonRec ? 0 : 1,
    (COSTS.RECONSTRUCT.attention ?? 2) - archivistAttentionDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)) - (hasMonRec ? 1 : 0),
  );
  const recCost = { ...COSTS.RECONSTRUCT, attention: recAttn };
  if (!canPay(pl.budgets, recCost)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough attention.");
  }

  const reconstruction_id = allocateReconstructionId(w.sequence, w.cycle, principal.player_id);
  const rec: ReconstructionRecord = {
    reconstruction_id,
    author_player_id: principal.player_id,
    subject_ref: subject,
    claim: claim.slice(0, 280),
    evidence_refs: collected.refs,
    created_cycle: w.cycle,
    status: "RECORDED",
    visibility,
    epistemic: epistemicFromEvidence(collected.refs),
  };
  if (prior?.reconstruction_id !== undefined) {
    rec.supersedes_reconstruction_id = prior.reconstruction_id;
  }
  const orgId = args.org_id ?? prior?.org_id;
  if (orgId !== undefined) {
    rec.org_id = orgId;
  }
  w.reconstructions[reconstruction_id] = rec;
  if (prior) prior.status = "SUPERSEDED";
  const controllerCount = new Set(
    (w.evidence_fragments || [])
      .filter((fragment) => fragment.subject_ref === subject)
      .map((fragment) => fragment.controller_id || fragment.player_id),
  ).size;
  const fidelity = reconstructionFidelity(claim, w.evidence_fragments || [], subject, controllerCount);
  rec.fidelity = fidelity;
  rec.epistemic = fidelity < 0.35 ? "CONTESTED" : rec.epistemic;
  const weakened = weakenScarsForReconstruction(w, subject, fidelity, controllerCount);
  debit(pl.budgets, recCost);
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: recCost,
    reason: op,
  });
  const created = pushEvent("ENTITY_CREATE", {
    entity_id: reconstruction_id,
    entity_type: "DOCUMENT",
    subject_ref: subject,
    location: null,
    owner_id: principal.player_id,
    properties: {
      reconstruction_kind: "PLAYER_RECONSTRUCTION",
      subject_ref: subject,
      visibility,
      epistemic: rec.epistemic,
      status: "RECORDED",
    },
    inventory: [],
    state: {},
  });
  let settled = Boolean(await settleEv(created));
  if (prior) {
    const upd = pushEvent("ENTITY_UPDATE", {
      entity_id: prior.reconstruction_id,
      set: { reconstruction_status: "SUPERSEDED", superseded_by: reconstruction_id },
      unset: [],
    });
    settled = Boolean(await settleEv(upd)) || settled;
  }
  const result = success(
    w,
    principal,
    request_id,
    events,
    rec.epistemic === "CONTESTED"
      ? `Reconstruction recorded (contested) of ${subject}.`
      : weakened
        ? `Reconstruction recorded of ${subject} (scar eased).`
        : `Reconstruction recorded of ${subject}.`,
    settled,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

export async function applyAttest(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const room = w.rooms[pl.room_id];
  if (!room) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  if (isHiddenRoom(room)) {
    return fail(request_id, "NOT_OBSERVABLE", "That place cannot be attested.");
  }
  const entity_id = String(args.entity_id || "").trim();
  const subject = String(args.subject_entity_id || args.subject_id || "").trim();
  const claim = args.archive_claim;
  if (!entity_id) return fail(request_id, "NOT_FOUND", "Name a visible artifact.");
  if (!subject || (claim !== "DESTROYED" && claim !== "OPERATING")) {
    return fail(request_id, "FORBIDDEN", "Subject and claim must be set together.");
  }
  const entity = findEntity(room, entity_id);
  if (!entity) {
    let elsewhere = false;
    for (const other of Object.values(w.rooms)) {
      if (other.room_id === room.room_id) continue;
      if (findEntity(other, entity_id)) {
        elsewhere = true;
        break;
      }
    }
    if (elsewhere) return fail(request_id, "NOT_COLOCATED", "You must be in the same room to attest.");
    return fail(request_id, "NOT_FOUND", `You do not see “${entity_id}” here.`);
  }
  if ((entity.entity_type || "").toUpperCase() !== "ARTIFACT") {
    return fail(request_id, "FORBIDDEN", "Only an artifact can hold an archive claim.");
  }
  if (entity.archive_subject_entity_id || entity.archive_claim) {
    return fail(request_id, "FORBIDDEN", "That claim is already set.");
  }
  const baseAttest = withAnnexAttention(
    { ...COSTS.ATTEST },
    readyClassInRoom(roomEntities(room), "archive_annex"),
  );
  const hasMonAtt = roomEntities(room).some((e) => e.entity_type === "MONUMENT");
  const archDisc = archivistAttentionDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus));
  const chronoLens = equippedOperationalItem(w.items, principal.player_id, "chrono_lens");
  const attAttn = Math.max(
    hasMonAtt || chronoLens ? 0 : 1,
    (baseAttest.attention ?? 0) - archDisc - (hasMonAtt ? 1 : 0) - (chronoLens ? 1 : 0),
  );
  const attestCost = { ...baseAttest, attention: attAttn };
  if (!canPay(pl.budgets, attestCost)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough attention.");
  }
  const quarantined = signalQuarantineMessage(args.signal);
  if (quarantined) {
    markQuarantine(w);
    return fail(request_id, "FORBIDDEN", quarantined);
  }
  const subjectEnt = findEntity(room, subject);
  if (!subjectEnt) {
    return fail(request_id, "NOT_COLOCATED", "You must be in the same room to attest.");
  }
  const onto = attestOntologyError(roomEntities(room), subject, claim as "DESTROYED" | "OPERATING", args.signal?.assumptions);
  if (onto === "NOT_COLOCATED") {
    return fail(request_id, "NOT_COLOCATED", "You must be in the same room to attest.");
  }
  if (onto) {
    return fail(request_id, "FORBIDDEN", onto);
  }
  debit(pl.budgets, attestCost);
  entity.archive_subject_entity_id = subject;
  entity.archive_claim = claim;
  // P0 explicit influence production on successful attest (bounded by MAX_INFLUENCE)
  creditBoundedInfluence(pl.budgets, 1, MAX_INFLUENCE);
  bumpImage(pl, 1);
  refreshSecondOrder(w.players, principal.player_id);
  noteGroundedProtocol(w, pl.room_id, args.signal);
  ratchetOnAttest(w, w.cycle);
  pushEvidenceFragment(w, {
    subject_ref: subject,
    kind: "ATTEST",
    cycle: w.cycle,
    player_id: principal.player_id,
    controller_id: principal.controller_id,
    grounding: args.signal?.grounding,
    claim,
  });

  const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
  if (idx >= 0) room.entities[idx] = entity;
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: attestCost,
    reason: "ATTEST",
  });
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: entity.entity_id,
    operation: "ATTEST",
    attester_id: principal.player_id,
    visibility: "PUBLIC",
    subject_entity_id: subject,
    archive_claim: claim,
    set: {
      archive_subject_entity_id: subject,
      archive_claim: claim,
    },
  });
  await settleEv(ev);
  const result = success(w, principal, request_id, events, `You attest ${titleCaseLabel(entity.label)}.`, false);
  w.seen_idempotency[idem] = result;
  await coevolveAfterAction(w, principal, "ATTEST", result);
  return result;
}
