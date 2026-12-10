"""Draft setup (pools -> packs -> dealt rounds -> JSON) against the seeded test cube."""
import json
from pathlib import Path

from src.operations.draft.cube_size_checks import check_cube_size
from src.operations.draft.draft_setup import setup_draft
from Tests.support.specs import make_specs

PLAYERS = 4
ROUNDS = 3


def read_draft_json(identifier):
	return json.loads(Path(f"templates/draft{identifier}.json").read_text())


def test_successful_setup_returns_packs(db, cursor):
	specs = make_specs(PLAYERS, ROUNDS)
	commander_packs, normal_packs, errors = setup_draft(specs, "pytest", cursor, db)

	assert errors == []
	assert len(commander_packs) == PLAYERS
	for pack in commander_packs.values():
		assert len(pack["cards"]) == 5
		assert all("Legendary" in card["types"] for card in pack["cards"])

	assert len(normal_packs) == PLAYERS * ROUNDS
	for pack in normal_packs.values():
		assert len(pack["cards"]) == 15
		assert pack["picks"] == []


def test_structured_packs_respect_color_ratios(db, cursor):
	specs = make_specs(PLAYERS, ROUNDS)
	_, normal_packs, _ = setup_draft(specs, "pytest", cursor, db)
	for i in range(specs["number_of_structured_packs"]):
		draft_pools = [card["draft_pool"] for card in normal_packs[f"pack{i}"]["cards"]]
		for color in "WUBRG":
			assert draft_pools.count(color) <= specs["generic_ratio"]


def test_setup_writes_dealt_draft_json(db, cursor):
	setup_draft(make_specs(PLAYERS, ROUNDS), "pytest", cursor, db)
	draft = read_draft_json("pytest")

	assert draft["state"] == "Setup Complete"
	assert sorted(draft["table"]) == [f"seat{i}" for i in range(PLAYERS)]
	tokens = [seat["token"] for seat in draft["table"].values()]
	assert all(len(token) == 4 for token in tokens)

	assert sorted(draft["rounds"], key=int) == [str(i) for i in range(ROUNDS + 1)]
	assert len(draft["rounds"]["0"]) == PLAYERS
	for round_number in range(1, ROUNDS + 1):
		packs = draft["rounds"][str(round_number)]
		assert len(packs) == PLAYERS
		assert all(len(pack["cards"]) == 15 for pack in packs.values())


def test_every_card_is_dealt_at_most_once(db, cursor):
	setup_draft(make_specs(PLAYERS, ROUNDS), "pytest", cursor, db)
	draft = read_draft_json("pytest")
	ids = [card["id"] for packs in draft["rounds"].values() for pack in packs.values() for card in pack["cards"]]
	assert len(ids) == PLAYERS * 5 + PLAYERS * ROUNDS * 15
	assert len(ids) == len(set(ids))


def test_setup_without_commander_packs(db, cursor):
	commander_packs, _, errors = setup_draft(make_specs(PLAYERS, ROUNDS, commander_packs=False), "pytest", cursor, db)
	assert errors == []
	assert commander_packs is None
	assert sorted(read_draft_json("pytest")["rounds"], key=int) == [str(i) for i in range(1, ROUNDS + 1)]


def test_cube_size_check_passes_when_cube_is_big_enough(cursor):
	assert check_cube_size(make_specs(PLAYERS, ROUNDS), cursor) == []


def test_cube_too_small(cursor):
	# 9 players x 8 rounds needs 60 structured packs (900 cards); the seed cube has 200 active cards.
	assert check_cube_size(make_specs(9, 8), cursor) == ["Cube size is too small."]


def test_single_pool_too_small(cursor):
	# Three lands per pack needs 30 lands; the seed cube has 20.
	assert check_cube_size(make_specs(PLAYERS, ROUNDS, land_ratio=3), cursor) == ["Land pool size is too small."]


def test_inactive_cards_do_not_count_towards_cube_size(cursor):
	from src.operations.database.queries.setup_queries import cube_size_query, pool_size_query

	cursor.execute(cube_size_query())
	assert cursor.fetchone()[0] == 200  # 202 cards seeded, 2 inactive
	cursor.execute(pool_size_query(), ("W",))
	assert cursor.fetchone()[0] == 20  # plus 1 inactive white card


def test_failed_setup_writes_failure_json(db, cursor):
	_, _, errors = setup_draft(make_specs(9, 8), "pytest", cursor, db)
	assert errors == ["Cube size is too small."]
	assert read_draft_json("pytest") == {"state": "Setup Failed", "errors": errors}
