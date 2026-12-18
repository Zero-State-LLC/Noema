"""Isolated candidate selector for filling one observed craft deficit."""
import json
import re
import sys
from pathlib import Path

from noema_client.actions import validate_proposal
from noema_client.observations import prepare_context, to_observation
from noema_client.policy import ClientPolicy
from noema_client.types import ActionProposal
from noema_orin.shop_planner import craft_quote_recipe

GRADES = {"WORN": 0, "SOUND": 1, "REFINED": 2}
MAX_PRICE = 1
MIN_ENERGY_RESERVE = 2
MAX_TRADE_COMPUTE = 2


def integer(value):
    return type(value) is int and 0 <= value <= 2**53 - 1


def rows(value):
    return value if isinstance(value, list) and all(isinstance(row, dict) for row in value) else []


def select(canonical):
    affordances = rows(canonical.get("affordances"))
    quotes = [
        row for row in affordances
        if row.get("operation") == "CRAFT" and row.get("recipe_id") == "power_cell"
    ]
    if len(quotes) != 1 or quotes[0].get("available") is not False:
        return None
    quote = quotes[0]
    deficits = quote.get("material_deficits")
    if not isinstance(deficits, list) or len(deficits) != 1:
        return None
    deficit = deficits[0]
    if not isinstance(deficit, dict):
        return None
    material, grade, amount = (deficit.get(k) for k in ("material", "min_grade", "amount"))
    if material not in {"FERROUS_ORE", "SALVAGE_COMPOSITE", "SILICA_CELL"} or grade not in GRADES:
        return None
    if not integer(amount) or amount == 0:
        return None

    resources = canonical.get("resources")
    requires = quote.get("requires")
    if not isinstance(resources, dict) or not isinstance(requires, dict):
        return None
    energy, compute, storage = (resources.get(k) for k in ("energy", "compute", "storage"))
    craft_energy, craft_compute = (requires.get(k) for k in ("energy", "compute"))
    if not all(integer(n) for n in (energy, compute, storage, craft_energy, craft_compute)):
        return None
    if storage < amount or compute < craft_compute + MAX_TRADE_COMPUTE:
        return None

    candidates = []
    listings = rows(canonical.get("shop_listings"))
    for listing in listings:
        listing_id, stall_id = listing.get("listing_id"), listing.get("stall_id")
        if not listing_id or not stall_id or not listing.get("owner_id") or listing["owner_id"] == canonical.get("self"):
            continue
        fills = listing.get("fills_remaining")
        if not integer(fills) or fills == 0:
            continue
        if sum(row.get("listing_id") == listing_id for row in listings) != 1:
            continue
        available = [
            row for row in affordances
            if row.get("action") == "TRADE" and row.get("phase") == "fulfill"
            and row.get("listing_id") == listing_id and row.get("stall_id") == stall_id
            and row.get("available") is True
        ]
        if len(available) != 1:
            continue
        offer, ask = listing.get("offer_asset"), listing.get("ask_asset")
        if not isinstance(offer, dict) or not isinstance(ask, dict):
            continue
        offered, offered_grade = offer.get("amount"), offer.get("grade")
        if (offer.get("kind") != "LOT" or offer.get("material") != material
                or not integer(offered) or offered != amount or offered_grade not in GRADES
                or GRADES[offered_grade] < GRADES[grade]):
            continue
        price = ask.get("amount")
        if (ask.get("kind") != "RESOURCE" or ask.get("resource") != "energy"
                or not integer(price) or not 1 <= price <= MAX_PRICE
                or energy - price < craft_energy + MIN_ENERGY_RESERVE):
            continue
        candidates.append((price, listing_id))
    if not candidates:
        return None
    _, listing_id = min(candidates)
    return (
        ActionProposal("TRADE", target_id=listing_id, arguments={"phase": "fulfill", "listing_id": listing_id}),
        {"energy_floor": craft_energy + MIN_ENERGY_RESERVE, "compute_floor": craft_compute},
    )


def decide_with_reserves(body):
    if body.get("ok") is not True:
        return None
    obs = to_observation(body["observation"])
    expected_scope = body.get("planner_scope")
    if expected_scope is None:
        expected_scope = {
            "player_id": "player.partner",
            "genesis_id": "genesis.test.transport",
            "world_id": "test.hosted-canonical.transport-boundary",
        }
    elif (not isinstance(expected_scope, dict)
          or set(expected_scope) != {"player_id", "world_id", "genesis_id", "controller_id"}
          or expected_scope["player_id"] != "player.receipt-2"
          or expected_scope["genesis_id"] != "fixture.genesis.a"
          or not isinstance(expected_scope["controller_id"], str)
          or not expected_scope["controller_id"]
          or not isinstance(expected_scope["world_id"], str)
          or not re.fullmatch(r"test\.hosted-canonical\.fixture-genesis-[0-9a-f]{10}", expected_scope["world_id"])):
        raise ValueError("Unexpected configured fixture scope")
    if (not obs.identity or obs.identity.profile != "hosted"
            or any(getattr(obs.identity, name) != value for name, value in expected_scope.items())):
        raise ValueError("Unexpected synthetic resident scope")
    policy = ClientPolicy(allowed_actions=["TRADE", "CRAFT"])
    canonical = prepare_context(obs, [], policy)["canonical"]
    if any(item.get("archetype_id") == "power_cell" and item.get("condition", 0) > 0
           for item in rows(canonical.get("inventory"))):
        return None
    recipes = [row for row in rows(canonical.get("affordances")) if row.get("recipe_id") == "power_cell"]
    if len(recipes) == 1 and craft_quote_recipe(recipes[0]) == "power_cell":
        proposal = ActionProposal("CRAFT", arguments={"recipe_id": "power_cell"})
        reserves = None
    else:
        selection = select(canonical)
        if selection is None:
            return None
        proposal, reserves = selection
    action = validate_proposal(proposal, obs, policy)
    return {"command": action.command, "arguments": action.arguments}, reserves


def decide(body):
    result = decide_with_reserves(body)
    return result[0] if result else None


if __name__ == "__main__":
    body = json.loads(sys.stdin.readline()) if sys.argv[1] == "-" else json.loads(Path(sys.argv[1]).read_text())
    print(json.dumps(decide(body), sort_keys=True))
