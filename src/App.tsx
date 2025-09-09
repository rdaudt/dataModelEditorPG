import { useCallback, useEffect, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Position,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  Handle,
  useReactFlow,
  BackgroundVariant,
} from "@xyflow/react";
import type { Node, Edge, OnNodesChange, OnEdgesChange } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import * as htmlToImage from 'html-to-image';
import { useRef } from 'react';

/**
 * ERD Builder using @xyflow/react
 * - Upload or paste a SQL script with CREATE TABLE statements
 * - Parses tables, columns (name, type, size, nullability, PK/FK)
 * - Detects relationships from FK constraints and renders edges
 * - Edge endpoints are connected to specific PK/FK column handles
 * - Drag tables freely, or click Auto Layout (builtÃ¢â‚¬â€˜in, no external deps) to arrange
 *
 * Fixes:
 * - Use **named** import { ReactFlow } instead of default import to avoid React error #130 (null element type)
 * - Add nullÃ¢â‚¬â€˜safety to custom nodes (TableNode/ColumnRow) to guard against bad data
 * - Keep Ã¢â‚¬Å“no inferenceÃ¢â‚¬Â rule for FKÃ¢â€ â€™PK resolution per your spec
 */

// -----------------------------
// Utilities: Identifiers & IDs
// -----------------------------

function sanitizeIdPart(v: unknown): string {
  return String(v ?? "").replace(/[^a-zA-Z0-9_:.~-]/g, "_");
}
function colHandleId(side: string, colName: unknown): string {
  return `${side}-${sanitizeIdPart(colName)}`;
}

// -----------------------------
// Utilities: SQL Parsing
// -----------------------------

type Column = {
  name: string;
  type: string;
  size: string | null;
  notNull: boolean;
  pk: boolean;
  fk: boolean;
  references: { table: string; column: string | null } | null;
};

type Table = {
  name: string;
  columns: Column[];
  pk: string[];
  fks: { cols: string[]; refTable: string; refCols: string[] }[];
};

type Relationship = {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
};

type Parsed = { tables: Table[]; relationships: Relationship[] };

function createTable(name: string): Table {
  return {
    name,
    columns: [],
    pk: [],
    fks: [],
  };
}

// Parse SQL type including Postgres multi-word types and optional arrays
// Examples handled:
// - INT, VARCHAR(255), DECIMAL(10,2)
// - DOUBLE PRECISION, CHARACTER VARYING(50)
// - TIMESTAMP WITH TIME ZONE, TIME WITHOUT TIME ZONE
// - schema.typename(123), vector(1536), TEXT[]
function parseTypeAndSize(rest: string): { type: string; size: string | null } {
  let i = 0;
  const s = rest;
  const n = s.length;

  function skipWs() {
    while (i < n && /\s/.test(s[i]!)) i++;
  }
  function readWord(): string {
    const start = i;
    while (i < n && /[A-Za-z0-9_\.]/.test(s[i]!)) i++;
    return s.slice(start, i);
  }

  skipWs();
  let typeTokens: string[] = [];
  const first = readWord();
  if (first) typeTokens.push(first);

  // Consider Postgres multi-word continuations
  const lookahead = () => {
    const save = i;
    skipWs();
    const w = readWord();
    i = save; // do not consume
    return w.toLowerCase();
  };
  const consumeWord = () => {
    skipWs();
    const w = readWord();
    return w;
  };

  const lowFirst = (first || "").toLowerCase();
  if (lowFirst === "double") {
    skipWs();
    if (lookahead() === "precision") {
      consumeWord();
      typeTokens.push("precision");
    }
  } else if (lowFirst === "character" || lowFirst === "bit") {
    skipWs();
    const la = lookahead();
    if (la === "varying") {
      consumeWord();
      typeTokens.push("varying");
    }
  } else if (lowFirst === "timestamp" || lowFirst === "time") {
    skipWs();
    const la1 = lookahead();
    if (la1 === "with" || la1 === "without") {
      typeTokens.push(consumeWord()); // with/without
      skipWs();
      if (lookahead() === "time") {
        typeTokens.push(consumeWord());
      }
      skipWs();
      if (lookahead() === "zone") {
        typeTokens.push(consumeWord());
      }
    }
  }

  // Optional size immediately after type
  skipWs();
  let size: string | null = null;
  if (i < n && s[i] === "(") {
    let depth = 0;
    const start = i + 1;
    while (i < n) {
      const ch = s[i]!;
      if (ch === "(") depth++;
      if (ch === ")") {
        depth--;
        if (depth === 0) { i++; break; }
      }
      i++;
    }
    const raw = s.slice(start, i - 1);
    size = raw.replace(/\s+/g, "");
  }

  // Optional array [] suffix
  skipWs();
  let arraySuffix = "";
  if (s.slice(i).match(/^\s*\[\s*\]/)) {
    // consume []
    skipWs();
    i += 2; // [ ]
    arraySuffix = "[]";
  }

  const type = (typeTokens.join(" ") + arraySuffix).trim();
  return { type: type ? type.toUpperCase() : "", size };
}

function normalizeIdent(s: string): string {
  if (!s) return s;
  // strip all quotes/backticks anywhere and trim
  return s.replace(/[\"`]/g, "").trim();
}

function tokenizeDDLBlock(block: string): string[] {
  // Split by commas that are NOT inside parentheses.
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts.filter(Boolean);
}

function parseColumnDef(line: string, table: Table): void {
  const l = line.trim();
  const head = l.split(/\s+/)[0]?.toUpperCase();
  if (["PRIMARY", "FOREIGN", "CONSTRAINT", "UNIQUE", "CHECK"].includes(head)) {
    return; // handled elsewhere
  }

  // Column line typically: name TYPE[(size[,scale])] [NOT NULL] [PRIMARY KEY] [REFERENCES tbl(col)] ...
  const nameMatch = l.match(/^[\w`".]+\s+(.*)$/);
  if (!nameMatch) return;
  const rawName = normalizeIdent(l.split(/\s+/)[0]);
  let rest = nameMatch[1];

  // Extract type + size (supports Postgres multi-word and arrays)
  const { type: dataType, size } = parseTypeAndSize(rest);

  const notNull = /NOT\s+NULL/i.test(rest) || /PRIMARY\s+KEY/i.test(rest);
  const isPk = /PRIMARY\s+KEY/i.test(rest);
  const refMatch = rest.match(/REFERENCES\s+([\w`".]+)\s*(?:\(([^)]+)\))?/i);
  let fk = false;
  let references: Column["references"] = null;
  if (refMatch) {
    fk = true;
    const refTable = normalizeIdent(refMatch[1]);
    const refCols = refMatch[2]
      ? refMatch[2]
          .split(",")
          .map((c) => normalizeIdent(c))
          .filter(Boolean)
      : [];
    references = { table: refTable, column: refCols[0] || null };
    table.fks.push({ cols: [rawName], refTable, refCols });
  }

  table.columns.push({
    name: rawName,
    type: dataType,
    size,
    notNull,
    pk: isPk,
    fk,
    references,
  });

  if (isPk && !table.pk.includes(rawName)) table.pk.push(rawName);
}

function parseTableLevelConstraint(line: string, table: Table): void {
  // PRIMARY KEY (col1, col2)
  let m = line.match(/PRIMARY\s+KEY\s*\(([^)]+)\)/i);
  if (m) {
    const cols = m[1]
      .split(",")
      .map((c) => normalizeIdent(c))
      .filter(Boolean);
    table.pk.push(...cols.filter((c) => !table.pk.includes(c)));
    return;
  }
  // FOREIGN KEY (c1, c2) REFERENCES refTbl (r1, r2)
  m = line.match(/FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([\w`".]+)\s*\(([^)]+)\)/i);
  if (m) {
    const cols = m[1]
      .split(",")
      .map((c) => normalizeIdent(c))
      .filter(Boolean);
    const refTable = normalizeIdent(m[2]);
    const refCols = m[3]
      .split(",")
      .map((c) => normalizeIdent(c))
      .filter(Boolean);
    table.fks.push({ cols, refTable, refCols });
    for (const c of cols) {
      const col = table.columns.find((x) => x.name === c);
      if (col) col.fk = true;
    }
    return;
  }
}

function extractCreateTableBlocks(sql: string): { tableName: string; inner: string }[] {
  // Normalize whitespace and remove comments
  let s = sql
    .replace(/--.*$/gm, "") // line comments
    .replace(/\/\*[\s\S]*?\*\//g, "") // block comments
    .replace(/[\r\n]+/g, "\n");

  const blocks: { tableName: string; inner: string }[] = [];
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w`".]+)\s*\(([\s\S]*?)\)\s*;/gi;
  let m;
  while ((m = re.exec(s))) {
    const tableName = normalizeIdent(m[1]);
    const inner = m[2];
    blocks.push({ tableName, inner });
  }
  return blocks;
}

function parseSQL(sql: string): Parsed {
  const blocks = extractCreateTableBlocks(sql);
  const tables: Table[] = [];

  for (const { tableName, inner } of blocks) {
    const table = createTable(tableName);
    const parts = tokenizeDDLBlock(inner);
    for (const part of parts) {
      const head = part.trim().split(/\s+/)[0]?.toUpperCase();
      if (["PRIMARY", "FOREIGN", "CONSTRAINT", "UNIQUE", "CHECK"].includes(head)) {
        parseTableLevelConstraint(part, table);
      } else {
        parseColumnDef(part, table);
      }
    }

    // Ensure pk flags on columns reflect table.pk list
    for (const c of table.columns) {
      if (table.pk.includes(c.name)) c.pk = true;
      if (c.pk) c.notNull = true;
    }

    tables.push(table);
  }

  // Build relationships (edges) from fks; DO NOT infer missing ref columns per user requirement
  const tableMap: Record<string, Table> = Object.fromEntries(tables.map((t) => [t.name, t]));
  const relationships: Relationship[] = [];

  for (const t of tables) {
    for (const fk of t.fks) {
      const ref = tableMap[fk.refTable];
      if (!ref) continue;
      if (!fk.refCols || fk.refCols.length === 0) continue; // no inference
      const count = Math.min(fk.cols.length, fk.refCols.length);
      for (let i = 0; i < count; i++) {
        relationships.push({
          fromTable: t.name,
          fromColumn: fk.cols[i],
          toTable: ref.name,
          toColumn: fk.refCols[i],
        });
      }
    }
  }

  return { tables, relationships };
}

// -----------------------------
// XYFlow: Custom Node for ERD Table
// -----------------------------

function ColumnRow({ col }: { col: Column }) {
  if (!col) return null;
  const colName = col.name ?? "";
  const leftId = colHandleId("h-left", colName);
  const rightId = colHandleId("h-right", colName);
  return (
    <div className="relative grid grid-cols-[16px_1fr_auto] items-center gap-2 px-3 py-1 hover:bg-slate-50">
      <Handle type="target" id={leftId} position={Position.Left} style={{ width: 8, height: 8 }} />
      <div className="flex items-center gap-2 text-sm">
        <span className="font-mono">{colName || "(unnamed)"}</span>
        {col.pk && <span className="text-[10px] rounded bg-amber-100 text-amber-800 px-1">PK</span>}
        {col.fk && <span className="text-[10px] rounded bg-sky-100 text-sky-800 px-1">FK</span>}
        {col.notNull && <span className="text-[10px] rounded bg-rose-100 text-rose-800 px-1">NN</span>}
      </div>
      <div className="justify-self-end text-xs text-slate-500 font-mono">
        {col.type}
        {col.size ? `(${col.size})` : ""}
      </div>
      <Handle type="source" id={rightId} position={Position.Right} style={{ width: 8, height: 8 }} />
    </div>
  );
}

function TableNode({ data }: { data?: { table?: Table } }) {
  const table = data?.table;
  const cols: Column[] = Array.isArray(table?.columns) ? (table!.columns as Column[]) : [];
  return (
    <div className="rounded-2xl shadow-md bg-white border border-slate-200 min-w-[280px]">
      <div className="px-4 py-2 rounded-t-2xl bg-slate-800 text-white flex items-center justify-between">
        <div className="font-semibold">{table?.name || "(table)"}</div>
      </div>
      <div className="divide-y divide-slate-200">
        {cols.map((c) => (
          <ColumnRow key={`${table?.name || "t"}.${c?.name || "col"}`} col={c} />
        ))}
        {cols.length === 0 && (
          <div className="px-3 py-2 text-xs text-slate-500">(no columns)</div>
        )}
      </div>
    </div>
  );
}

const nodeTypes = { erdTable: TableNode };

// -----------------------------
// Layout (dependencyÃ¢â‚¬â€˜free layered layout)
// -----------------------------

function layeredAutoLayout<Data extends Record<string, unknown> = Record<string, unknown>>(
  nodes: Node<Data>[],
  edges: Edge[]
): Node<Data>[] {
  const idToIdx: Record<string, number> = Object.fromEntries(nodes.map((n, i) => [n.id, i]));
  const adj: Map<string, Set<string>> = new Map();
  const indeg: Map<string, number> = new Map();
  nodes.forEach((n) => {
    adj.set(n.id, new Set());
    indeg.set(n.id, 0);
  });
  edges.forEach((e) => {
    if (!adj.has(e.source) || !indeg.has(e.target)) return;
    const set = adj.get(e.source)!;
    if (!set.has(e.target)) {
      set.add(e.target);
      indeg.set(e.target, (indeg.get(e.target) || 0) + 1);
    }
  });

  const layers: string[][] = [];
  const q: string[] = [];
  indeg.forEach((d, id) => {
    if (d === 0) q.push(id);
  });
  const seen = new Set<string>();
  while (q.length) {
    const layer: string[] = [];
    const next: string[] = [];
    q.forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      layer.push(id);
    });
    layer.forEach((id) => {
      adj.get(id)!.forEach((to) => {
        const d = (indeg.get(to) || 0) - 1;
        indeg.set(to, d);
        if (d === 0) next.push(to);
      });
    });
    if (layer.length) layers.push(layer);
    q.length = 0;
    next.forEach((id) => q.push(id));
  }
  const remaining = nodes.map((n) => n.id).filter((id) => !seen.has(id));
  if (remaining.length) layers.push(remaining);

  const laid = nodes.map((n) => ({ ...n }));
  const spacingX = 360;
  const spacingY = 220;
  layers.forEach((layerIds, lx) => {
    layerIds.forEach((id, i) => {
      const idx = idToIdx[id];
      if (idx == null) return;
      laid[idx].position = { x: lx * spacingX, y: i * spacingY };
    });
  });
  return laid;
}

// -----------------------------
// Self-tests (lightweight, run in-browser)
// -----------------------------

type TestResult = { name: string; ok: boolean; err?: unknown };

function runSelfTests(): TestResult[] {
  const results: TestResult[] = [];
  function test(name: string, fn: () => unknown) {
    try {
      const v = fn();
      results.push({ name, ok: !!v });
    } catch (e) {
      results.push({ name, ok: false, err: e });
    }
  }

  // Test 1: simple FK
  const SQL1 = `CREATE TABLE a (id INT PRIMARY KEY);
CREATE TABLE b (id INT PRIMARY KEY, a_id INT NOT NULL, FOREIGN KEY (a_id) REFERENCES a(id));`;
  const p1 = parseSQL(SQL1);
  test("parses 2 tables", () => p1.tables.length === 2);
  test("detects 1 relationship", () => p1.relationships.length === 1);
  test(
    "FK endpoint columns correct",
    () => p1.relationships[0].fromColumn === "a_id" && p1.relationships[0].toColumn === "id"
  );

  // Test 2: composite FK
  const SQL2 = `CREATE TABLE wh (wh_id INT, loc_id INT, PRIMARY KEY (wh_id, loc_id));
CREATE TABLE bin (wh_id INT, loc_id INT, bin_id INT, PRIMARY KEY (wh_id, loc_id, bin_id), FOREIGN KEY (wh_id, loc_id) REFERENCES wh(wh_id, loc_id));`;
  const p2 = parseSQL(SQL2);
  test("composite FK expands pairwise", () => p2.relationships.length === 2);

  // Test 3: inline REFERENCES
  const SQL3 = `CREATE TABLE users (id INT PRIMARY KEY);
CREATE TABLE pets (id INT PRIMARY KEY, owner_id INT REFERENCES users(id));`;
  const p3 = parseSQL(SQL3);
  test("inline REFERENCES captured", () => p3.relationships.length === 1 && p3.relationships[0].toTable === "users");

  // Test 4: layout positions assigned
  const g = buildGraphFromParsed(p1);
  const laid = layeredAutoLayout(g.nodes, g.edges);
  test(
    "layout assigns positions",
    () => laid.every((n) => typeof n.position?.x === "number" && typeof n.position?.y === "number")
  );

  // Test 5: do NOT infer FK referenced columns
  const SQL4 = `CREATE TABLE t1 (id INT PRIMARY KEY);
CREATE TABLE t2 (t1_id INT, FOREIGN KEY (t1_id) REFERENCES t1);`; // missing (id)
  const p4 = parseSQL(SQL4);
  test("no inference when ref cols omitted", () => p4.relationships.length === 0);

    test("no inference when ref cols omitted", () => p4.relationships.length === 0);

  // Test 6: Postgres multi-word and vector types
  const SQL_PG = `CREATE TABLE public.docs (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    rating DOUBLE PRECISION,
    name CHARACTER VARYING(50),
    tags TEXT[],
    embedding VECTOR(1536)
  );`;
  const pPG = parseSQL(SQL_PG);
  test("parses PG multi-word types", () => {
    const t = pPG.tables.find(t => t.name === 'public.docs') || pPG.tables[0];
    const types = Object.fromEntries(t.columns.map(c => [c.name, c.type + (c.size ? '('+c.size+')' : '')]));
    return types['created_at']?.startsWith('TIMESTAMP WITH TIME ZONE') &&
           types['rating']?.startsWith('DOUBLE PRECISION') &&
           types['name']?.startsWith('CHARACTER VARYING(50)') &&
           types['tags']?.startsWith('TEXT[]') &&
           types['embedding']?.startsWith('VECTOR(1536)');
  });// Test 6: quoted + schema-qualified identifiers
  const SQL5 = `CREATE TABLE "X"."Y" ("Id" INT PRIMARY KEY);
CREATE TABLE "Z" ("YId" INT, FOREIGN KEY ("YId") REFERENCES "X"."Y"("Id"));`;
  const p5 = parseSQL(SQL5);
  test("handles quoted/schema-qualified idents", () => p5.relationships.length === 1);

  return results;
}

// -----------------------------
// Graph helpers
// -----------------------------

type TableNodeData = { table: Table };

function buildGraphFromParsed({ tables, relationships }: Parsed): {
  nodes: Node<TableNodeData>[];
  edges: Edge[];
} {
  const nodes: Node<TableNodeData>[] = tables.map((t, idx) => ({
    id: `tbl:${t.name}`,
    type: "erdTable",
    position: { x: (idx % 3) * 360, y: Math.floor(idx / 3) * 280 },
    data: { table: t },
  }));

  const edges: Edge[] = relationships.map((r, i) => ({
    id: `e:${r.fromTable}.${r.fromColumn}->${r.toTable}.${r.toColumn}:${i}`,
    source: `tbl:${r.fromTable}`,
    target: `tbl:${r.toTable}`,
    sourceHandle: colHandleId("h-right", r.fromColumn),
    targetHandle: colHandleId("h-left", r.toColumn),
    animated: false,
    label: "FK",
    style: { strokeWidth: 1.5 },
  }));

  return { nodes, edges };
}

const SAMPLE_SQL = `-- Sample schema
CREATE TABLE users (
  id INT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  name VARCHAR(100),
  created_at TIMESTAMP NOT NULL
);

CREATE TABLE products (
  id INT PRIMARY KEY,
  sku VARCHAR(50) NOT NULL,
  title VARCHAR(200) NOT NULL
);

CREATE TABLE orders (
  id INT PRIMARY KEY,
  user_id INT NOT NULL,
  total DECIMAL(10,2) NOT NULL,
  created_at TIMESTAMP NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE order_items (
  id INT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  qty INT NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  CONSTRAINT fk_order FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);
`;

const SAMPLE_SQL_PG = `-- Postgres sample with pgvector
CREATE TABLE public.users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE TABLE public.documents (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  content JSONB,
  -- embedding stored using pgvector extension
  embedding VECTOR(1536) NOT NULL,
  CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES public.users(id)
);

CREATE TABLE public.search_queries (
  id UUID PRIMARY KEY,
  query TEXT NOT NULL,
  query_embedding VECTOR(1536) NOT NULL,
  top_k INTEGER DEFAULT 10
);
`;

// -----------------------------
// Main App
// -----------------------------

type Dialect = 'mssql' | 'postgres';

type ToolbarProps = {
  dialect: Dialect;
  setDialect: (d: Dialect) => void;
  onLoadSample: () => void;
  setSql: (s: string) => void;
  onParse: () => void;
  onLayout: () => void;
  onRunTests: () => void;
  testResults: TestResult[];
  onExportPng: () => void;
  onExportFullPng: () => void;
  exportScale: number;
  setExportScale: (n: number) => void;
  includeGrid: boolean;
  setIncludeGrid: (b: boolean) => void;
};

function Toolbar({ dialect, setDialect, onLoadSample, setSql, onParse, onLayout, onRunTests, testResults, onExportPng, onExportFullPng, exportScale, setExportScale, includeGrid, setIncludeGrid }: ToolbarProps) {
  void onExportFullPng;
  return (
    <div className="flex flex-wrap items-center gap-2 p-3 border-b bg-white">
      <div className="flex items-center gap-1 mr-2">
        <span className="text-xs text-slate-600">Dialect:</span>
        <div className="inline-flex rounded-lg overflow-hidden border">
          <button
            className={`px-3 py-2 text-sm ${dialect === 'mssql' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
            onClick={() => setDialect('mssql')}
            aria-pressed={dialect === 'mssql'}
          >SQL Server</button>
          <button
            className={`px-3 py-2 text-sm ${dialect === 'postgres' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
            onClick={() => setDialect('postgres')}
            aria-pressed={dialect === 'postgres'}
          >Postgres</button>
        </div>
      </div>
      <button className="px-3 py-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800" onClick={onLoadSample}>
        Load Sample
      </button>
      <button className="px-3 py-2 rounded-xl bg-slate-700 text-white hover:bg-slate-600" onClick={onParse}>
        Parse & Render
      </button>
      <button className="px-3 py-2 rounded-xl bg-slate-600 text-white hover:bg-slate-500" onClick={onLayout}>
        Auto Layout
      </button>
      <button className="px-3 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500" onClick={onRunTests}>
        Run SelfÃ¢â‚¬â€˜Tests
      </button>
      <div className="h-6 w-px bg-slate-200 mx-1" />
      <div className="flex items-center gap-2">
        <button className="px-3 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-500" onClick={onExportPng}>
          Export PNG
        </button>
        <label className="text-xs text-slate-600">Scale
          <select className="ml-1 border rounded px-1 py-1 text-xs" value={exportScale} onChange={(e) => setExportScale(Number(e.target.value))}>
            <option value={1}>1x</option>
            <option value={2}>2x</option>
            <option value={3}>3x</option>
          </select>
        </label>
        <label className="text-xs text-slate-600 inline-flex items-center gap-1">
          <input type="checkbox" checked={includeGrid} onChange={(e) => setIncludeGrid(e.target.checked)} /> Grid
        </label>
      </div>

      <label className="px-3 py-2 rounded-xl border cursor-pointer bg-slate-50 hover:bg-slate-100">
        Upload .sql
        <input
          type="file"
          accept=".sql,text/plain"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const text = await f.text();
            setSql(text);
          }}
        />
      </label>
      <div className="flex-1 min-w-[240px]" />
      {testResults && (
        <div className="text-xs text-slate-600">Tests: {testResults.filter((r) => r.ok).length}/{testResults.length} passed</div>
      )}
    </div>
  );
}

type CanvasProps = {
  nodes: Node<TableNodeData>[];
  edges: Edge[];
  onNodesChange: OnNodesChange<Node<TableNodeData>>;
  onEdgesChange: OnEdgesChange<Edge>;
  setCanvasEl?: (el: HTMLDivElement | null) => void;
  setFlowRootEl?: (el: HTMLDivElement | null) => void;
  setRfApi?: (api: any) => void;
};

function Canvas({ nodes, edges, onNodesChange, onEdgesChange, setCanvasEl, setFlowRootEl, setRfApi }: CanvasProps) {
  const rf = useReactFlow();

  useEffect(() => {
    const t = setTimeout(() => rf.fitView({ padding: 0.2 }), 50);
    return () => clearTimeout(t);
  }, [nodes.length]);

  useEffect(() => {
    if (setRfApi) setRfApi(rf);
  }, [rf, setRfApi]);

  return (
    <div className="flex-1 h-[70vh]" ref={setCanvasEl ?? undefined}>
      <ReactFlow
        ref={setFlowRootEl as unknown as React.Ref<HTMLDivElement>}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <MiniMap zoomable pannable />
        <Controls />
        <Background variant={"dots" as unknown as BackgroundVariant} gap={16} size={1} />
      </ReactFlow>
    </div>
  );
}

function AppInner() {
  const [sql, setSql] = useState<string>(SAMPLE_SQL);
  const [dialect, setDialect] = useState<Dialect>('mssql');
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<TableNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [error, setError] = useState<string>("");
  const [testResults, setTestResults] = useState<TestResult[]>([]);
  const [exportScale, setExportScale] = useState<number>(2);
  const [includeGrid, setIncludeGrid] = useState<boolean>(true);
  const canvasElRef = useRef<HTMLDivElement | null>(null);
  const flowRootRef = useRef<HTMLDivElement | null>(null);
  const rfRef = useRef<any>(null);

  const onParse = useCallback(() => {
    try {
      setError("");
      const parsed = parseSQL(sql);
      const { nodes: n, edges: e } = buildGraphFromParsed(parsed);
      setNodes(n);
      setEdges(e);
    } catch (err) {
      console.error(err);
      setError("Failed to parse SQL. Check console for details.");
    }
  }, [sql]);

  const onLayout = useCallback(() => {
    const laid = layeredAutoLayout(nodes, edges);
    setNodes(laid);
  }, [nodes, edges]);

  const onRunTests = useCallback(() => {
    const res = runSelfTests();
    setTestResults(res);
    console.table(res.map((r) => ({ name: r.name, ok: r.ok })));
  }, []);

  const onExportPng = useCallback(async () => {
    try {
      // Optionally fit the view to include the entire graph, then restore
      try {
        const rf = rfRef.current;
        if (rf && rf.getViewport && rf.setViewport && rf.fitView) {
          const saved = rf.getViewport();
          rf.fitView({ padding: 0.1 });
          await new Promise((r) => setTimeout(r, 120));
          // Store for restore after export
          (window as any).__rfRestore = saved;
        }
      } catch {}

      // Prefer capturing the React Flow root; this preserves SVG edges reliably
      const el = flowRootRef.current || canvasElRef.current;
      if (!el) return;

      // Force inline stroke/fill on edge paths and markers so external CSS/variables aren't required
      const cleanups: Array<() => void> = [];
      const edgePaths = el.querySelectorAll('path.react-flow__edge-path');
      edgePaths.forEach((p) => {
        const path = p as SVGPathElement;
        const prevStroke = path.getAttribute('stroke');
        const prevFill = path.getAttribute('fill');
        const prevWidth = path.getAttribute('stroke-width');
        path.setAttribute('stroke', '#334155'); // slate-700
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke-width', '1.5');
        cleanups.push(() => {
          if (prevStroke) path.setAttribute('stroke', prevStroke); else path.removeAttribute('stroke');
          if (prevFill) path.setAttribute('fill', prevFill); else path.removeAttribute('fill');
          if (prevWidth) path.setAttribute('stroke-width', prevWidth); else path.removeAttribute('stroke-width');
        });
      });
      const markerPaths = el.querySelectorAll('svg defs marker path');
      markerPaths.forEach((mp) => {
        const mpath = mp as SVGPathElement;
        const prevFill = mpath.getAttribute('fill');
        mpath.setAttribute('fill', '#334155');
        cleanups.push(() => {
          if (prevFill) mpath.setAttribute('fill', prevFill); else mpath.removeAttribute('fill');
        });
      });

      const filter = (node: HTMLElement) => {
        const cn = (node.className || '') as string;
        if (typeof cn === 'string') {
          if (cn.includes('react-flow__controls')) return false;
          if (cn.includes('react-flow__minimap')) return false;
          if (cn.includes('react-flow__attribution')) return false;
          if (!includeGrid && cn.includes('react-flow__background')) return false;
        }
        if (node.getAttribute && node.getAttribute('data-export-ignore') != null) return false;
        return true;
      };
      const blob = await htmlToImage.toBlob(el, {
        pixelRatio: exportScale || 1,
        cacheBust: true,
        backgroundColor: '#ffffff',
        filter: filter as any,
      });
      try { cleanups.forEach((fn) => fn()); } catch {}
      // Restore viewport if we changed it
      try {
        const rf = rfRef.current;
        const saved = (window as any).__rfRestore;
        if (rf && saved && rf.setViewport) {
          rf.setViewport(saved);
          (window as any).__rfRestore = null;
        }
      } catch {}
      if (!blob) throw new Error('Export failed');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ts = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const fname = `erd-${ts.getFullYear()}${pad(ts.getMonth() + 1)}${pad(ts.getDate())}-${pad(ts.getHours())}${pad(ts.getMinutes())}${pad(ts.getSeconds())}.png`;
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('PNG export failed', e);
      alert('Export failed. Try a lower scale or a smaller graph.');
    }
  }, [exportScale, includeGrid]);

  useEffect(() => {
    onParse();
    setTestResults(runSelfTests());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="w-full h-full flex flex-col">
      <Toolbar
        dialect={dialect}
        setDialect={setDialect}
        onLoadSample={() => setSql(dialect === 'postgres' ? SAMPLE_SQL_PG : SAMPLE_SQL)}
        setSql={setSql}
        onParse={onParse}
        onLayout={onLayout}
        onRunTests={onRunTests}
        testResults={testResults}
        onExportPng={onExportPng}
        onExportFullPng={onExportPng}
        exportScale={exportScale}
        setExportScale={setExportScale}
        includeGrid={includeGrid}
        setIncludeGrid={setIncludeGrid}
      />

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_2fr] gap-4 p-4 h-[calc(100vh-64px)]">
        <div className="flex flex-col gap-2">
          <textarea
            className="w-full h-[calc(70vh-56px)] p-3 border rounded-xl font-mono text-sm"
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            placeholder="Paste your SQL DDL here..."
          />
          {error && (
            <div className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{error}</div>
          )}
          <div className="text-xs text-slate-500 space-y-1">
            {dialect === 'mssql' ? (
              <div>
                SQL Server: CREATE TABLE with inline or table-level PRIMARY KEY / FOREIGN KEY. Multi-column FKs map pairwise. No inference if REFERENCES omits columns.
              </div>
            ) : (
              <div>
                Postgres: Supports multi-word types (DOUBLE PRECISION, CHARACTER VARYING), arrays (TEXT[]), TIMESTAMP WITH TIME ZONE, JSONB, UUID, and VECTOR(n) from pgvector.
              </div>
            )}
          </div>
          {testResults?.length > 0 && (
            <div className="text-xs mt-2 p-2 rounded-lg border bg-slate-50">
              <div className="font-semibold mb-1">SelfÃ¢â‚¬â€˜Tests</div>
              <ul className="list-disc pl-5 space-y-1">
                {testResults.map((r, i) => (
                  <li key={i} className={r.ok ? "text-emerald-700" : "text-rose-700"}>
                    {r.ok ? "Ã¢Å“â€œ" : "Ã¢Å“â€”"} {r.name || `Test ${i + 1}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="rounded-xl border overflow-hidden bg-white">
          <Canvas
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            setCanvasEl={(el) => { canvasElRef.current = el; }}
            setFlowRootEl={(el) => { flowRootRef.current = el; }}
            setRfApi={(api) => { rfRef.current = api; }}
          />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <AppInner />
    </ReactFlowProvider>
  );
}





