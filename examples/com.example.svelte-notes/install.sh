#!/bin/bash
# Creates the data folder and the database. Safe to run again.
set -e
D="${TRICK_APP_SUPPORT:-$HOME/app_support/com.example.svelte-notes}"
mkdir -p "$D"
python3 -c "import sqlite3,sys; sqlite3.connect(sys.argv[1]).execute('CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, text TEXT NOT NULL)')" "$D/data.db"
