"""A small, made-up cube for the integration tests.

Every card here is invented ("Test White Card 01" and so on). None of it comes
from the real cube or from production data. Sizes are chosen so a 4-player,
3-round draft with the default ratios fits exactly in some pools, which makes
"not enough cards" bugs show up quickly.
"""

COLORS = {"W": "White", "U": "Blue", "B": "Black", "R": "Red", "G": "Green"}

# Active cards per draft pool, commanders not included.
POOL_SIZES = {"W": 20, "U": 20, "B": 20, "R": 20, "G": 20, "L": 20, "C": 30, "M": 30}
# Legendary multicolored cards that are also listed in the commanders table.
COMMANDER_COUNT = 20
# Inactive cards, which must never show up in a draft.
INACTIVE_CARDS = [("W", "Retired White Card"), ("M", "Retired Multi Card")]

MULTI_IDENTITIES = ["WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU"]


def _image(slug):
	return f"https://example.invalid/cards/{slug}.jpg"


def _card(name, mv, identity, types, text, pool, active=True, backside=False):
	slug = name.lower().replace(" ", "-")
	return {
		"name": name,
		"mv": mv,
		"color_identity": identity,
		"types": types,
		"oracle_text": text,
		"image_url": _image(slug),
		"backside_image_url": _image(slug + "-back") if backside else None,
		"draft_pool": pool,
		"active": active,
	}


def cards():
	"""All seed cards except commanders, as dicts."""
	result = []
	for pool, color in COLORS.items():
		for i in range(1, POOL_SIZES[pool] + 1):
			# A few cards carry typographic characters that the API normalizes.
			text = "Flying — test text." if i == 1 else f"Test ability {i}."
			result.append(_card(f"Test {color} Card {i:02d}", i % 7, pool, "Creature — Tester", text, pool, backside=(i == 2)))
	for i in range(1, POOL_SIZES["L"] + 1):
		result.append(_card(f"Test Land {i:02d}", 0, "", "Land", "Tap: add one mana.", "L"))
	for i in range(1, POOL_SIZES["C"] + 1):
		result.append(_card(f"Test Artifact {i:02d}", i % 6, "", "Artifact", "“A test quote.”", "C"))
	for i in range(1, POOL_SIZES["M"] + 1):
		identity = MULTI_IDENTITIES[i % len(MULTI_IDENTITIES)]
		result.append(_card(f"Test Multi Card {i:02d}", 2 + i % 4, identity, "Instant", "Test spell.", "M"))
	for pool, name in INACTIVE_CARDS:
		result.append(_card(name, 1, pool if pool != "M" else "WU", "Sorcery", "Retired.", pool, active=False))
	return result


def commanders():
	result = []
	for i in range(1, COMMANDER_COUNT + 1):
		identity = MULTI_IDENTITIES[i % len(MULTI_IDENTITIES)]
		result.append(_card(f"Test Commander {i:02d}", 3 + i % 3, identity, "Legendary Creature — Leader", "Test leader.", "M"))
	return result


def seed(conn):
	"""Insert the seed cube into an empty database created from schema.sql."""
	columns = ["name", "mv", "color_identity", "types", "oracle_text", "image_url", "backside_image_url", "draft_pool", "active"]
	insert = f"INSERT INTO cards ({', '.join(columns)}) VALUES ({', '.join(['%s'] * len(columns))}) RETURNING id"
	with conn, conn.cursor() as cur:
		for card in cards():
			cur.execute(insert, [card[c] for c in columns])
		for card in commanders():
			cur.execute(insert, [card[c] for c in columns])
			cur.execute("INSERT INTO commanders (card_id) VALUES (%s)", (cur.fetchone()[0],))
