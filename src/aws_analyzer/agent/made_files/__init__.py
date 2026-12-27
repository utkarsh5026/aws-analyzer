"""
The files the agent makes for the user (save_file, toolkits/file_tools.py): CSV, TSV, JSON and JSON Lines, from data
that was read, never from what the model writes. The model only says where the rows are and which to keep; the code here
does the rest, so a number the model made up has no way into a file. All pure: no AWS, no model.

    tables.py   the rows in what a tool returned, an S3 file held or the user pasted (find_table, parse_text)
    recipe.py   which columns and rows of them to keep, in what order (FileRecipe, follow_recipe)
    writing.py  the file's bytes, read back and compared with the rows value by value (made_file), and AgentFile
"""

from __future__ import annotations

from .recipe import FileRecipe, follow_recipe
from .tables import SourceTable, find_table, join_tables, parse_text, pasted_data
from .writing import FILES_FOLDER, FILE_FORMATS, AgentFile, made_file, write_files

__all__ = ["FILES_FOLDER", "FILE_FORMATS", "AgentFile", "FileRecipe", "SourceTable", "find_table", "follow_recipe",
           "join_tables", "made_file", "parse_text", "pasted_data", "write_files"]
