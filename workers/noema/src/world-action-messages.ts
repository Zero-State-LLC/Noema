import { openPower } from "./power-service";
import { COSTS, canPay, debit, isOrgMember, type CanonicalAction } from "./actions";
import { fourBeatFromResult, playTextFromObservation } from "./play-ui";
import { heraldComputeDiscount } from "./practice";
import { noteGroundedProtocol } from "./reputation";
import { activeFocusTrackIds } from "./focus";
import { occupiedOfficesFor } from "./offices";
import {
  allocateClaimId,
  ensureRumor,
  latestTransmissionTo,
  normalizeClaimText,
  recordTransmission,
  rememberClaim,
  resolveRetell,
  type ClaimPayload,
  type ClaimRecord,
} from "./rumor";
import {
  DELAY_CYCLES,
  DELAYED_MESSAGE,
  UNREACHABLE_MESSAGE,
  UNREACHABLE_REASON,
  bestLiveRelayCondition,
  collectLiveRelays,
  longRangeBand,
  type PendingMessage,
} from "./communication";
import { isHiddenRoom } from "./construction";
import { type CommandResult } from "./types";
import { safePlateHandle } from "./play-traces";
import { publicOccupantLabel } from "./watch-live";
import { failedAction, fail, success } from "./world-actions/results";
import { type WorldRuntime } from "./world-actions/runtime";
import { type SettleEv, type PushEv, type CommandContext } from "./world-actions/events";

export async function deliverDelayedMessages(
  w: WorldRuntime,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  const pending = w.pending_messages || [];
  if (!pending.length) return;
  const keep: PendingMessage[] = [];
  w.messages = w.messages || [];
  for (const msg of pending) {
    if (w.cycle < msg.deliver_at_cycle) {
      keep.push(msg);
      continue;
    }
    if (w.messages.some((m) => m.message_id === msg.message_id)) continue;
    w.messages.push({
      message_id: msg.message_id,
      sender_id: msg.sender_id,
      recipient_id: msg.recipient_id,
      text: msg.text,
      status: "DELIVERED",
      delivered_cycle: w.cycle,
    });
    const ev = pushEvent("MESSAGE_DELIVERED", {
      message_id: msg.message_id,
      recipient_id: msg.recipient_id,
      delivered_cycle: w.cycle,
      ...(msg.claim ? { claim_id: msg.claim.claim_id } : {}),
    });
    if (msg.claim) {
      applyDeliveredClaim(w, msg.message_id, msg.sender_id, msg.recipient_id, msg.claim, w.cycle);
    }
    await settleEv(ev);
  }
  w.pending_messages = keep;
}

function applyDeliveredClaim(
  w: WorldRuntime,
  message_id: string,
  sender_id: string,
  recipient_id: string,
  payload: ClaimPayload,
  cycle: number,
): void {
  w.rumor = ensureRumor(w.rumor);
  rememberClaim(
    w.rumor,
    {
      claim_id: payload.claim_id,
      originator_ref: payload.originator_ref,
      subject_ref: payload.subject_ref,
      content: payload.content,
      created_cycle: payload.created_cycle,
      derived_from: payload.derived_from,
      origin_class: payload.origin_class,
      visibility: payload.visibility,
      origin_claim_id: payload.origin_claim_id,
    },
    sender_id,
  );
  recordTransmission(w.rumor, {
    transmission_id: `tx.${message_id}`,
    claim_id: payload.claim_id,
    sender_ref: sender_id,
    recipient_ref: recipient_id,
    message_id,
    parent_transmission_id: payload.parent_transmission_id,
    received_cycle: cycle,
  });
}

export async function applyMessage(
  ctx: CommandContext,
  action: Extract<CanonicalAction, { verb: "MESSAGE" }>,
): Promise<CommandResult> {
  const { w, principal, request_id, idem, pl, batch } = ctx;
  const { events, pushEvent, settleEv } = batch;
  const msgCompute = Math.max(0, (COSTS.MESSAGE.compute ?? 1) - heraldComputeDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)));
  const msgCost = msgCompute > 0 ? { ...COSTS.MESSAGE, compute: msgCompute } : {};
  if (!canPay(pl.budgets, msgCost)) {
    return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
      "You do not have enough compute.", "You do not have enough compute.", "message");
  }
  if (action.arguments.surface === "BOARD") {
    const here = w.rooms[pl.room_id];
    if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
    if (isHiddenRoom(here)) {
      return fail(request_id, "NOT_OBSERVABLE", "There is no board here.");
    }
    const notice = action.arguments.text.slice(0, 500).trim();
    if (!notice) return fail(request_id, "INVALID_REQUEST", "Write a notice.");
    debit(pl.budgets, msgCost);
    here.board = [...(here.board || []), { text: notice, cycle: w.cycle }].slice(-5);
    const ev = pushEvent("MESSAGE", {
      message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
      sender_id: principal.player_id,
      surface: "BOARD",
      room_id: here.room_id,
      text: notice,
      cost_paid: msgCost,
    });
    await settleEv(ev);
    const posted = success(
      w,
      principal,
      request_id,
      events,
      `A notice on the board: ${notice}`,
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }
  if (action.arguments.surface === "SHOUT") {
    const here = w.rooms[pl.room_id];
    if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
    if (isHiddenRoom(here)) {
      return fail(request_id, "NOT_OBSERVABLE", "Your voice does not carry here.");
    }
    const utterance = action.arguments.text.slice(0, 500).trim();
    if (!utterance) return fail(request_id, "INVALID_REQUEST", "Say something.");
    debit(pl.budgets, msgCost);
    here.shout = { text: utterance, cycle: w.cycle };
    const ev = pushEvent("MESSAGE", {
      message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
      sender_id: principal.player_id,
      surface: "SHOUT",
      room_id: here.room_id,
      text: utterance,
      cost_paid: msgCost,
    });
    await settleEv(ev);
    const shouted = success(
      w,
      principal,
      request_id,
      events,
      `A shout: ${utterance}`,
      batch.settled,
    );
    w.seen_idempotency[idem] = shouted;
    return shouted;
  }
  if (action.arguments.surface === "NOTICE") {
    const here = w.rooms[pl.room_id];
    if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
    if (isHiddenRoom(here)) {
      return fail(request_id, "NOT_OBSERVABLE", "That notice would not carry here.");
    }
    const utterance = action.arguments.text.slice(0, 500).trim();
    if (!utterance) return fail(request_id, "INVALID_REQUEST", "Write a notice.");
    const wantedOrg = String(action.arguments.org_id || "").trim();
    let orgId = "";
    let orgName = "";
    if (wantedOrg) {
      const org = w.organizations[wantedOrg];
      const held = occupiedOfficesFor(org, principal.player_id, "PUBLISH_NOTICE");
      if (!org || org.status !== "ACTIVE" || !held.length) {
        return failedAction(w, principal, request_id, "FORBIDDEN",
          "You do not hold a notice office here.", "You do not hold a notice office here.", "message");
      }
      orgId = org.org_id;
      orgName = org.name;
    } else {
      const found = Object.values(w.organizations).find((org) => {
        if (org.status !== "ACTIVE") return false;
        return occupiedOfficesFor(org, principal.player_id, "PUBLISH_NOTICE").length > 0;
      });
      if (!found) {
        return failedAction(w, principal, request_id, "FORBIDDEN",
          "You do not hold a notice office here.", "You do not hold a notice office here.", "message");
      }
      orgId = found.org_id;
      orgName = found.name;
    }
    debit(pl.budgets, COSTS.MESSAGE);
    here.institution_notice = { text: utterance, cycle: w.cycle, org_id: orgId, org_name: orgName };
    const ev = pushEvent("MESSAGE", {
      message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
      sender_id: principal.player_id,
      surface: "NOTICE",
      room_id: here.room_id,
      org_id: orgId,
      text: utterance,
      cost_paid: COSTS.MESSAGE,
    });
    await settleEv(ev);
    const posted = success(
      w,
      principal,
      request_id,
      events,
      `A notice from ${orgName}: ${utterance}`,
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }
  if (action.arguments.surface === "CHANNEL") {
    const here = w.rooms[pl.room_id];
    if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
    if (isHiddenRoom(here)) {
      return fail(request_id, "NOT_OBSERVABLE", "That channel would not carry here.");
    }
    const utterance = action.arguments.text.slice(0, 500).trim();
    if (!utterance) return fail(request_id, "INVALID_REQUEST", "Write a note.");
    const org_id = String(action.arguments.org_id || "").trim();
    const org = org_id ? w.organizations[org_id] : undefined;
    if (!org || org.status !== "ACTIVE" || !isOrgMember(org, principal.player_id)) {
      return failedAction(w, principal, request_id, "NOT_ADDRESSABLE",
        "That channel is not addressable.", "That channel is not addressable.", "message");
    }
    debit(pl.budgets, COSTS.MESSAGE);
    org.channel = { text: utterance, cycle: w.cycle };
    const ev = pushEvent("MESSAGE", {
      message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
      sender_id: principal.player_id,
      surface: "CHANNEL",
      org_id: org.org_id,
      text: utterance,
      cost_paid: COSTS.MESSAGE,
    });
    await settleEv(ev);
    const posted = success(
      w,
      principal,
      request_id,
      events,
      `A channel note in ${org.name}: ${utterance}`,
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }
  if (action.arguments.surface === "TRADE_NOTICE") {
    const here = w.rooms[pl.room_id];
    if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
    if (isHiddenRoom(here)) {
      return fail(request_id, "NOT_OBSERVABLE", "There is no stall here.");
    }
    const utterance = action.arguments.text.slice(0, 500).trim();
    if (!utterance) return fail(request_id, "INVALID_REQUEST", "Write a trade notice.");
    debit(pl.budgets, COSTS.MESSAGE);
    here.trade_notice = { text: utterance, cycle: w.cycle };
    const ev = pushEvent("MESSAGE", {
      message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
      sender_id: principal.player_id,
      surface: "TRADE_NOTICE",
      room_id: here.room_id,
      text: utterance,
      cost_paid: COSTS.MESSAGE,
    });
    await settleEv(ev);
    const posted = success(
      w,
      principal,
      request_id,
      events,
      `A trade notice: ${utterance}`,
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }
  const recipient_id = action.arguments.recipient_id;
  if (!recipient_id) {
    return fail(request_id, "INVALID_REQUEST", "Recipient is required.");
  }
  const text = action.arguments.text.slice(0, 500);
  const recipient = w.players[recipient_id];
  if (!recipient?.entered) {
    return failedAction(w, principal, request_id, "FORBIDDEN",
      "Recipient is not addressable in this world.",
      "Recipient is not addressable in this world.", "message");
  }
  const local = pl.room_id === recipient.room_id;
  let delayed = false;
  if (!local) {
    const best = bestLiveRelayCondition(collectLiveRelays(w.rooms));
    const band = longRangeBand(best);
    if (band === "UNREACHABLE") {
      return failedAction(w, principal, request_id, UNREACHABLE_REASON,
        UNREACHABLE_MESSAGE, UNREACHABLE_MESSAGE, "message");
    }
    delayed = band === "DELAYED";
  }
  w.rumor = ensureRumor(w.rumor);
  const parent_claim_id = action.arguments.parent_claim_id
    ? String(action.arguments.parent_claim_id)
    : undefined;
  const subject_ref = action.arguments.subject_ref ? String(action.arguments.subject_ref) : undefined;
  const as_claim = Boolean(action.arguments.as_claim || parent_claim_id || subject_ref);
  let claimPayload: ClaimPayload | undefined;
  let deliverText = text;
  if (as_claim) {
    if (parent_claim_id && !parent_claim_id.startsWith("claim.")) {
      return failedAction(w, principal, request_id, "NOT_FOUND",
        "That report is not known here.", "That report is not known here.", "message");
    }
    if (parent_claim_id) {
      const held = w.rumor.claims[parent_claim_id];
      const retellText =
        held && (text === parent_claim_id || !text.trim())
          ? held.content
          : text;
      const retell = resolveRetell(w.rumor, principal.player_id, parent_claim_id, retellText, w.cycle, w.sequence);
      if (!retell.ok) {
        return failedAction(w, principal, request_id, "NOT_FOUND",
          "You do not hold that report.", "You do not hold that report.", "message");
      }
      rememberClaim(w.rumor, retell.claim, principal.player_id);
      deliverText = retell.same_claim ? retell.claim.content : normalizeClaimText(text);
      const parentTx = latestTransmissionTo(w.rumor, parent_claim_id, principal.player_id);
      claimPayload = {
        claim_id: retell.claim.claim_id,
        originator_ref: retell.claim.originator_ref,
        subject_ref: retell.claim.subject_ref,
        content: retell.claim.content,
        created_cycle: retell.claim.created_cycle,
        derived_from: retell.claim.derived_from,
        origin_class: retell.claim.origin_class,
        visibility: retell.claim.visibility,
        origin_claim_id: retell.claim.origin_claim_id,
        parent_transmission_id: parentTx?.transmission_id,
      };
    } else {
      const normText = normalizeClaimText(text);
      let claim_id = allocateClaimId(w.sequence, w.cycle, principal.player_id, normText);
      for (let bump = 1; w.rumor.claims[claim_id]; bump++) {
        claim_id = allocateClaimId(w.sequence, w.cycle, principal.player_id, `${normText}#${bump}`);
      }
      const claim: ClaimRecord = {
        claim_id,
        originator_ref: principal.player_id,
        subject_ref,
        content: normalizeClaimText(text),
        created_cycle: w.cycle,
        origin_class: "PLAYER_MESSAGE",
        visibility: "PRIVATE",
        origin_claim_id: claim_id,
      };
      rememberClaim(w.rumor, claim, principal.player_id);
      claimPayload = {
        claim_id,
        originator_ref: claim.originator_ref,
        subject_ref: claim.subject_ref,
        content: claim.content,
        created_cycle: claim.created_cycle,
        origin_class: claim.origin_class,
        visibility: claim.visibility,
        origin_claim_id: claim.origin_claim_id,
      };
      deliverText = claim.content;
    }
  }
  debit(pl.budgets, COSTS.MESSAGE);
  const message_id = `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`;
  const ev1 = pushEvent("MESSAGE", {
    message_id,
    sender_id: principal.player_id,
    recipient_id,
    text: deliverText,
    cost_paid: COSTS.MESSAGE,
    delayed,
    ...(claimPayload ? { claim_id: claimPayload.claim_id, origin_claim_id: claimPayload.origin_claim_id } : {}),
  });
  if (delayed) {
    w.pending_messages = w.pending_messages || [];
    w.pending_messages.push({
      message_id,
      sender_id: principal.player_id,
      recipient_id,
      text: deliverText,
      sent_cycle: w.cycle,
      deliver_at_cycle: w.cycle + DELAY_CYCLES,
      claim: claimPayload,
    });
    await settleEv(ev1);
    // The grounded act is the sending, not the arrival: a relay delay must
    // not silently cost the sender their protocol strength.
    noteGroundedProtocol(w, pl.room_id, action.arguments.signal);
    const result = success(w, principal, request_id, events, DELAYED_MESSAGE, batch.settled,
      "message", DELAYED_MESSAGE);
    if (result.observation) {
      result.observation.play_text = playTextFromObservation(result.observation, fourBeatFromResult({
        command: "message", ok: true, partial: true, consequence: DELAYED_MESSAGE,
        affordances: result.observation.affordances,
      }));
    }
    w.seen_idempotency[idem] = result;
    return result;
  }
  const ev2 = pushEvent("MESSAGE_DELIVERED", {
    message_id,
    recipient_id,
    delivered_cycle: w.cycle,
    ...(claimPayload ? { claim_id: claimPayload.claim_id } : {}),
  });
  w.messages = w.messages || [];
  w.messages.push({
    message_id,
    sender_id: principal.player_id,
    recipient_id,
    text: deliverText,
    status: "DELIVERED",
    delivered_cycle: w.cycle,
    ...(action.arguments.signal?.grounding
      ? { grounding: String(action.arguments.signal.grounding) }
      : {}),
  });
  if (claimPayload) {
    applyDeliveredClaim(w, message_id, principal.player_id, recipient_id, claimPayload, w.cycle);
  }
  await settleEv(ev1);
  await settleEv(ev2);
  if (batch.settled && w.power_version) openPower(w,principal.player_id,recipient_id,deliverText,ev2.sequence);
  noteGroundedProtocol(w, pl.room_id, action.arguments.signal);
  const roomRefs = Object.values(w.rooms);
  const publicRecipient = publicOccupantLabel(
    { handle: recipient.handle, player_id: recipient_id }, roomRefs,
  );
  const safeRecipientHandle = safePlateHandle(publicRecipient || undefined);
  // Compare the display form after compatibility and separator normalization;
  // fullwidth letters or inserted separators must not impersonate public names.
  const normalizedRecipient = safeRecipientHandle?.normalize("NFKC").replace(/\s*([._-])\s*/g, "$1");
  const recipientLabel = normalizedRecipient
    && safePlateHandle(normalizedRecipient)
    && publicOccupantLabel({ handle: normalizedRecipient, player_id: recipient_id }, roomRefs)
    ? safeRecipientHandle : "recipient";
  const result = success(
    w,
    principal,
    request_id,
    events,
    `Message delivered to ${recipientLabel}.`,
    batch.settled,
    `message ${recipientLabel}`,
  );
  w.seen_idempotency[idem] = result;
  return result;
}
