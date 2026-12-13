"""POST /draftdata: storing finished drafts in the test database."""
import pytest


@pytest.fixture
def card_ids(db):
	with db.cursor() as cur:
		cur.execute("SELECT id FROM cards WHERE active ORDER BY id LIMIT 40")
		return [row[0] for row in cur.fetchall()]


def rows(db, query):
	with db.cursor() as cur:
		cur.execute(query)
		return cur.fetchall()


def payload(card_ids, decision=True):
	return {
		"draftDataDecision": decision,
		"packs": [card_ids[0:15], card_ids[15:30], card_ids[30:35]],
		"pools": [
			{"draftToken": "dr01", "seatToken": "s001", "username": "alice", "cards": card_ids[0:3]},
			{"draftToken": "dr01", "seatToken": "s002", "username": "bob", "cards": card_ids[3:5]},
		],
	}


def test_stores_packs_and_pools(client, db, card_ids):
	response = client.post("/draftdata", json=payload(card_ids))
	assert response.status_code == 200
	assert response.get_data(as_text=True) == "success"

	packs = rows(db, "SELECT pick1, pick2, pick3, pick4, pick5, pick6, pick7, pick8, pick9, pick10, pick11, pick12, pick13, pick14, pick15 FROM picked_packs ORDER BY id")
	assert [list(pack) for pack in packs] == [card_ids[0:15], card_ids[15:30]]

	commander_packs = rows(db, "SELECT pick1, pick2, pick3, pick4, pick5 FROM picked_commander_packs")
	assert [list(pack) for pack in commander_packs] == [card_ids[30:35]]

	drafts = rows(db, "SELECT draft_id, card_id, seat, username FROM drafts ORDER BY seat, card_id")
	assert drafts == [("dr01", c, "s001", "alice") for c in card_ids[0:3]] + [("dr01", c, "s002", "bob") for c in card_ids[3:5]]


def test_without_consent_only_pools_are_stored(client, db, card_ids):
	client.post("/draftdata", json=payload(card_ids, decision=False))
	assert rows(db, "SELECT count(*) FROM picked_packs") == [(0,)]
	assert rows(db, "SELECT count(*) FROM picked_commander_packs") == [(0,)]
	assert rows(db, "SELECT count(*) FROM drafts") == [(5,)]


def test_missing_decision_defaults_to_no_packs(client, db, card_ids):
	data = payload(card_ids)
	del data["draftDataDecision"]
	client.post("/draftdata", json=data)
	assert rows(db, "SELECT count(*) FROM picked_packs") == [(0,)]
	assert rows(db, "SELECT count(*) FROM drafts") == [(5,)]


def test_bad_rows_are_skipped_and_the_rest_are_stored(client, db, card_ids):
	data = payload(card_ids, decision=False)
	data["pools"][0]["cards"] = [card_ids[0], 999999, card_ids[1]]  # 999999 is not a card
	data["pools"][1]["username"] = "x" * 17  # longer than the column allows
	response = client.post("/draftdata", json=data)
	assert response.get_data(as_text=True) == "success"
	assert rows(db, "SELECT card_id FROM drafts ORDER BY card_id") == [(card_ids[0],), (card_ids[1],)]


def test_duplicate_pick_is_skipped(client, db, card_ids):
	data = payload(card_ids, decision=False)
	data["pools"][0]["cards"] = [card_ids[0], card_ids[0]]
	data["pools"] = data["pools"][:1]
	client.post("/draftdata", json=data)
	assert rows(db, "SELECT count(*) FROM drafts") == [(1,)]


def test_unreachable_database_returns_503_and_writes_nothing(client, db, card_ids, monkeypatch):
	import psycopg2
	from src.operations.database import send_draft_data as module

	def refuse():
		raise psycopg2.OperationalError("connection refused")

	monkeypatch.setattr(module, "connect_to_db", refuse)
	response = client.post("/draftdata", json=payload(card_ids))
	assert response.status_code == 503
	assert rows(db, "SELECT count(*) FROM drafts") == [(0,)]
