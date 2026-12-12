from math import ceil


def make_specs(player_count, normal_rounds=8, commander_packs=True, multi_ratio=3, generic_ratio=2, colorless_ratio=3, land_ratio=2):
	"""Build draft specs the same way the API route in src/routes/routes.py does."""
	specs = {
		"player_count": player_count,
		"commander_packs": commander_packs,
		"normal_rounds": normal_rounds,
		"multi_ratio": multi_ratio,
		"generic_ratio": generic_ratio,
		"colorless_ratio": colorless_ratio,
		"land_ratio": land_ratio,
		"uncut_pack_size": multi_ratio + generic_ratio * 5 + colorless_ratio + land_ratio,
	}
	specs["number_of_structured_packs"] = ceil(15 * normal_rounds * player_count / specs["uncut_pack_size"])
	return specs
