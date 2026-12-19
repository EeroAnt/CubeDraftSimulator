"""Printing one player's pool in the cube manager (Database_Content_Service, "Print a draft").

Kept with the Flask tests to use the same throwaway database and seed cube,
like extra_packs_test.py.
"""
import sys
import types
from pathlib import Path

DCS_DIR = Path(__file__).resolve().parents[2] / "Database_Content_Service"
if str(DCS_DIR) not in sys.path:
	sys.path.insert(0, str(DCS_DIR))

# database_functions imports the Scryfall fetcher, which needs requests at
# import time only. It is not a Flask requirement, and these tests never call it.
sys.modules.setdefault("requests", types.ModuleType("requests"))

from operations.database_functions import player_pool_filename, print_player_pool  # noqa: E402
from operations.print_draft_ui import print_player_pool_ui  # noqa: E402

DRAFT_ID = "abcd"


def add_draft(db, draft_id, picks):
	"""picks: {username: [card names]}. Returns nothing; inserts rows into drafts."""
	with db.cursor() as cur:
		for seat, (username, names) in enumerate(picks.items()):
			for name in names:
				cur.execute("SELECT id FROM cards WHERE name = %s", (name,))
				cur.execute(
					"INSERT INTO drafts (draft_id, card_id, seat, username) VALUES (%s, %s, %s, %s)",
					(draft_id, cur.fetchone()[0], f"s{seat}", username),
				)


def test_prints_only_that_players_cards_by_name(cursor, db, tmp_path):
	add_draft(db, DRAFT_ID, {
		"alice": ["Test Red Card 03", "Test Commander 02", "Test Land 01", "Test Artifact 05"],
		"bob": ["Test Red Card 04", "Test Commander 03"],
	})
	# The same player in another draft must not show up.
	add_draft(db, "zzzz", {"alice": ["Test Blue Card 01"]})

	names = print_player_pool(cursor, DRAFT_ID, "alice")

	expected = ["Test Artifact 05", "Test Commander 02", "Test Land 01", "Test Red Card 03"]
	assert names == expected
	assert (tmp_path / "pool_abcd_alice.txt").read_text(encoding="utf-8") == "\n".join(expected) + "\n"


def test_unknown_player_writes_nothing(cursor, db, tmp_path):
	add_draft(db, DRAFT_ID, {"alice": ["Test Land 01"]})
	assert print_player_pool(cursor, DRAFT_ID, "nobody") == []
	assert not list(tmp_path.glob("pool_*"))


def test_filename_is_safe_on_windows():
	assert player_pool_filename("abcd", 'a/b:c d?') == "pool_abcd_a_b_c_d_.txt"


def test_ui_lists_players_and_forgives_case(cursor, db, tmp_path, monkeypatch, capsys):
	add_draft(db, DRAFT_ID, {"Alice": ["Test Land 01", "Test Land 02"], "bob": ["Test Land 03"]})
	answers = iter([DRAFT_ID, "alice"])
	monkeypatch.setattr("builtins.input", lambda prompt="": next(answers))

	print_player_pool_ui(cursor)

	out = capsys.readouterr().out
	assert "Players: Alice, bob" in out
	assert "Test Land 01\nTest Land 02\n" in out
	assert "2 cards. Wrote pool_abcd_Alice.txt." in out
	assert (tmp_path / "pool_abcd_Alice.txt").exists()


def test_ui_unknown_draft(cursor, monkeypatch, capsys):
	monkeypatch.setattr("builtins.input", lambda prompt="": "nope")
	print_player_pool_ui(cursor)
	assert "No draft with ID nope." in capsys.readouterr().out
