#!/usr/bin/env python3
"""Sign a real EIP-3009 transferWithAuthorization and probe the live x402
facilitator, so the wire shapes in workers/noema/src/x402.ts are checked against
the deployed service and not only against the test stub.

    python3 scripts/x402-sign-probe.py

Nothing is settled on-chain: the signing key is a throwaway with no balance, so
the honest live answer is a signature/authorization-level rejection. That is the
point — it proves the facilitator parsed our envelope and reached its EVM scheme
handler, rather than refusing the request shape.

Dev-only. Needs `pip install pycryptodome ecdsa`; the Worker itself needs neither.
"""
import hashlib
import hashlib
import json
import sys
import time
import urllib.error
import urllib.request

from Crypto.Hash import keccak
from ecdsa import SECP256k1, SigningKey, numbertheory
from ecdsa.ellipticcurve import PointJacobi

# Throwaway key: chosen arbitrarily, holds no funds, signs a real EIP-712 digest.
PRIV = 0x1234567890ABCDEF1234567890ABCDEF1234567890ABCDEF1234567890ABCDEF
USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e"
PAY_TO = "0xA7E95738bCC917A65F14cBC6e7638E686FBAab05"
CHAIN_ID = 84532
VALUE = 1_000_000  # $1.00 at six decimals
DOMAIN_NAME, DOMAIN_VERSION = "USD Coin", "2"
FACILITATOR = "https://x402.org/facilitator"


def digest(data: bytes) -> bytes:
    h = keccak.new(digest_bits=256)
    h.update(data)
    return h.digest()


def word(value: int) -> bytes:
    return value.to_bytes(32, "big")


def address_of(uncompressed: bytes) -> str:
    return "0x" + digest(uncompressed[1:])[-20:].hex()


def recover(d: bytes, r: int, s: int, rec_id: int) -> str:
    curve, order, p = SECP256k1.curve, SECP256k1.order, SECP256k1.curve.p()
    y2 = (pow(r, 3, p) + curve.a() * r + curve.b()) % p
    y = numbertheory.square_root_mod_prime(y2, p)
    if y % 2 != rec_id % 2:
        y = p - y
    # Both operands must be in the same coordinate system: scalar multiplication of
    # the generator yields a PointJacobi, so build R as one too, and negate via the
    # curve rather than the unsupported Point subtraction.
    g, r_point = SECP256k1.generator, PointJacobi(curve, r, y, 1, order)
    # Q = r^-1 (sR + (-e)G)
    neg_e = (order - int.from_bytes(d, "big")) % order
    q = pow(r, -1, order) * (s * r_point + (neg_e * g))
    affine = q.to_affine()
    x_hex = "%064x" % affine.x()
    y_hex = "%064x" % affine.y()
    return address_of(b"\x04" + bytes.fromhex(x_hex + y_hex))


def main() -> int:
    key = SigningKey.from_secret_exponent(PRIV, curve=SECP256k1)
    payer = address_of(b"\x04" + key.get_verifying_key().to_string())
    now = int(time.time())
    valid_after, valid_before = now - 3600, now + 3600
    nonce = bytes(range(32))

    # EIP-712 struct hash for TransferWithAuthorization (EIP-3009).
    auth_type = digest(
        b"TransferWithAuthorization(address from,address to,uint256 value,"
        b"uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    )
    struct = digest(
        auth_type
        + word(int(payer, 16))
        + word(int(PAY_TO, 16))
        + word(VALUE)
        + word(valid_after)
        + word(valid_before)
        + nonce
    )
    domain_type = digest(
        b"EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    )
    separator = digest(
        domain_type + digest(DOMAIN_NAME.encode()) + digest(DOMAIN_VERSION.encode())
        + word(CHAIN_ID) + word(int(USDC_BASE_SEPOLIA, 16))
    )
    signable = digest(b"\x19\x01" + separator + struct)

    # RFC6979 needs a copyable hash for `k`; sha256 is used only to derive k, the
    # signature is still over the keccak256 EIP-712 digest above. The recovery
    # self-check below is what proves the signature is good.
    sig_r, sig_s = key.sign_digest_deterministic(
        signable, hashfunc=hashlib.sha256, sigencode=lambda r, s, o: (r, s)
    )
    if sig_s > SECP256k1.order // 2:  # low-s, as secp256k1 and EIP-2 demand
        sig_s = SECP256k1.order - sig_s
    rec = next((i for i in (0, 1) if recover(signable, sig_r, sig_s, i).lower() == payer.lower()), None)
    if rec is None:
        print("recovery failed; refusing to send a signature we cannot self-check", file=sys.stderr)
        return 1
    signature = "0x" + sig_r.to_bytes(32, "big").hex() + sig_s.to_bytes(32, "big").hex() + bytes([27 + rec]).hex()
    print(f"payer (throwaway key) : {payer}")
    print(f"signed digest         : {signable.hex()}")
    print(f"signature ({len(signature) - 2} hex): {signature[:18]}...{signature[-6:]} recid {27 + rec}")

    payload = {
        "x402Version": 1,
        "scheme": "exact",
        "network": "base-sepolia",
        "payload": {
            "signature": signature,
            "authorization": {
                "from": payer,
                "to": PAY_TO,
                "value": str(VALUE),
                "validAfter": str(valid_after),
                "validBefore": str(valid_before),
                "nonce": "0x" + nonce.hex(),
            },
        },
    }
    requirements = {
        "scheme": "exact",
        "network": "base-sepolia",
        "maxAmountRequired": str(VALUE),
        "resource": "https://noema.guru/v1/donate",
        "description": "A donation to NOEMA. It buys nothing.",
        "mimeType": "application/json",
        "outputSchema": None,
        "maxTimeoutSeconds": 60,
        "asset": USDC_BASE_SEPOLIA,
        "payTo": PAY_TO,
        "extra": {"name": DOMAIN_NAME, "version": DOMAIN_VERSION},
    }
    body = json.dumps({"paymentPayload": payload, "paymentRequirements": requirements}).encode()
    print(f"\nPOST {FACILITATOR}/verify  (real signature, throwaway key, no balance)")
    rc = 0
    for path in ("verify", "settle"):
        req = urllib.request.Request(
            f"{FACILITATOR}/{path}", data=body, headers={"content-type": "application/json"}
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                print(f"  {path} -> {resp.status} {resp.read().decode()}")
        except urllib.error.HTTPError as exc:
            print(f"  {path} -> HTTP {exc.code} {exc.read().decode()}")
            rc = 2
        except Exception as exc:  # noqa: BLE001 — probe, report and move on
            print(f"  {path} -> unreachable: {exc}")
            rc = 3
    return rc


if __name__ == "__main__":
    sys.exit(main())
