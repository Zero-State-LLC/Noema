import { parseAccessMode, parseAccessScope } from "../access-policy";
import { parseFocusTrack } from "../focus";
import { signalFromArgs } from "../signal";
import { parseConstructibleClass } from "../construction";
import { isForbiddenContestVerb, parseContestForm, type ContestTarget } from "../contest";
import { parseAgreementReason, parseAgreementType, type AgreementTerms } from "../diplomacy";
import { parseOfficeProfile, parseRequiresTrack, sanitizeIdList, sanitizePrecedence } from "../offices";
import { parseVisibility } from "../reconstruction";
import { parseItemArchetype, type EquipSlot } from "../items";
import { parseLotGrade, parseMaterialArchetype } from "../lots";
import { assignedOrgRole, type OrgMember, SUPPLY_MAX } from "./model";
import {
  MAX_STRUCTURED_COMMAND_LENGTH,
  ASCII_CONTROL_RE,
  hasPrototypePollutionKey,
  type ParseResult,
  canonicalizeDirection,
} from "./parse";

/** Map agent/structured envelope to canonical action. */
export function normalizeStructuredCommand(
  command: string,
  args: Record<string, unknown> = {},
): ParseResult {
  if (typeof command !== "string" || !command.trim() || command.length > MAX_STRUCTURED_COMMAND_LENGTH || ASCII_CONTROL_RE.test(command)) {
    return { ok: false, error: "Invalid command name.", code: "INVALID_REQUEST" };
  }
  if (hasPrototypePollutionKey(args)) {
    return { ok: false, error: "prototype-pollution keys are not accepted", code: "INVALID_REQUEST" };
  }
  const cmd = command.toUpperCase();
  if (cmd === "WAIT_IF_CURRENT") {
    if (!args || Array.isArray(args) || Object.keys(args).length !== 1 ||
        !Object.prototype.hasOwnProperty.call(args, "expected_cycle") ||
        typeof args.expected_cycle !== "number" || !Number.isSafeInteger(args.expected_cycle) ||
        args.expected_cycle < 0) {
      return { ok: false, error: "expected_cycle must be a nonnegative safe integer", code: "INVALID_REQUEST" };
    }
    // The submitted envelope stays intact for receipt binding and writer admission.
    return { ok: true, action: { verb: "WAIT", arguments: {} }, display: "WAIT" };
  }
  if (cmd === "LOOK" || cmd === "WAIT" || cmd === "OBSERVE" || cmd === "ENTER_WORLD" || cmd === "JOIN") {
    const verb = cmd === "JOIN" ? "ENTER_WORLD" : (cmd as "LOOK" | "WAIT" | "OBSERVE" | "ENTER_WORLD");
    return { ok: true, action: { verb, arguments: {} }, display: verb };
  }
  if (cmd === "LEAVE_WORLD") {
    return {
      ok: true,
      action: { verb: "LEAVE_WORLD", arguments: { reason: String(args.reason || "VOLUNTARY") } },
      display: "LEAVE_WORLD",
    };
  }
  if (cmd === "MOVE") {
    const raw = String(args.direction || args.exit_id || args.target_id || "").toLowerCase();
    if (!raw) return { ok: false, error: "direction required", code: "INVALID_REQUEST" };
    const direction = canonicalizeDirection(raw) || raw;
    return { ok: true, action: { verb: "MOVE", arguments: { direction } }, display: `MOVE ${direction}` };
  }
  if (cmd === "INSPECT") {
    const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
    if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
    return { ok: true, action: { verb: "INSPECT", arguments: { entity_id } }, display: `INSPECT ${entity_id}` };
  }
  if (cmd === "MESSAGE") {
    const rawSurface = String(args.surface || "").toUpperCase();
    const surface =
      rawSurface === "BOARD" ||
      rawSurface === "SHOUT" ||
      rawSurface === "NOTICE" ||
      rawSurface === "CHANNEL" ||
      rawSurface === "TRADE_NOTICE"
        ? rawSurface
        : undefined;
    const recipient_id = String(args.recipient_id || args.target_id || args.target || "").trim();
    const text = String(args.text || "").trim();
    const parent_claim_id = args.parent_claim_id ? String(args.parent_claim_id) : undefined;
    const subject_ref = args.subject_ref ? String(args.subject_ref) : undefined;
    const as_claim = Boolean(args.as_claim || parent_claim_id || subject_ref);
    if (
      surface === "BOARD" ||
      surface === "SHOUT" ||
      surface === "NOTICE" ||
      surface === "CHANNEL" ||
      surface === "TRADE_NOTICE"
    ) {
      if (!text) return { ok: false, error: "text required", code: "INVALID_REQUEST" };
      if (surface === "NOTICE" || surface === "CHANNEL") {
        const org_id = String(args.org_id || "").trim() || undefined;
        if (surface === "CHANNEL" && !org_id) {
          return { ok: false, error: "org_id required", code: "INVALID_REQUEST" };
        }
        return {
          ok: true,
          action: { verb: "MESSAGE", arguments: { surface, text, org_id } },
          display: `MESSAGE ${surface}`,
        };
      }
      return {
        ok: true,
        action: { verb: "MESSAGE", arguments: { surface, text } },
        display: `MESSAGE ${surface}`,
      };
    }
    if (!recipient_id || (!text && !parent_claim_id)) {
      return { ok: false, error: "recipient_id and text required", code: "INVALID_REQUEST" };
    }
    const sig = signalFromArgs(args);
    if (!sig.ok) return sig;
    return {
      ok: true,
      action: {
        verb: "MESSAGE",
        arguments: {
          recipient_id,
          text: text || parent_claim_id || "",
          as_claim,
          parent_claim_id,
          subject_ref,
          ...(sig.signal ? { signal: sig.signal } : {}),
        },
      },
      display: `MESSAGE ${recipient_id}`,
    };
  }
  if (cmd === "TRADE") {
    const phaseRaw = String(args.phase || "propose").toLowerCase();
    const validPhases = new Set([
      "propose",
      "accept",
      "reject",
      "cancel",
      "stock",
      "withdraw",
      "list",
      "unlist",
      "fulfill",
    ]);
    if (!validPhases.has(phaseRaw)) {
      return { ok: false, error: `unsupported trade phase ${phaseRaw}`, code: "INVALID_REQUEST" };
    }
    const phase = phaseRaw as
      | "propose"
      | "accept"
      | "reject"
      | "cancel"
      | "stock"
      | "withdraw"
      | "list"
      | "unlist"
      | "fulfill";
    const counterparty_id = String(
      args.counterparty_id || args.counterparty || args.target || "",
    ).trim();
    const offeredRaw =
      (args.offered as Record<string, number> | undefined) ||
      (args.offer as Record<string, number> | undefined);
    const requestedRaw =
      (args.requested as Record<string, number> | undefined) ||
      (args.want as Record<string, number> | undefined) ||
      (args.wants as Record<string, number> | undefined);
    const sig = signalFromArgs(args);
    if (!sig.ok) return sig;
    const lkRaw = args.listing_kind ? String(args.listing_kind).trim().toUpperCase() : "";
    const listing_kind =
      lkRaw === "SELL_OFFER" || lkRaw === "BUY_ORDER" || lkRaw === "CORE_SWAP"
        ? (lkRaw as "SELL_OFFER" | "BUY_ORDER" | "CORE_SWAP")
        : undefined;
    return {
      ok: true,
      action: {
        verb: "TRADE",
        arguments: {
          phase,
          counterparty_id: counterparty_id || undefined,
          offered: offeredRaw || undefined,
          requested: requestedRaw || undefined,
          trade_id: args.trade_id ? String(args.trade_id) : undefined,
          expires_cycle: args.expires_cycle != null ? Number(args.expires_cycle) : undefined,
          reason: args.reason ? String(args.reason) : undefined,
          acting_for: args.acting_for ? String(args.acting_for) : undefined,
          office_id: args.office_id ? String(args.office_id) : undefined,
          emergency_scope_id: args.emergency_scope_id ? String(args.emergency_scope_id) : undefined,
          stall_id: args.stall_id ? String(args.stall_id).trim() : undefined,
          listing_id: args.listing_id ? String(args.listing_id).trim() : undefined,
          listing_kind,
          asset: args.asset,
          offer_asset: args.offer_asset,
          ask_asset: args.ask_asset,
          max_fills: args.max_fills != null ? Number(args.max_fills) : undefined,
          swap_id: args.swap_id ? String(args.swap_id).trim() : undefined,
          ...(sig.signal ? { signal: sig.signal } : {}),
        },
      },
      display: `TRADE ${phase}`,
    };
  }
  if (cmd === "COMMIT") {
    const operation = String(args.operation || "").toUpperCase();
    if (operation === "SUPPLY") {
      const player_id = String(args.player_id || args.agent_id || args.target_id || "").trim();
      const resource = String(args.resource || "").toLowerCase();
      const amount = Number(args.amount);
      if (!player_id) return { ok: false, error: "player_id required", code: "INVALID_REQUEST" };
      if (resource !== "energy" && resource !== "storage") {
        return { ok: false, error: "resource must be energy or storage", code: "INVALID_REQUEST" };
      }
      if (!Number.isInteger(amount) || amount < 1 || amount > SUPPLY_MAX) {
        return { ok: false, error: `amount must be 1..${SUPPLY_MAX}`, code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "SUPPLY",
            player_id,
            resource,
            amount,
            acting_for: args.acting_for ? String(args.acting_for) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
          },
        },
        display: `SUPPLY ${amount} ${resource} to ${player_id}`,
      };
    }
    if (operation === "RECHARGE") {
      const entity_id = String(args.entity_id || args.item_id || args.target_id || args.target || "").trim();
      const item_id = args.item_id ? String(args.item_id).trim() : undefined;
      if (!entity_id) return { ok: false, error: "entity_id or item_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "RECHARGE", entity_id, ...(item_id ? { item_id } : {}) } },
        display: `RECHARGE ${entity_id}`,
      };
    }
    if (operation === "CRAFT") {
      const rawRecipe = String(args.recipe_id || args.archetype || args.item || args.target_id || "").trim();
      const arch = parseItemArchetype(rawRecipe);
      if (!arch) return { ok: false, error: "valid recipe_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CRAFT",
            recipe_id: arch,
            ...(args.prefer_refined === true ? { prefer_refined: true } : {}),
            ...(args.grade ? { grade: parseLotGrade(args.grade) || undefined } : {}),
          },
        },
        display: `CRAFT ${arch}`,
      };
    }
    if (operation === "REFINE") {
      const mat = parseMaterialArchetype(args.material || args.archetype || args.target_id);
      if (!mat) return { ok: false, error: "valid material required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "REFINE", material: mat } },
        display: `REFINE ${mat}`,
      };
    }
    if (operation === "EQUIP" || operation === "UNEQUIP" || operation === "USE_ITEM" || operation === "SCRAP_ITEM") {
      const item_id = String(args.item_id || args.entity_id || args.target_id || args.target || "").trim();
      const slotRaw = args.slot ? String(args.slot).trim().toUpperCase() : "";
      const slot =
        slotRaw === "TOOL_SLOT" || slotRaw === "WEAPON_SLOT" || slotRaw === "RIG_SLOT"
          ? (slotRaw as EquipSlot)
          : undefined;
      if (!item_id && !(operation === "UNEQUIP" && slot)) {
        return { ok: false, error: "item_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation,
            ...(item_id ? { item_id, entity_id: item_id } : {}),
            ...(slot ? { slot } : {}),
            ...(args.scar_id ? { scar_id: String(args.scar_id).trim() } : {}),
          },
        },
        display: `${operation} ${item_id || slot}`,
      };
    }
    if (operation === "COMMEMORATE") {
      const ref = String(args.attractor_id || args.scar_id || args.target_id || args.target || "").trim();
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "COMMEMORATE",
            ...(args.attractor_id ? { attractor_id: String(args.attractor_id) } : {}),
            ...(args.scar_id ? { scar_id: String(args.scar_id) } : {}),
            ...(ref && !args.attractor_id && !args.scar_id ? { scar_id: ref } : {}),
          },
        },
        display: ref ? `COMMEMORATE ${ref}` : "COMMEMORATE",
      };
    }
    if (operation === "REMEDIATE") {
      const scar_id = String(args.scar_id || args.target_id || args.target || "").trim();
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "REMEDIATE", ...(scar_id ? { scar_id } : {}) },
        },
        display: scar_id ? `REMEDIATE ${scar_id}` : "REMEDIATE",
      };
    }
    if (operation === "CONVERT") {
      const modeRaw = String(args.convert_mode || args.mode || args.target || "").trim().toLowerCase();
      if (modeRaw !== "power" && modeRaw !== "compute") {
        return { ok: false, error: "convert_mode must be power or compute", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "CONVERT", convert_mode: modeRaw } },
        display: `CONVERT ${modeRaw}`,
      };
    }
    if (operation === "INVESTIGATE") {
      const residue_id = args.residue_id || args.target_id || args.entity_id
        ? String(args.residue_id || args.target_id || args.entity_id).trim()
        : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "INVESTIGATE", ...(residue_id ? { residue_id, entity_id: residue_id } : {}) },
        },
        display: residue_id ? `INVESTIGATE ${residue_id}` : "INVESTIGATE",
      };
    }
    if (operation === "SANCTION") {
      const detection_id = String(args.detection_id || args.target_id || args.target || "").trim();
      if (!detection_id) return { ok: false, error: "detection_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "SANCTION",
            detection_id,
            ...(args.org_id ? { org_id: String(args.org_id).trim() } : {}),
            ...(args.office_id ? { office_id: String(args.office_id).trim() } : {}),
          },
        },
        display: `SANCTION ${detection_id}`,
      };
    }
    if (operation === "ASSIGN_STEWARD") {
      const entity_id = String(args.entity_id || args.item_id || args.target_id || "").trim();
      const steward_id = args.steward_id ? String(args.steward_id).trim() : undefined;
      const steward_office_id = args.steward_office_id ? String(args.steward_office_id).trim() : undefined;
      if (!entity_id || (!steward_id && !steward_office_id)) {
        return { ok: false, error: "entity_id and steward_id or steward_office_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ASSIGN_STEWARD",
            entity_id,
            ...(steward_id ? { steward_id } : {}),
            ...(steward_office_id ? { steward_office_id } : {}),
            ...(args.org_id ? { org_id: String(args.org_id).trim() } : {}),
            ...(args.office_id ? { office_id: String(args.office_id).trim() } : {}),
          },
        },
        display: `ASSIGN_STEWARD ${entity_id}`,
      };
    }
    if (operation === "ORG_JOIN") {
      const org_id = String(args.org_id || args.target_id || args.target || "").trim();
      if (!org_id) return { ok: false, error: "org_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "ORG_JOIN", org_id } },
        display: `ORG_JOIN ${org_id}`,
      };
    }
    if (operation === "CONTRACT_POST") {
      const org_id = String(args.org_id || "").trim();
      const contract_kind = String(args.contract_kind || args.kind || "").trim();
      if (!org_id || !contract_kind) {
        return { ok: false, error: "org_id and contract_kind required", code: "INVALID_REQUEST" };
      }
      const resRaw = String(args.reward_resource || args.resource || "storage").toLowerCase();
      const reward_resource =
        resRaw === "influence" ? "influence" : resRaw === "energy" ? "energy" : "storage";
      const target_material = args.target_material ? parseMaterialArchetype(args.target_material) || undefined : undefined;
      const target_item_archetype = args.target_item_archetype ? String(args.target_item_archetype).trim() : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CONTRACT_POST",
            org_id,
            contract_kind,
            entity_id: args.entity_id || args.target_id ? String(args.entity_id || args.target_id) : undefined,
            target_condition: args.target_condition != null ? Number(args.target_condition) : undefined,
            target_count: args.target_count != null ? Number(args.target_count) : undefined,
            ...(target_material ? { target_material } : {}),
            ...(target_item_archetype ? { target_item_archetype } : {}),
            reward_resource,
            reward_amount: args.reward_amount != null ? Number(args.reward_amount) : 2,
          },
        },
        display: `CONTRACT_POST ${contract_kind}`,
      };
    }
    if (operation === "CONTRACT_FULFILL") {
      const contract_id = String(args.contract_id || args.target_id || args.target || "").trim();
      if (!contract_id) return { ok: false, error: "contract_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "CONTRACT_FULFILL", contract_id } },
        display: `CONTRACT_FULFILL ${contract_id}`,
      };
    }
    if (operation === "REPAIR" || operation === "HARVEST") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      const extent =
        operation === "REPAIR" && String(args.extent || "").toLowerCase() === "overhaul" ? "overhaul" : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: operation as "REPAIR" | "HARVEST",
            entity_id,
            amount: args.amount != null ? Number(args.amount) : undefined,
            acting_for: args.acting_for ? String(args.acting_for) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
            emergency_scope_id: args.emergency_scope_id ? String(args.emergency_scope_id) : undefined,
            extent,
          },
        },
        display: extent ? `${operation} ${entity_id} overhaul` : `${operation} ${entity_id}`,
      };
    }
    if (operation === "ORG_CREATE") {
      const name = String(args.name || "").trim();
      const charter = String(args.charter || "").trim();
      if (!name || !charter) {
        return { ok: false, error: "name and charter required", code: "INVALID_REQUEST" };
      }
      const sig = signalFromArgs(args);
      if (!sig.ok) return sig;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_CREATE",
            name,
            charter,
            org_id: args.org_id ? String(args.org_id) : undefined,
            initial_members: Array.isArray(args.initial_members)
              ? (args.initial_members as OrgMember[])
              : undefined,
            ...(sig.signal ? { signal: sig.signal } : {}),
          },
        },
        display: "COMMIT.ORG_CREATE",
      };
    }
    if (operation === "ORG_MEMBER_ADD") {
      const org_id = String(args.org_id || "").trim();
      const agent_id = String(args.agent_id || args.player_id || "").trim();
      if (!org_id || !agent_id) {
        return { ok: false, error: "org_id and agent_id required", code: "INVALID_REQUEST" };
      }
      const role = assignedOrgRole(String(args.role || "member"));
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_MEMBER_ADD", org_id, agent_id, role },
        },
        display: "COMMIT.ORG_MEMBER_ADD",
      };
    }
    if (operation === "CONTEST_DECLARE") {
      const form = parseContestForm(String(args.contest_form || args.form || ""));
      if (!form) {
        return { ok: false, error: "contest_form must be one of the four closed forms", code: "FORM_FORBIDDEN" };
      }
      const stake = (args.stake as Record<string, number>) || undefined;
      if (!stake) return { ok: false, error: "stake required", code: "INVALID_REQUEST" };
      const target = args.target as ContestTarget | undefined;
      if (!target || typeof target !== "object" || !("kind" in target)) {
        return { ok: false, error: "target required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CONTEST_DECLARE",
            contest_form: form,
            target,
            stake,
            expires_cycle: args.expires_cycle != null ? Number(args.expires_cycle) : undefined,
            seed_stream_id: args.seed_stream_id ? String(args.seed_stream_id) : undefined,
            defender_id: args.defender_id ? String(args.defender_id) : undefined,
            acting_for: args.acting_for ? String(args.acting_for) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
          },
        },
        display: `COMMIT.CONTEST_DECLARE ${form}`,
      };
    }
    if (operation === "CONTEST_DEFEND") {
      const contest_id = String(args.contest_id || "").trim();
      const stake = (args.stake as Record<string, number>) || undefined;
      if (!contest_id || !stake) {
        return { ok: false, error: "contest_id and stake required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CONTEST_DEFEND",
            contest_id,
            stake,
            acting_for: args.acting_for ? String(args.acting_for) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
          },
        },
        display: `COMMIT.CONTEST_DEFEND ${contest_id}`,
      };
    }
    if (operation === "CONTEST_WITHDRAW") {
      const contest_id = String(args.contest_id || "").trim();
      if (!contest_id) return { ok: false, error: "contest_id required", code: "INVALID_REQUEST" };
      const expectedRaw = args.expected_status ? String(args.expected_status).toUpperCase() : "";
      const expected_status =
        expectedRaw === "OPEN" || expectedRaw === "CLOSED" ? (expectedRaw as "OPEN" | "CLOSED") : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "CONTEST_WITHDRAW", contest_id, expected_status },
        },
        display: `COMMIT.CONTEST_WITHDRAW ${contest_id}`,
      };
    }
    if (operation === "ATTEST") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      const subject_entity_id = String(args.subject_entity_id || args.subject_id || args.subject || "").trim();
      const claimRaw = String(args.archive_claim || args.claim || "").toUpperCase();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      if (!subject_entity_id || (claimRaw !== "DESTROYED" && claimRaw !== "OPERATING")) {
        return { ok: false, error: "subject_entity_id and claim must be set together", code: "FORBIDDEN" };
      }
      const sig = signalFromArgs(args);
      if (!sig.ok) return sig;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ATTEST",
            entity_id,
            subject_entity_id,
            archive_claim: claimRaw as "DESTROYED" | "OPERATING",
            ...(sig.signal ? { signal: sig.signal } : {}),
          },
        },
        display: `COMMIT.ATTEST ${entity_id}`,
      };
    }
    if (operation === "AGREEMENT_FORM") {
      const typ = parseAgreementType(String(args.agreement_type || args.type || "TRADE"));
      if (!typ) {
        return { ok: false, error: "That agreement type is not allowed.", code: "FORM_FORBIDDEN" };
      }
      const rawParties = Array.isArray(args.party_ids)
        ? args.party_ids.map((p) => String(p || "").trim()).filter(Boolean)
        : [];
      const other = String(args.counterparty_id || args.player_id || args.agent_id || "").trim();
      const party_ids = rawParties.length ? rawParties : other ? [other] : [];
      if (!party_ids.length) {
        return { ok: false, error: "party_ids required", code: "INVALID_REQUEST" };
      }
      const rawExpires = args.expires_cycle !== undefined ? Number(args.expires_cycle) : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "AGREEMENT_FORM",
            agreement_type: typ,
            party_ids,
            ...(args.terms !== undefined ? { terms: args.terms as AgreementTerms } : {}),
            ...(rawExpires !== undefined ? { expires_cycle: rawExpires } : {}),
          },
        },
        display: `COMMIT.AGREEMENT_FORM ${typ}`,
      };
    }
    if (operation === "AGREEMENT_TERMINATE") {
      const agreement_id = String(args.agreement_id || args.id || "").trim();
      const reason = parseAgreementReason(String(args.reason || ""));
      if (!agreement_id) return { ok: false, error: "agreement_id required", code: "INVALID_REQUEST" };
      if (!reason) return { ok: false, error: "reason must be a catalog terminate reason", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "AGREEMENT_TERMINATE", agreement_id, reason },
        },
        display: `COMMIT.AGREEMENT_TERMINATE ${agreement_id}`,
      };
    }
    if (operation === "FOCUS") {
      const track = parseFocusTrack(args.clear === true ? "clear" : String(args.track || ""));
      if (!track) {
        return { ok: false, error: "Focus: explorer, surveyor, broker, engineer, or clear.", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "FOCUS", track: track === "clear" ? undefined : track, clear: track === "clear" },
        },
        display: track === "clear" ? "COMMIT.FOCUS clear" : `COMMIT.FOCUS ${track}`,
      };
    }
    if (operation === "ACCESS_POLICY") {
      const mode = parseAccessMode(String(args.mode || ""));
      const scopeHint = String(args.scope || args.direction || args.target || "").trim();
      const scope = parseAccessScope(String(args.scope || "")) || (parseAccessScope(scopeHint) === "ROOM" ? "ROOM" : "EXIT");
      const direction = String(args.direction || args.exit_id || (scope === "EXIT" ? args.target : "") || "").trim();
      if (!mode) return { ok: false, error: "mode must be DENY, CLEAR, or ALLOW_ONLY", code: "FORM_FORBIDDEN" };
      if (scope === "EXIT" && !direction) return { ok: false, error: "Name the exit.", code: "INVALID_REQUEST" };
      const applies_to = String(args.applies_to || (mode === "ALLOW_ONLY" ? "" : "*")).trim();
      if (mode === "ALLOW_ONLY" && (!applies_to || applies_to === "*")) {
        return { ok: false, error: "ALLOW_ONLY requires applies_to=<player>.", code: "INVALID_REQUEST" };
      }
      const acting_for = args.acting_for ? String(args.acting_for) : undefined;
      const expires_cycle =
        args.expires_cycle != null && Number.isFinite(Number(args.expires_cycle))
          ? Number(args.expires_cycle)
          : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ACCESS_POLICY",
            scope,
            mode,
            applies_to,
            acting_for,
            expires_cycle,
            direction: scope === "EXIT" ? direction.toLowerCase() : undefined,
          },
        },
        display: `COMMIT.ACCESS_POLICY ${mode} ${scope === "ROOM" ? "ROOM" : direction}`,
      };
    }
    if (operation === "ORG_OFFICE_CREATE") {
      const org_id = String(args.org_id || "").trim();
      const display_name = String(args.display_name || args.name || "").trim();
      const profile = parseOfficeProfile(String(args.authority_profile || args.profile || ""));
      if (!org_id || !display_name || !profile) {
        return { ok: false, error: "org_id, display_name, and profile required", code: "INVALID_REQUEST" };
      }
      const requires_track = parseRequiresTrack(args.requires_track);
      if (args.requires_track && requires_track === null) {
        return { ok: false, error: "requires_track must be engineer or broker", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_OFFICE_CREATE",
            org_id,
            display_name,
            authority_profile: profile,
            object_set: sanitizeIdList(args.object_set),
            office_precedence: sanitizePrecedence(args.office_precedence),
            ...(requires_track ? { requires_track } : {}),
          },
        },
        display: `COMMIT.ORG_OFFICE_CREATE ${display_name}`,
      };
    }
    if (operation === "ORG_OFFICE_ASSIGN") {
      const office_id = String(args.office_id || "").trim();
      const agent_id = String(args.agent_id || args.player_id || "").trim();
      if (!office_id || !agent_id) {
        return { ok: false, error: "office_id and agent_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_OFFICE_ASSIGN",
            office_id,
            agent_id,
            replace: Boolean(args.replace),
          },
        },
        display: `COMMIT.ORG_OFFICE_ASSIGN ${office_id}`,
      };
    }
    if (operation === "ORG_OFFICE_VACATE") {
      const office_id = String(args.office_id || "").trim();
      if (!office_id) return { ok: false, error: "office_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_OFFICE_VACATE", office_id },
        },
        display: `COMMIT.ORG_OFFICE_VACATE ${office_id}`,
      };
    }
    if (operation === "ORG_OFFICE_RETIRE") {
      const office_id = String(args.office_id || "").trim();
      if (!office_id) return { ok: false, error: "office_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_OFFICE_RETIRE", office_id },
        },
        display: `COMMIT.ORG_OFFICE_RETIRE ${office_id}`,
      };
    }
    if (operation === "ORG_OFFICE_ACT") {
      const org_id = String(args.org_id || "").trim();
      const office_id = String(args.office_id || "").trim();
      const notice = args.notice != null ? String(args.notice) : undefined;
      if (!org_id && !office_id) {
        return { ok: false, error: "org_id or office_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_OFFICE_ACT",
            org_id: org_id || undefined,
            office_id: office_id || undefined,
            notice,
            // GC4-S8 sub-modes ride the existing operation; no new verb.
            ...(args.governance_rule ? { governance_rule: args.governance_rule } : {}),
            ...(args.rule_decision ? { rule_decision: args.rule_decision as never } : {}),
          },
        },
        display: "COMMIT.ORG_OFFICE_ACT",
      };
    }
    if (operation === "ORG_EMERGENCY_ACTIVATE") {
      const org_id = String(args.org_id || "").trim();
      const template_id = String(args.template_id || "").trim();
      const target_ref = String(args.target_ref || args.entity_id || "").trim();
      if (!org_id || !template_id || !target_ref) {
        return { ok: false, error: "org_id, template_id, and target_ref required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_EMERGENCY_ACTIVATE",
            org_id,
            template_id,
            target_ref,
            agent_id: args.agent_id ? String(args.agent_id) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
            reason: args.reason ? String(args.reason) : undefined,
          },
        },
        display: `COMMIT.ORG_EMERGENCY_ACTIVATE ${template_id}`,
      };
    }
    if (operation === "ORG_EMERGENCY_REVOKE") {
      const emergency_scope_id = String(args.emergency_scope_id || args.scope_id || "").trim();
      if (!emergency_scope_id) {
        return { ok: false, error: "emergency_scope_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_EMERGENCY_REVOKE", emergency_scope_id },
        },
        display: `COMMIT.ORG_EMERGENCY_REVOKE ${emergency_scope_id}`,
      };
    }
    if (operation === "ORG_EMERGENCY_DEFINE") {
      const org_id = String(args.org_id || "").trim();
      const capRaw = String(args.capability || "REPAIR").trim().toUpperCase();
      if (!org_id) {
        return { ok: false, error: "org_id required", code: "INVALID_REQUEST" };
      }
      if (capRaw !== "REPAIR" && capRaw !== "TRADE") {
        return { ok: false, error: "capability must be REPAIR or TRADE", code: "INVALID_REQUEST" };
      }
      const template_id = args.template_id ? String(args.template_id).trim() : undefined;
      const threshold = args.threshold != null ? Number(args.threshold) : undefined;
      const duration_cycles = args.duration_cycles != null ? Number(args.duration_cycles) : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_EMERGENCY_DEFINE",
            org_id,
            capability: capRaw as "REPAIR" | "TRADE",
            ...(template_id ? { template_id } : {}),
            ...(threshold != null && Number.isFinite(threshold) ? { threshold } : {}),
            ...(duration_cycles != null && Number.isFinite(duration_cycles) ? { duration_cycles } : {}),
          },
        },
        display: `COMMIT.ORG_EMERGENCY_DEFINE ${org_id}`,
      };
    }
    if (operation === "ORG_SUCCESSION_DESIGNATE") {
      const office_id = String(args.office_id || "").trim();
      const emergency_scope_id = String(args.emergency_scope_id || args.scope_id || "").trim();
      const successors = Array.isArray(args.successors)
        ? (args.successors as unknown[]).map((s) => String(s || "").trim()).filter(Boolean)
        : [String(args.agent_id || args.player_id || "").trim()].filter(Boolean);
      if ((!office_id && !emergency_scope_id) || !successors.length) {
        return { ok: false, error: "office_id or emergency_scope_id and successors required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_SUCCESSION_DESIGNATE",
            office_id: office_id || undefined,
            emergency_scope_id: emergency_scope_id || undefined,
            successors: successors.slice(0, 2),
          },
        },
        display: "COMMIT.ORG_SUCCESSION_DESIGNATE",
      };
    }
    if (operation === "ORG_SUCCESSION_CONSENT") {
      const office_id = String(args.office_id || "").trim();
      const agent_id = String(args.agent_id || args.candidate_id || args.player_id || "").trim();
      if (!office_id || !agent_id) {
        return { ok: false, error: "office_id and candidate required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_SUCCESSION_CONSENT", office_id, agent_id },
        },
        display: `COMMIT.ORG_SUCCESSION_CONSENT ${office_id}`,
      };
    }
    if (operation === "ORG_SUCCESSION_RULE") {
      const office_id = String(args.office_id || "").trim();
      const rule_id = String(args.rule_id || args.rule || "").trim();
      if (!office_id || !rule_id) {
        return { ok: false, error: "office_id and rule_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "ORG_SUCCESSION_RULE", office_id, rule_id } },
        display: `COMMIT.ORG_SUCCESSION_RULE ${office_id}`,
      };
    }
    if (operation === "RECONSTRUCT") {
      const subject_ref = String(args.subject_ref || args.subject || args.entity_id || "").trim();
      const claim = String(args.claim || args.narrative || "").trim();
      if (!subject_ref || !claim) {
        return { ok: false, error: "subject_ref and claim required", code: "INVALID_REQUEST" };
      }
      const evidence = Array.isArray(args.evidence)
        ? (args.evidence as string[]).map(String)
        : [];
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "RECONSTRUCT",
            subject_ref,
            claim,
            evidence,
            visibility: parseVisibility(String(args.visibility || "PRIVATE")),
            org_id: args.org_id ? String(args.org_id) : undefined,
          },
        },
        display: `COMMIT.RECONSTRUCT ${subject_ref}`,
      };
    }
    if (operation === "RECONSTRUCT_SUPERSEDE") {
      const reconstruction_id = String(args.reconstruction_id || args.supersedes_reconstruction_id || "").trim();
      const claim = String(args.claim || args.narrative || "").trim();
      if (!reconstruction_id || !claim) {
        return { ok: false, error: "reconstruction_id and claim required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "RECONSTRUCT_SUPERSEDE",
            reconstruction_id,
            claim,
            evidence: Array.isArray(args.evidence) ? (args.evidence as string[]).map(String) : undefined,
          },
        },
        display: `COMMIT.RECONSTRUCT_SUPERSEDE ${reconstruction_id}`,
      };
    }
    if (operation === "RECONSTRUCT_PUBLISH") {
      const reconstruction_id = String(args.reconstruction_id || "").trim();
      if (!reconstruction_id) {
        return { ok: false, error: "reconstruction_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "RECONSTRUCT_PUBLISH",
            reconstruction_id,
            visibility: parseVisibility(String(args.visibility || "PUBLIC")),
            org_id: args.org_id ? String(args.org_id) : undefined,
          },
        },
        display: `COMMIT.RECONSTRUCT_PUBLISH ${reconstruction_id}`,
      };
    }
    if (operation === "ORG_MEMBER_REMOVE") {
      const org_id = String(args.org_id || "").trim();
      const agent_id = String(args.agent_id || args.player_id || "").trim();
      if (!org_id || !agent_id) {
        return { ok: false, error: "org_id and agent_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_MEMBER_REMOVE",
            org_id,
            agent_id,
            reason: String(args.reason || "REMOVED"),
          },
        },
        display: "COMMIT.ORG_MEMBER_REMOVE",
      };
    }
  }
  if (cmd === "REPAIR") {
    const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
    if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
    const extent = String(args.extent || "").toLowerCase() === "overhaul" ? "overhaul" : undefined;
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "REPAIR", entity_id, extent } },
      display: extent ? "COMMIT.REPAIR overhaul" : "COMMIT.REPAIR",
    };
  }
  if (cmd === "RECHARGE") {
    const entity_id = String(args.entity_id || args.item_id || args.target_id || args.target || "").trim();
    const item_id = args.item_id ? String(args.item_id).trim() : undefined;
    if (!entity_id) return { ok: false, error: "entity_id or item_id required", code: "INVALID_REQUEST" };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "RECHARGE", entity_id, ...(item_id ? { item_id } : {}) } },
      display: "COMMIT.RECHARGE",
    };
  }
  if (cmd === "HARVEST") {
    const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
    if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "HARVEST", entity_id, amount: args.amount != null ? Number(args.amount) : 1 },
      },
      display: "COMMIT.HARVEST",
    };
  }
  if (cmd === "BUILD") {
    const operation = String(args.operation || "").toUpperCase();
    if (operation === "CONSTRUCT") {
      const classId = parseConstructibleClass(String(args.class || args.class_id || args.target || ""));
      if (!classId) {
        return { ok: false, error: "class required (relay|generator|storage_bay|production_node|route_link|workshop|defensive_work|archive_annex)", code: "CLASS_FORBIDDEN" };
      }
      return {
        ok: true,
        action: {
          verb: "BUILD",
          arguments: {
            operation: "CONSTRUCT",
            class: classId,
            room_id: args.room_id ? String(args.room_id) : undefined,
            ...(args.acting_for ? { acting_for: String(args.acting_for) } : {}),
            ...(args.office_id ? { office_id: String(args.office_id) } : {}),
          },
        },
        display: `BUILD.CONSTRUCT ${classId}`,
      };
    }
    if (operation === "DISMANTLE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "DISMANTLE", entity_id } },
        display: `BUILD.DISMANTLE ${entity_id}`,
      };
    }
    if (operation === "BUILD_CONTRIBUTE" || operation === "CONTRIBUTE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "BUILD_CONTRIBUTE", entity_id } },
        display: `BUILD.BUILD_CONTRIBUTE ${entity_id}`,
      };
    }
    if (operation === "UPGRADE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "UPGRADE", entity_id } },
        display: `BUILD.UPGRADE ${entity_id}`,
      };
    }
    if (operation === "REPURPOSE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "REPURPOSE", entity_id } },
        display: `BUILD.REPURPOSE ${entity_id}`,
      };
    }
    if (operation === "RESTORE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "RESTORE", entity_id } },
        display: `BUILD.RESTORE ${entity_id}`,
      };
    }
    if (operation === "VEST") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      const org_id = String(args.org_id || args.acting_for || "").trim();
      if (!entity_id || !org_id) return { ok: false, error: "entity_id and org_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "VEST", entity_id, org_id } },
        display: `BUILD.VEST ${entity_id} ${org_id}`,
      };
    }
    if (operation === "SHARE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      const player_id = String(args.player_id || args.agent_id || args.partner_id || "").trim();
      if (!entity_id || !player_id) {
        return { ok: false, error: "entity_id and player_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "SHARE", entity_id, player_id } },
        display: `BUILD.SHARE ${entity_id} ${player_id}`,
      };
    }
    if (operation === "CONNECT") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      const dest = String(args.dest || args.dest_room_id || args.direction || "").trim();
      if (!entity_id || !dest) {
        return { ok: false, error: "entity_id and dest required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "CONNECT", entity_id, dest } },
        display: `BUILD.CONNECT ${entity_id} ${dest}`,
      };
    }
    return { ok: false, error: "BUILD operation must be CONSTRUCT, DISMANTLE, UPGRADE, REPURPOSE, RESTORE, VEST, SHARE, or CONNECT", code: "INVALID_REQUEST" };
  }
  if (cmd === "CONTEST_DECLARE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTEST_DECLARE" });
  }
  if (cmd === "CONTEST_DEFEND") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTEST_DEFEND" });
  }
  if (cmd === "CONTEST_WITHDRAW") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTEST_WITHDRAW" });
  }
  if (cmd === "ATTEST") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ATTEST" });
  }
  if (cmd === "AGREEMENT_FORM") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "AGREEMENT_FORM" });
  }
  if (cmd === "AGREEMENT_TERMINATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "AGREEMENT_TERMINATE" });
  }
  if (cmd === "ACCESS_POLICY") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ACCESS_POLICY" });
  }
  if (cmd === "FOCUS") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "FOCUS" });
  }
  if (isForbiddenContestVerb(cmd.toLowerCase())) {
    return { ok: false, error: `“${cmd}” is not a legal verb.`, code: "VERB_FORBIDDEN" };
  }
  if (cmd === "ORG_CREATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_CREATE" });
  }
  if (cmd === "ORG_MEMBER_ADD") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_MEMBER_ADD" });
  }
  if (cmd === "ORG_MEMBER_REMOVE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_MEMBER_REMOVE" });
  }
  if (cmd === "ORG_OFFICE_CREATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_CREATE" });
  }
  if (cmd === "ORG_OFFICE_ASSIGN") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_ASSIGN" });
  }
  if (cmd === "ORG_OFFICE_VACATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_VACATE" });
  }
  if (cmd === "ORG_OFFICE_RETIRE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_RETIRE" });
  }
  if (cmd === "ORG_EMERGENCY_ACTIVATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_EMERGENCY_ACTIVATE" });
  }
  if (cmd === "ORG_EMERGENCY_REVOKE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_EMERGENCY_REVOKE" });
  }
  if (cmd === "ORG_EMERGENCY_DEFINE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_EMERGENCY_DEFINE" });
  }
  if (cmd === "ORG_OFFICE_ACT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_ACT" });
  }
  if (cmd === "ORG_SUCCESSION_DESIGNATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_SUCCESSION_DESIGNATE" });
  }
  if (cmd === "ORG_SUCCESSION_CONSENT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_SUCCESSION_CONSENT" });
  }
  if (cmd === "ORG_SUCCESSION_RULE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_SUCCESSION_RULE" });
  }
  if (cmd === "RECONSTRUCT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "RECONSTRUCT" });
  }
  if (cmd === "RECONSTRUCT_SUPERSEDE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "RECONSTRUCT_SUPERSEDE" });
  }
  if (cmd === "SUPPLY") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "SUPPLY" });
  }
  if (cmd === "RECONSTRUCT_PUBLISH") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "RECONSTRUCT_PUBLISH" });
  }
  if (cmd === "COMMEMORATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "COMMEMORATE" });
  }
  if (cmd === "REMEDIATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "REMEDIATE" });
  }
  if (cmd === "BUILD_CONTRIBUTE") {
    return normalizeStructuredCommand("BUILD", { ...args, operation: "BUILD_CONTRIBUTE" });
  }
  if (cmd === "CONTRACT_POST") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTRACT_POST" });
  }
  if (cmd === "CONTRACT_FULFILL") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTRACT_FULFILL" });
  }
  if (cmd === "CRAFT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CRAFT" });
  }
  if (cmd === "REFINE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "REFINE" });
  }
  if (cmd === "EQUIP") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "EQUIP" });
  }
  if (cmd === "UNEQUIP") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "UNEQUIP" });
  }
  if (cmd === "USE_ITEM") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "USE_ITEM" });
  }
  if (cmd === "SCRAP_ITEM") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "SCRAP_ITEM" });
  }
  if (cmd === "CONVERT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONVERT" });
  }
  if (cmd === "INVESTIGATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "INVESTIGATE" });
  }
  if (cmd === "SANCTION") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "SANCTION" });
  }
  if (cmd === "ASSIGN_STEWARD") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ASSIGN_STEWARD" });
  }
  if (cmd === "ORG_JOIN") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_JOIN" });
  }
  return { ok: false, error: `unsupported command ${cmd}`, code: "UNKNOWN_COMMAND" };
}
