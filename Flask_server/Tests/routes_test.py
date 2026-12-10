"""The draft setup API route, through Flask's test client."""
import pytest

PLAYERS = 4
ROUNDS = 3


def draft_url(players=PLAYERS, identifier="abc", commander_packs=1, rounds=ROUNDS, multi=3, generic=2, colorless=3, land=2):
	return f"/{players}/{identifier}/{commander_packs}/{rounds}/{multi}/{generic}/{colorless}/{land}"


def test_draft_setup_returns_dealt_draft(client):
	response = client.get(draft_url())
	assert response.status_code == 200
	draft = response.get_json()
	assert draft["state"] == "Setup Complete"
	assert len(draft["table"]) == PLAYERS
	assert sorted(draft["rounds"], key=int) == ["0", "1", "2", "3"]
	assert all(len(pack["cards"]) == 5 for pack in draft["rounds"]["0"].values())
	for round_number in ("1", "2", "3"):
		assert len(draft["rounds"][round_number]) == PLAYERS
		assert all(len(pack["cards"]) == 15 for pack in draft["rounds"][round_number].values())


def test_draft_setup_without_commander_packs(client):
	draft = client.get(draft_url(commander_packs=0)).get_json()
	assert draft["state"] == "Setup Complete"
	assert sorted(draft["rounds"], key=int) == ["1", "2", "3"]


def test_draft_setup_reports_too_small_cube(client):
	response = client.get(draft_url(players=9, rounds=8))
	assert response.status_code == 200
	assert response.get_json() == {"state": "Setup Failed", "errors": ["Cube size is too small."]}


@pytest.mark.parametrize("players", ["0", "10", "abc"])
def test_invalid_player_count(client, players):
	response = client.get(draft_url(players=players))
	assert response.status_code == 400
	assert response.get_json() == "Invalid player count"


def test_identifier_too_long(client):
	response = client.get(draft_url(identifier="a" * 11))
	assert response.status_code == 400
	assert response.get_json() == "Invalid identifier"
