"""Extra packs in the cube manager (Database_Content_Service, "Print a draft").

They live here, next to the draft setup tests, because they reuse the draft
setup's pack building (create_normal_packs) and need the same throwaway
database with the seed cube. Seed pools: W/U/B/R/G/L 20 cards each, C 30,
M 30 plus 20 multicolored commanders.
"""
import random
import sys
import types
from collections import Counter
from pathlib import Path

import pytest

DCS_DIR = Path(__file__).resolve().parents[2] / "Database_Content_Service"
if str(DCS_DIR) not in sys.path:
	sys.path.insert(0, str(DCS_DIR))

# database_functions imports the Scryfall fetcher, which needs requests at
# import time only. It is not a Flask requirement, and these tests never call it.
sys.modules.setdefault("requests", types.ModuleType("requests"))

from operations import extra_packs  # noqa: E402
from operations.database_functions import print_draft_contents  # noqa: E402

DRAFT_ID = "abcd"


def card_ids(db, where, params=()):
	with db.cursor() as cur:
		cur.execute(f"SELECT id FROM cards WHERE {where} ORDER BY id", params)
		return [row[0] for row in cur.fetchall()]


@pytest.fixture
def drafted(db):
	"""A recorded draft: 6 white cards, 4 commanders and 3 lands, split between two players."""
	white = card_ids(db, "draft_pool = 'W' AND active")[:6]
	commanders = card_ids(db, "id IN (SELECT card_id FROM commanders)")[:4]
	lands = card_ids(db, "draft_pool = 'L'")[:3]
	cards = white + commanders + lands
	with db.cursor() as cur:
		for i, card_id in enumerate(cards):
			seat, user = ("aaaa", "alice") if i % 2 == 0 else ("bbbb", "bob")
			cur.execute(
				"INSERT INTO drafts (draft_id, card_id, seat, username) VALUES (%s, %s, %s, %s)",
				(DRAFT_ID, card_id, seat, user),
			)
	return {"white": white, "commanders": commanders, "lands": lands, "all": cards}


def test_specs_match_the_draft_setup():
	specs = extra_packs.make_specs(4, multi_ratio=3, generic_ratio=2, colorless_ratio=3, land_ratio=2)
	assert specs["uncut_pack_size"] == 18
	# ceil(15 * 4 / 18)
	assert specs["number_of_structured_packs"] == 4


def test_ratio_errors():
	assert extra_packs.ratio_errors(dict(extra_packs.DEFAULT_RATIOS)) == []
	assert extra_packs.ratio_errors({"multi_ratio": 1, "generic_ratio": 2, "colorless_ratio": 1, "land_ratio": 1})
	assert extra_packs.ratio_errors({"multi_ratio": 5, "generic_ratio": 0, "colorless_ratio": 5, "land_ratio": 5})
	assert extra_packs.ratio_errors({"multi_ratio": -1, "generic_ratio": 3, "colorless_ratio": 1, "land_ratio": 1})


def test_available_cards_leave_out_the_draft_and_inactive_cards(cursor, db, drafted):
	available = extra_packs.fetch_available_cards(cursor, DRAFT_ID)

	assert len(available["W"]) == 20 - 6
	assert len(available["L"]) == 20 - 3
	# Commanders go with the multicolor pool: 30 multicolor + 20 commanders - 4 drafted.
	assert len(available["M"]) == 30 + 20 - 4
	every = [card for pool in available.values() for card in pool]
	assert not set(every) & set(drafted["all"])
	assert not set(every) & set(card_ids(db, "NOT active"))


def test_shortfalls_report_each_dry_pool(cursor, drafted):
	available = extra_packs.fetch_available_cards(cursor, DRAFT_ID)
	# 6 packs at the default ratios: ceil(90 / 18) = 5 structured packs, so
	# 10 cards from each color, 10 lands, 15 colorless, 15 multicolor. Fits.
	assert extra_packs.check_pool_sizes(available, extra_packs.make_specs(6, 3, 2, 3, 2)) == []

	# 4 packs, color ratio 4: ceil(60 / 23) = 3 structured packs, 12 per color.
	# White has 14 left, so that fits; lands at ratio 6 need 18 of 17.
	specs = extra_packs.make_specs(4, multi_ratio=3, generic_ratio=4, colorless_ratio=0, land_ratio=6)
	assert extra_packs.check_pool_sizes(available, specs) == [("Lands", 18, 17)]

	# 12 packs: ceil(180 / 18) = 10 structured packs, 20 per color. White
	# (14 left) is short by 6, lands (17 left) by 3; colorless needs exactly 30.
	specs = extra_packs.make_specs(12, 3, 2, 3, 2)
	shortfalls = extra_packs.check_pool_sizes(available, specs)
	assert ("White", 20, 14) in shortfalls
	assert ("Lands", 20, 17) in shortfalls
	assert ("Colorless", 30, 30) not in shortfalls
	assert "short by 6" in extra_packs.shortfall_report(shortfalls, specs)


def test_extra_packs_are_full_and_unique(cursor, drafted):
	available = extra_packs.fetch_available_cards(cursor, DRAFT_ID)
	specs = extra_packs.make_specs(6, 3, 2, 3, 2)
	packs = extra_packs.build_extra_packs(available, specs, rng=random.Random(1))

	assert len(packs) == 6
	assert all(len(pack) == 15 for pack in packs)
	every = [card for pack in packs for card in pack]
	assert len(every) == len(set(every))
	allowed = {card for pool in available.values() for card in pool}
	assert set(every) <= allowed


def test_print_draft_weaves_extra_packs_in(cursor, db, drafted, tmp_path):
	available = extra_packs.fetch_available_cards(cursor, DRAFT_ID)
	packs = extra_packs.build_extra_packs(available, extra_packs.make_specs(2, 3, 2, 3, 2), rng=random.Random(2))

	print_draft_contents(cursor, DRAFT_ID, packs)
	lines = (tmp_path / f"draft_{DRAFT_ID}.txt").read_text().splitlines()

	# Each line is a 3-wide pool column (or 4 spaces for commanders), the name
	# padded to 35 and the label.
	labels = Counter(line[40:] for line in lines)
	assert labels["Pack 1"] == 15
	assert labels["Pack 2"] == 15
	assert labels["alice"] + labels["bob"] == len(drafted["all"])
	assert len(lines) == 30 + len(drafted["all"])

	# Same order as without extra packs: commanders (no pool column) by name,
	# then the other cards by pool and name.
	commander_lines = [line for line in lines if line.startswith("    ")]
	assert lines[:len(commander_lines)] == commander_lines
	names = [line[4:39].rstrip() for line in commander_lines]
	assert names == sorted(names)
	rest = [(line[:3].strip(), line[4:39].rstrip()) for line in lines[len(commander_lines):]]
	assert rest == sorted(rest)


def test_print_draft_without_extra_packs_is_unchanged(cursor, drafted, tmp_path):
	print_draft_contents(cursor, DRAFT_ID)
	lines = (tmp_path / f"draft_{DRAFT_ID}.txt").read_text().splitlines()
	assert len(lines) == len(drafted["all"])
	assert sum(1 for line in lines if line.startswith("    ")) == len(drafted["commanders"])
	assert all(line.split()[-1] in ("alice", "bob") for line in lines)


def test_ui_goes_back_when_pools_run_dry(cursor, drafted, monkeypatch, capsys):
	answers = iter([
		"12", "", "", "", "",   # 12 packs at default ratios: too many
		"3", "", "", "", "",    # 3 packs: fits
	])
	monkeypatch.setattr("builtins.input", lambda prompt="": next(answers))

	packs = extra_packs.extra_packs_ui(cursor, DRAFT_ID)

	out = capsys.readouterr().out
	assert "White" in out and "short by 6" in out
	assert len(packs) == 3


def test_ui_with_no_extra_packs(cursor, drafted, monkeypatch):
	monkeypatch.setattr("builtins.input", lambda prompt="": "")
	assert extra_packs.extra_packs_ui(cursor, DRAFT_ID) == []
