---
title: ERD Builder
emoji: 🗂️
colorFrom: blue
colorTo: purple
sdk: static
pinned: false
license: mit
---

# ERD Builder

An interactive Entity Relationship Diagram (ERD) builder that parses SQL DDL statements and visualizes database schemas with drag-and-drop functionality.

## Features

- **SQL Parser**: Upload or paste CREATE TABLE statements to automatically generate ERDs
- **Interactive Visualization**: Drag tables around, zoom, and pan through your schema
- **Relationship Detection**: Automatically detects and visualizes foreign key relationships
- **Column Details**: Shows column types, constraints (PK, FK, NOT NULL), and sizes
- **Auto Layout**: Built-in algorithm to automatically arrange tables in a clean layout
- **Self-Testing**: Includes comprehensive test suite that runs in the browser

## How to Use

1. **Load Sample**: Click "Load Sample SQL" to see an example schema
2. **Paste SQL**: Replace the sample with your own CREATE TABLE statements
3. **Parse**: Click "Parse & Render" to generate the ERD
4. **Layout**: Use "Auto Layout" to automatically arrange tables
5. **Interact**: Drag tables, zoom with mouse wheel, and explore your schema

## Supported SQL Features

- Primary keys (inline and table-level)
- Foreign keys (inline and table-level) 
- Multi-column constraints
- Column types and sizes
- NOT NULL constraints
- Quoted identifiers and schema-qualified names

## Technical Details

Built with React, TypeScript, and @xyflow/react for the interactive diagram functionality. The SQL parser handles complex DDL statements and the layout algorithm arranges tables without external dependencies.

## Demo

Try it out by pasting your SQL schema or using the sample data provided!