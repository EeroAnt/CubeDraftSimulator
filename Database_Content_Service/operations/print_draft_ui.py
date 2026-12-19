from operations.database_functions import print_draft_contents, print_player_pool, player_pool_filename
from operations.extra_packs import extra_packs_ui

DRAFTS_QUERY = """SELECT draft_id, string_agg(DISTINCT username, ', ' ORDER BY username) AS users
FROM Drafts
GROUP BY draft_id
ORDER BY draft_id;
"""

DRAFT_EXISTS_QUERY = "SELECT 1 FROM Drafts WHERE draft_id = %s LIMIT 1;"

DRAFT_USERS_QUERY = "SELECT DISTINCT username FROM Drafts WHERE draft_id = %s ORDER BY username;"

def print_draft_ui(cursor):
    print("Print a draft\n")
    instructions = """  1: List all drafts
  2: Print a draft
  3: Print one player's pool (card names only)
  0: Exit
"""
    print(instructions)
    choice = input("Enter your choice: ")
    while choice != "0":
        if choice == "1":
            cursor.execute(DRAFTS_QUERY)
            drafts = cursor.fetchall()
            print("\nDrafts:")
            for draft in drafts:
                print(f"Draft ID: {draft[0]}, Users: {draft[1]}")
        elif choice == "2":
            draft_id = input("Enter the draft ID you want to print: ").strip()
            cursor.execute(DRAFT_EXISTS_QUERY, (draft_id,))
            if cursor.fetchone() is None:
                print(f"No draft with ID {draft_id}.")
            else:
                extra_packs = extra_packs_ui(cursor, draft_id)
                print_draft_contents(cursor, draft_id, extra_packs)
                print(f"Wrote draft_{draft_id}.txt.")
        elif choice == "3":
            print_player_pool_ui(cursor)
        else:
            print("Invalid choice.")
        print("\n" + "-" * 40 + "\n")
        print(instructions)
        choice = input("Enter your choice: ")

def print_player_pool_ui(cursor):
    draft_id = input("Enter the draft ID: ").strip()
    cursor.execute(DRAFT_USERS_QUERY, (draft_id,))
    usernames = [row[0] for row in cursor.fetchall()]
    if not usernames:
        print(f"No draft with ID {draft_id}.")
        return
    print("Players: " + ", ".join(usernames))
    username = input("Enter the username: ").strip()
    if username not in usernames:
        # Usernames are stored as typed in the app; forgive a case difference.
        matches = [name for name in usernames if name.lower() == username.lower()]
        if len(matches) != 1:
            print(f"No player {username} in draft {draft_id}.")
            return
        username = matches[0]
    names = print_player_pool(cursor, draft_id, username)
    print()
    print("\n".join(names))
    print(f"\n{len(names)} cards. Wrote {player_pool_filename(draft_id, username)}.")
