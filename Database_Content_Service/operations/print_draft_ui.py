from operations.database_functions import print_draft_contents
from operations.extra_packs import extra_packs_ui

DRAFTS_QUERY = """SELECT draft_id, string_agg(DISTINCT username, ', ' ORDER BY username) AS users
FROM Drafts
GROUP BY draft_id
ORDER BY draft_id;
"""

DRAFT_EXISTS_QUERY = "SELECT 1 FROM Drafts WHERE draft_id = %s LIMIT 1;"

def print_draft_ui(cursor):
    print("Print a draft\n")
    instructions = """  1: List all drafts
  2: Print a draft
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
        else:
            print("Invalid choice.")
        print("\n" + "-" * 40 + "\n")
        print(instructions)
        choice = input("Enter your choice: ")