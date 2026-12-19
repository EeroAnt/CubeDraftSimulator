from operations.card_json_fetcher import fetch_card_json
from operations.read_txt import read_txt_file
from operations.extra_packs import pack_label
from time import sleep
import re

def search_cards(cursor, query, choice):
	choices = {
		1 : "name",
		2 : "types",
		3 : "oracle_text"
	}
	cursor.execute(f"SELECT id, name, draft_pool, case when cards.id=card_id then 'yes' else 'no' end as commander, active FROM cards LEFT JOIN commanders on cards.id=card_id WHERE {choices[choice]} LIKE %s", (query,))
	cards = cursor.fetchall()
	if len(cards) == 0:
		print("No cards found.")
	elif len(cards) > 100:
		print(f"Too many cards found ({len(cards)}). Please refine your search.")
	else:
		print("{:<6} {:<40} {:<10} {:<9} {:<6}".format("id", "name", "draft pool", "commander", "active"))
		for card in cards:
			print("{:<6} {:<40} {:<10} {:<9} {:<6}".format(card[0], card[1][:40], card[2], card[3], card[4]))
		return cards

def update_draft_pool(cursor, card_id):
	cursor.execute("SELECT name, draft_pool FROM Cards WHERE id = %s;", (card_id,))
	card = cursor.fetchone()
	if card != None:
		draft_pool = input(f"Enter the new draft pool for {card[0]} ({card[1]}) (0 to cancel): ")
		if draft_pool == "0":
			print("Operation cancelled.")
			return
		cursor.execute("BEGIN;")
		cursor.execute("UPDATE Cards SET draft_pool = %s WHERE id = %s;", (draft_pool, card_id))
		cursor.execute("COMMIT;")
		print(f"{card[1]} has been updated.")
	else:
		print("Card not found.")
	return

def check_card(cursor, cardname):
    cursor.execute("SELECT active FROM Cards WHERE name = %s;", (cardname,))
    card = cursor.fetchone()
    
    if card is None:
        return True  # Card not present at all
    elif not card[0]:
        return "inactive"  # Card exists but is inactive
    else:
        return False  # Card exists and is active

def add_card(cursor, cardname, predetermined_draft_pool=None):
	card = fetch_card_json(cardname, predetermined_draft_pool)
	if card == None:
		print(f"{cardname} not found.")
		return
	card_status = check_card(cursor, cardname)
	if not card_status:
		print(f"{cardname} is already active in the database.")
		return
	elif card_status == "inactive":
		print(f"{cardname} has been removed from the cube earlier")
		add_anyway = input("Would you like to add it back? (y/n)")
		if add_anyway == "y":
			print(f"Reactivating {card['name']}")
			try:
				cursor.execute("BEGIN;")
				cursor.execute("""
            UPDATE cards
            SET active = true
            WHERE name = %s;
        """, (card["name"],))
				cursor.execute("COMMIT;")
			except Exception as e:
				cursor.execute("ROLLBACK;")
				print(f"Error reactivating {card['name']}: {e}")
		return
	try:
		cursor.execute("BEGIN;")
		cursor.execute("""INSERT INTO
				Cards(
					name,
					mv,
					color_identity,
					types,
					oracle_text,
					image_url,
					backside_image_url,
					draft_pool
				)
				VALUES
					(%s, %s, %s, %s, %s, %s, %s, %s);""",
				(
					card["name"],
					card["mana_value"],
					card["color_identity"],
					card["types"],
					card["oracle_text"],
					card["image_url"],
					card["backside_image_url"],
					card["draft_pool"]
				)
		)
		cursor.execute("COMMIT;")
		print(f"{card['name']} has been added to the database.")
	except Exception as e:
		cursor.execute("ROLLBACK;")
		print(f"Error adding {card['name']}: {e}")

def add_multiple_cards(cursor):
	predetermined_draft_pool = input("Enter the draft pool for all unclear cards (M, L, C, U, W, B, R, G) (Enter to skip): ")
	if not predetermined_draft_pool:
		predetermined_draft_pool = None
	cards = read_txt_file("cards.txt")
	for card in cards:
		sleep(0.12)
		add_card(cursor, card, predetermined_draft_pool)
	return

def remove_card(cursor, card_id):
	cursor.execute("SELECT * FROM Cards WHERE id = %s;", (card_id,))
	card = cursor.fetchone()
	if card != None:
		confirmation = input(f"Are you sure you want to delete {card[1]}? (y/n)")
		if confirmation == "y":
			remove_commander(cursor, card_id)
			cursor.execute("BEGIN;")
			cursor.execute("UPDATE cards SET active = false WHERE id = %s;", (card_id,))
			cursor.execute("COMMIT;")
			print(f"{card[1]} has been deleted.")
	else:
		print("Card not found.")
	return

def remove_multiple_cards(cursor):
	cards = read_txt_file("delete.txt")
	for card in cards:
		print(card)
		cursor.execute("SELECT * FROM Cards WHERE name LIKE %s;", ('%'+card+'%',))
		thingy = cursor.fetchall()
		if len(thingy) == 1:
			print(thingy[0][0])
			card_id = thingy[0][0]
			remove_card(cursor, card_id)
		else:
			print(f"{card} not found.")

def add_commander(cursor, card_id):
	cursor.execute("SELECT * FROM Cards WHERE id = %s;", (card_id,))
	card = cursor.fetchone()
	if card != None:
		try:
			cursor.execute("BEGIN;")
			cursor.execute("INSERT INTO Commanders(card_id) VALUES (%s);", (card_id,))
			cursor.execute("COMMIT;")
			print(f"{card[1]} has been added as a commander.")
		except:
			print(f"{card[1]} is already a commander.")
	else:
		print("Card not found.")
	return

def add_multiple_commanders(cursor):
	cards = read_txt_file("commanders.txt")
	for card in cards:
		print(card)
		cursor.execute("ROLLBACK;")
		cursor.execute("SELECT * FROM Cards WHERE name LIKE %s;", ('%'+card+'%',))
		thingy = cursor.fetchall()
		if len(thingy) == 1:
			card_id = thingy[0][0]
			add_commander(cursor, card_id)
		else:
			print(f"{card} not found.")
		cursor.execute("ROLLBACK;")
	return

def remove_commander(cursor, card_id):
	cursor.execute("SELECT * FROM Cards WHERE id = %s;", (card_id,))
	card = cursor.fetchone()
	if card != None:
		cursor.execute("SELECT * FROM Commanders WHERE card_id = %s;", (card_id,))
		commander = cursor.fetchone()
		if commander == None:
			print("Card is not a commander.")
			return
		cursor.execute("BEGIN;")
		cursor.execute("DELETE FROM Commanders WHERE card_id = %s;", (card_id,))
		cursor.execute("COMMIT;")
		print(f"{card[1]} has been removed as a commander.")
	else:
		print("Card not found.")
	return

def print_cube_contents(cursor):
	cursor.execute("SELECT name, cards.id FROM Commanders LEFT JOIN Cards ON Commanders.card_id = Cards.id ORDER BY name;")
	commanders = cursor.fetchall()
	with open("cube.md", "w") as file:
		file.write("### Commanders\n\n")
		for commander in commanders:
			file.write("- " + commander[0] + "\n")
	
	commander_ids = [commander[1] for commander in commanders]

	cursor.execute("SELECT name, draft_pool FROM Cards WHERE id not in %s AND active = true ORDER BY draft_pool, name;", (tuple(commander_ids),))
	cards = cursor.fetchall()
	draft_pools = {
		"M" : "Multicolor",
		"L" : "Lands",
		"C" : "Colorless",
		"U" : "Blue",
		"W" : "White",
		"B" : "Black",
		"R" : "Red",
    "G" : "Green"
	}
	pool_before = ""
	with open("cube.md", "a") as file:
		for card in cards:
			if card[1] != pool_before:
				file.write("\n### " + draft_pools[card[1]] + "\n\n")
				pool_before = card[1]
			file.write("- " + card[0] + "\n")

	return

def inspect_cube_contents(cursor):
	pools = {
		"M" : "Multicolor",
		"L" : "Lands",
		"C" : "Colorless",
		"U" : "Blue",
		"W" : "White",
		"B" : "Black",
		"R" : "Red",
		"G" : "Green"
	}
	cursor.execute("SELECT count(*) FROM cards WHERE active = true;")
	total_cards = cursor.fetchone()
	print(f"Total cards in cube: {total_cards[0]}")
	cursor.execute("SELECT count(*), draft_pool FROM cards WHERE active = true GROUP BY draft_pool ORDER BY count(*) desc;")
	draft_pools = cursor.fetchall()
	print("Pool sizes:")
	for pool in draft_pools:
		print("{:<5} {}".format(pool[0], pools[pool[1]]))

	cursor.execute("SELECT count(*), color_identity FROM cards WHERE draft_pool LIKE 'M' AND active = true GROUP BY color_identity ORDER BY count(*) desc;")
	multi_ratios = cursor.fetchall()
	print("\n")
	print("Color distribution in multicolor cards:")
	for ratio in multi_ratios:
		print("{:<5} {}".format(ratio[0], ratio[1]))

	cursor.execute("SELECT count(*) FROM commanders;")
	commanders = cursor.fetchone()
	print("\n")
	print(f"Amount of commanders: {commanders[0]}")
	cursor.execute("SELECT count(*), color_identity FROM commanders LEFT JOIN cards ON commanders.card_id = cards.id GROUP BY color_identity ORDER BY count(*) desc;")
	commander_ratios = cursor.fetchall()
	print("\n")
	print("Color distribution in commander pool:")
	for ratio in commander_ratios:
		print("{:<5} {}".format(ratio[0], ratio[1]))
		
DRAFT_ENTRIES_CTE = """
    WITH entries(card_id, label) AS (
        SELECT card_id, username FROM Drafts WHERE draft_id = %s
        UNION ALL
        SELECT * FROM unnest(%s::int[], %s::text[])
    )
"""

def print_draft_contents(cursor, draft_id, extra_packs=None):
    """Write draft_<draft_id>.txt in the order the physical cube is stored.

    Each card shows who drafted it. Cards of extra packs (lists of card ids)
    are woven into the same order and show their pack ("Pack 1", ...) instead.
    """
    extra_ids = []
    extra_labels = []
    for index, pack in enumerate(extra_packs or []):
        for card_id in pack:
            extra_ids.append(card_id)
            extra_labels.append(pack_label(index))
    params = (draft_id, extra_ids, extra_labels)

    # Commanders first
    cursor.execute(DRAFT_ENTRIES_CTE + """
        SELECT c.name, e.label
        FROM entries e
        JOIN Commanders cm ON e.card_id = cm.card_id
        JOIN Cards c ON cm.card_id = c.id
        ORDER BY c.name;
    """, params)
    commanders = cursor.fetchall()

    with open(f"draft_{draft_id}.txt", "w") as file:
        for name, label in commanders:
            file.write(f"    {name:<35} {label}\n")

    # Then the other cards
    cursor.execute(DRAFT_ENTRIES_CTE + """
        SELECT c.name, c.draft_pool, e.label
        FROM entries e
        JOIN Cards c ON e.card_id = c.id
        WHERE e.card_id NOT IN (
            SELECT card_id FROM Commanders
        )
        ORDER BY c.draft_pool, c.name;
    """, params)
    cards = cursor.fetchall()

    with open(f"draft_{draft_id}.txt", "a") as file:
        for name, draft_pool, label in cards:
            file.write(f"{draft_pool:<3} {name:<35} {label}\n")

    return

PLAYER_POOL_QUERY = """
    SELECT c.name
    FROM Drafts d
    JOIN Cards c ON d.card_id = c.id
    WHERE d.draft_id = %s AND d.username = %s
    ORDER BY c.name;
"""

def player_pool_filename(draft_id, username):
    """pool_<draft_id>_<username>.txt, with characters Windows does not allow in file names replaced."""
    safe = re.sub(r'[\\/:*?"<>|\s]', "_", username)
    return f"pool_{draft_id}_{safe}.txt"

def print_player_pool(cursor, draft_id, username):
    """Write the card names one player drafted, one per line, for pasting into Cockatrice or similar.

    Returns the names (empty if the player has no cards in the draft).
    """
    cursor.execute(PLAYER_POOL_QUERY, (draft_id, username))
    names = [row[0] for row in cursor.fetchall()]
    if names:
        with open(player_pool_filename(draft_id, username), "w", encoding="utf-8") as file:
            file.write("\n".join(names) + "\n")
    return names