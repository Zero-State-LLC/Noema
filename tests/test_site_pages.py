"""GitHub Pages site/ is retired: each page is a redirect, not a second copy of the product.

Owner decisions 7 and 14 (docs/redesign/baseline-and-recommendations.md): the hand-kept
Pages copy of the home page drifted from noema.guru, so index.html redirects there and
memo.html redirects to the Noema-Specs repository.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"

REDIRECTS = {
    "index.html": "https://noema.guru/",
    "memo.html": "https://github.com/Zero-State-LLC/Noema-Specs",
}


@pytest.mark.parametrize(("page", "target"), sorted(REDIRECTS.items()))
def test_pages_entry_is_a_redirect(page: str, target: str) -> None:
    html = (SITE / page).read_text(encoding="utf-8")
    assert f'<meta http-equiv="refresh" content="0; url={target}" />' in html
    assert f'<link rel="canonical" href="{target}" />' in html
    # A reader whose browser ignores the refresh still has a link to follow.
    assert f'<a href="{target}">' in html
    # No script, no third-party fonts or analytics, no second copy of the product.
    assert "<script" not in html
    assert "fonts.googleapis.com" not in html
    assert "googletagmanager" not in html
    assert 'type="email"' not in html
    assert "/v1/" not in html
    assert len(html) < 2048


def test_pages_folder_holds_only_redirects_and_docs() -> None:
    files = sorted(p.relative_to(SITE).as_posix() for p in SITE.rglob("*") if p.is_file())
    assert files == ["README.md", "design.md", "index.html", "memo.html"]


def test_pages_redirect_targets_are_https() -> None:
    for page in REDIRECTS:
        html = (SITE / page).read_text(encoding="utf-8")
        for url in re.findall(r'(?:href|url)=\"?([^\" >]+)', html):
            assert url.startswith("https://"), (page, url)
