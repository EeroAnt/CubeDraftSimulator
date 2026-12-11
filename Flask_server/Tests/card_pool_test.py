"""Pool generation against the seeded test cube (Tests/support/seed.py)."""
import pytest

from src.operations.draft.pool_generation import generate_pools
from Tests.support.seed import COMMANDER_COUNT, INACTIVE_CARDS, POOL_SIZES
from Tests.support.specs import make_specs

# 4 players x 3 rounds with default ratios needs 10 structured packs:
# 20 cards per color, 20 lands, 30 colorless and 30 multicolored cards.
SPECS = make_specs(player_count=4, normal_rounds=3)
GENERIC_POOLS = [("white", "W"), ("blue", "U"), ("black", "B"), ("red", "R"), ("green", "G")]


@pytest.fixture
def pools(db, cursor):
	return generate_pools(SPECS, cursor, db)


@pytest.fixture
def pools_without_commanders(db, cursor):
	return generate_pools(make_specs(player_count=4, normal_rounds=3, commander_packs=False), cursor, db)


def all_cards(pools):
	return [card for pool in pools.values() for card in pool]


def test_structured_pack_count_matches_seed_sizes():
	assert SPECS["number_of_structured_packs"] == 10


def test_amount_of_commanders(pools):
	assert len(pools["commanders"]) == SPECS["player_count"] * 5 == COMMANDER_COUNT


def test_commanders_are_legendary(pools):
	for card in pools["commanders"]:
		assert "Legendary" in card["types"]


def test_amount_of_multicolored_cards(pools):
	assert len(pools["multicolored"]) == SPECS["number_of_structured_packs"] * SPECS["multi_ratio"]


def test_no_commanders_in_multicolored_pool(pools):
	commander_ids = {card["id"] for card in pools["commanders"]}
	assert commander_ids.isdisjoint(card["id"] for card in pools["multicolored"])


def test_multicolored_pool_works_without_commanders(pools_without_commanders):
	assert "commanders" not in pools_without_commanders
	assert len(pools_without_commanders["multicolored"]) == 30
	for card in pools_without_commanders["multicolored"]:
		assert card["draft_pool"] == "M"


@pytest.mark.parametrize("pool_name,pool_code", GENERIC_POOLS)
def test_color_pools(pools, pool_name, pool_code):
	assert len(pools[pool_name]) == SPECS["number_of_structured_packs"] * SPECS["generic_ratio"]
	for card in pools[pool_name]:
		assert card["draft_pool"] == pool_code


def test_land_and_colorless_pools(pools):
	assert len(pools["land"]) == POOL_SIZES["L"]
	assert len(pools["colorless"]) == POOL_SIZES["C"]
	assert {card["draft_pool"] for card in pools["land"]} == {"L"}
	assert {card["draft_pool"] for card in pools["colorless"]} == {"C"}


def test_inactive_cards_are_never_drawn(pools):
	inactive = {name for _, name in INACTIVE_CARDS}
	assert inactive.isdisjoint(card["name"] for card in all_cards(pools))


def test_no_card_is_drawn_twice(pools):
	ids = [card["id"] for card in all_cards(pools)]
	assert len(ids) == len(set(ids))


def test_card_dict_shape(pools):
	card = pools["white"][0]
	assert set(card) == {"id", "name", "mana_value", "color_identity", "types", "oracle_text", "image_url", "backside_image_url", "draft_pool"}


def test_text_fields_are_normalized(pools):
	for card in all_cards(pools):
		for field in ("name", "types", "oracle_text"):
			assert not any(ch in card[field] for ch in "—•“”‘’"), card
