#!/usr/bin/env python3
"""Regenerate the donate QR set committed under public/assets/donate/.

Pre-generated and committed on purpose: no CDN, no client-side QR library, and the
page works with JavaScript off. Same tool and same file names as the sibling
donation surface (Zero-State-LLC/Zero-State PR #113), so the three Zero State
properties stay one component with three wallets.

Each fixed amount is an EIP-681 payment URI pointed at the verified Base mainnet
USDC contract, so a wallet that scans it prefills the token, the amount and the
recipient instead of only the address. The address-only QR is the "any amount"
case and is what the page shows when JavaScript is off.

    python3 scripts/build-donate-qr.py

Needs: pip install segno
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

try:
    import segno
except ImportError:  # pragma: no cover
    sys.exit("segno is not installed: pip install segno")

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "public" / "assets" / "donate"

# Fixed facts. Verified 2026-12-16 by reading the contracts over RPC
# (symbol() -> "USDC", decimals() -> 6) against https://base-rpc.publicnode.com.
BASE_MAINNET_CHAIN_ID = 8453
BASE_MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
# Noema's receiving wallet: CDP smart account `x402-noema` (ERC-4337 v1). One
# address covers Base Sepolia and Base mainnet — CDP smart accounts are
# multi-chain — so there is deliberately no per-network payTo here.
NOEMA_PAY_TO = "0xA7E95738bCC917A65F14cBC6e7638E686FBAab05"
USDC_DECIMALS = 6

# Slug -> USD. Fixed amounts, not free entry: below about a dollar the
# facilitator fee and the human attention cost more than the gift is worth.
TIERS = {"address": None, "1usd": 1, "5usd": 5, "20usd": 20}

FILE_PREFIX = "noema-guru"


def eip681(amount_usd: int | None) -> str:
    if amount_usd is None:
        return NOEMA_PAY_TO
    units = amount_usd * 10**USDC_DECIMALS
    return (
        f"ethereum:{BASE_MAINNET_USDC}@{BASE_MAINNET_CHAIN_ID}/transfer"
        f"?address={NOEMA_PAY_TO}&uint256={units}"
    )


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    for slug, amount in TIERS.items():
        payload = eip681(amount)
        path = OUT / f"{FILE_PREFIX}-{slug}.png"
        segno.make(payload, error="M").save(path, scale=10, border=4)
        manifest.append(
            {
                "file": f"assets/donate/{path.name}",
                "amount_usd": amount,
                "payload": payload,
                "bytes": path.stat().st_size,
            }
        )
        print(f"wrote {path.relative_to(HERE.parent)} ({path.stat().st_size} bytes)")
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"wrote {OUT.relative_to(HERE.parent)}/manifest.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
