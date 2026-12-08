---
name: com.example.svelte-notes
description: Keeps short notes the user asks Pana to remember, and shows them in a list.
---

# Svelte Notes

- Event `note_added` `{ text: string }`: save a note. Use when the user says "note that…" or "remember…".
- Event `note_removed` `{ id: integer }`: delete a note. Ask the user first, naming the note.
- Query `list_notes`: `{ ok, items: [{ id, text }] }`, oldest first. Use before answering "what are my notes?" and to find an id before removing.

The screen lists the notes. The user can remove one there after confirming; new notes come from chat.
