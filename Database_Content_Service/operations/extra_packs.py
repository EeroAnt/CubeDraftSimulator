"""Extra packs for a finished draft, built from the cards the draft did not use.

After a few games players may want another round or two of drafting. The
packs are made the same way the draft setup does it (Flask_server's
create_normal_packs): structured packs are filled from each draft pool by the
given ratios, cut down to 15 cards, and the cut cards are shuffled into more
packs. There are no commander packs, so commanders go into the packs with the
rest of their draft pool (the commanders are curated multicolor legends, so
that is the multicolor pool).

Cards already in the draft (the drafts table) and inactive cards are never used.
"""
import random
import sys
from math import ceil
from pathlib import Path

# Reuse the draft setup's own pack building, so extra packs follow it exactly.
FLASK_DIR = Path(__file__).resolve().parents[2] / "Flask_server"
if str(FLASK_DIR) not in sys.path:
    sys.path.append(str(FLASK_DIR))

from src.operations.draft.packs import create_normal_packs  # noqa: E402

PACK_SIZE = 15

DEFAULT_RATIOS = {
    "multi_ratio": 4,
    "generic_ratio": 2,
    "colorless_ratio": 4,
    "land_ratio": 3,
}

RATIO_LABELS = {
    "multi_ratio": "multicolor",
    "generic_ratio": "each color (W, U, B, R, G)",
    "colorless_ratio": "colorless",
    "land_ratio": "land",
}

# draft_pool code -> (pool name used by create_normal_packs, ratio, readable name)
POOLS = {
    "W": ("white", "generic_ratio", "White"),
    "U": ("blue", "generic_ratio", "Blue"),
    "B": ("black", "generic_ratio", "Black"),
    "R": ("red", "generic_ratio", "Red"),
    "G": ("green", "generic_ratio", "Green"),
    "L": ("land", "land_ratio", "Lands"),
    "C": ("colorless", "colorless_ratio", "Colorless"),
    "M": ("multicolored", "multi_ratio", "Multicolor"),
}

AVAILABLE_CARDS_QUERY = """
SELECT id, draft_pool
FROM Cards
WHERE active = true
  AND id NOT IN (SELECT card_id FROM Drafts WHERE draft_id = %s)
ORDER BY id;
"""


def make_specs(pack_count, multi_ratio, generic_ratio, colorless_ratio, land_ratio):
    """Specs in the shape the draft setup uses (see Flask_server/src/routes/routes.py).

    The extra packs are one "round" for pack_count "players".
    """
    specs = {
        "player_count": pack_count,
        "normal_rounds": 1,
        "commander_packs": False,
        "multi_ratio": multi_ratio,
        "generic_ratio": generic_ratio,
        "colorless_ratio": colorless_ratio,
        "land_ratio": land_ratio,
        "uncut_pack_size": multi_ratio + generic_ratio * 5 + colorless_ratio + land_ratio,
    }
    specs["number_of_structured_packs"] = ceil(
        PACK_SIZE * specs["normal_rounds"] * specs["player_count"] / specs["uncut_pack_size"]
    )
    return specs


def ratio_errors(ratios):
    """Reasons the ratios cannot make packs, or an empty list."""
    errors = []
    if any(value < 0 for value in ratios.values()):
        errors.append("Ratios cannot be negative.")
    if ratios["generic_ratio"] < 1:
        errors.append("The color ratio must be at least 1.")
    uncut = (ratios["multi_ratio"] + ratios["generic_ratio"] * 5
             + ratios["colorless_ratio"] + ratios["land_ratio"])
    if uncut < PACK_SIZE:
        errors.append(f"The ratios make packs of {uncut} cards; they must add up to at least {PACK_SIZE}.")
    return errors


def fetch_available_cards(cursor, draft_id):
    """Active cards not used in the draft, grouped by draft pool: {"W": [card_id, ...], ...}."""
    cursor.execute(AVAILABLE_CARDS_QUERY, (draft_id,))
    available = {code: [] for code in POOLS}
    for card_id, draft_pool in cursor.fetchall():
        if draft_pool in available:
            available[draft_pool].append(card_id)
    return available


def check_pool_sizes(available, specs):
    """The draft setup's size checks (check_cube_size), with how short each pool is.

    Returns a list of (pool name, cards needed, cards left), empty if every
    pool has enough.
    """
    shortfalls = []
    structured = specs["number_of_structured_packs"]

    total_needed = structured * PACK_SIZE
    total_left = sum(len(cards) for cards in available.values())
    if total_left < total_needed:
        shortfalls.append(("Cube (all pools)", total_needed, total_left))

    for code, (_, ratio, label) in POOLS.items():
        needed = structured * specs[ratio]
        left = len(available[code])
        if left < needed:
            shortfalls.append((label, needed, left))
    return shortfalls


def shortfall_report(shortfalls, specs):
    lines = [
        f"Not enough cards left for {specs['player_count']} extra pack(s) with these ratios "
        f"({specs['number_of_structured_packs']} packs of {specs['uncut_pack_size']} cards before cutting to {PACK_SIZE}):"
    ]
    for label, needed, left in shortfalls:
        lines.append(f"  {label:<17} needs {needed:>4}, has {left:>4} left, short by {needed - left}")
    return "\n".join(lines)


def build_extra_packs(available, specs, rng=random):
    """Make the packs as the draft setup does. Returns a list of packs (lists of card ids).

    Call check_pool_sizes first: like the draft setup, this assumes every pool
    has enough cards.
    """
    pools = {}
    for code, (name, ratio, _) in POOLS.items():
        pools[name] = rng.sample(available[code], specs["number_of_structured_packs"] * specs[ratio])
    packs = create_normal_packs(pools, specs)
    pack_list = [packs[f"pack{i}"]["cards"] for i in range(specs["player_count"])]
    # deal_packs shuffles the structured packs and the cut-card packs together.
    rng.shuffle(pack_list)
    return pack_list


def pack_label(index):
    """How pack number index (0-based) is shown in the printed draft, in place of a username."""
    return f"Pack {index + 1}"


def _ask_int(prompt, default):
    while True:
        answer = input(f"{prompt} [{default}]: ").strip()
        if answer == "":
            return default
        try:
            return int(answer)
        except ValueError:
            print("Please enter a whole number.")


def print_available(available):
    print("Cards left outside this draft:")
    for code, (_, _, label) in POOLS.items():
        print(f"  {label:<11} {len(available[code])}")


def extra_packs_ui(cursor, draft_id):
    """Ask for extra packs and their ratios. Returns the packs, or [] for none."""
    available = fetch_available_cards(cursor, draft_id)
    ratios = dict(DEFAULT_RATIOS)
    pack_count = 0

    while True:
        pack_count = _ask_int("How many extra packs? (0 for none)", pack_count)
        if pack_count <= 0:
            return []

        print_available(available)
        print("Cards per pack from each pool before cutting to 15 (Enter keeps the value in brackets):")
        for key in DEFAULT_RATIOS:
            ratios[key] = _ask_int(f"  Ratio of {RATIO_LABELS[key]}", ratios[key])

        errors = ratio_errors(ratios)
        if errors:
            print("\n".join(errors))
            print("Try again.\n")
            continue

        specs = make_specs(pack_count, **ratios)
        shortfalls = check_pool_sizes(available, specs)
        if shortfalls:
            print(shortfall_report(shortfalls, specs))
            print("Try fewer packs or other ratios.\n")
            continue

        packs = build_extra_packs(available, specs)
        print(f"Made {len(packs)} extra pack(s) of {PACK_SIZE} cards.")
        return packs
