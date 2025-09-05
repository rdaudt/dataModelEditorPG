import { useCallback, useEffect, useRef, useState } from "react";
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
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

/**
 * ERD Builder using @xyflow/react
 * - Upload or paste a SQL script with CREATE TABLE statements
 * - Parses tables, columns (name, type, size, nullability, PK/FK)
 * - Detects relationships from FK constraints and renders edges
 * - Edge endpoints are connected to specific PK/FK column handles
 * - Drag tables freely, or click Auto Layout (built‑in, no external deps) to arrange
 *
 * Fixes:
 * - Use **named** import { ReactFlow } instead of default import to avoid React error #130 (null element type)
 * - Add null‑safety to custom nodes (TableNode/ColumnRow) to guard against bad data
 * - Keep “no inference” rule for FK→PK resolution per your spec
 */

// -----------------------------
// Utilities: Identifiers & IDs
// -----------------------------

function sanitizeIdPart(v: unknown) {
  return String(v ?? "").replace(/[^a-zA-Z0-9_:.~-]/g, "_");
}
function colHandleId(side: string, colName: unknown) {
  return `${side}-${sanitizeIdPart(colName)}`;
}

// -----------------------------
// Utilities: SQL Parsing
// -----------------------------

function createTable(name: string) {
  return {
    name,
    columns: [], // { name, type, size, notNull, pk, fk, references?: { table, column } }
    pk: [], // array of column names that are PK (table-level)
    fks: [], // array of { cols: [...], refTable, refCols: [...] }
  };
}

const TYPE_SIZE_RE = /(\w+)(?:\s*\(([^)]+)\))?/i; // matches type and optional (size[,scale])

function normalizeIdent(s) {
  if (!s) return s;
  // strip all quotes/backticks anywhere and trim
  return s.replace(/[\"`]/g, "").trim();
}

function tokenizeDDLBlock(block) {
  // Split by commas that are NOT inside parentheses.
  const parts = [];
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

function parseColumnDef(line, table) {
  const l = line.trim();
  const head = l.split(/\s+/)[0]?.toUpperCase();
  if (["PRIMARY", "FOREIGN", "CONSTRAINT", "UNIQUE", "CHECK"].includes(head)) {
    return null; // handled elsewhere
  }

  // Column line typically: name TYPE[(size[,scale])] [NOT NULL] [PRIMARY KEY] [REFERENCES tbl(col)] ...
  const nameMatch = l.match(/^[\w`".]+\s+(.*)$/);
  if (!nameMatch) return null;
  const rawName = normalizeIdent(l.split(/\s+/)[0]);
  let rest = nameMatch[1];

  // Extract type + size
  const typeMatch = rest.match(TYPE_SIZE_RE);
  let dataType = "";
  let size = null;
  if (typeMatch) {
    dataType = typeMatch[1].toUpperCase();
    if (typeMatch[2]) size = typeMatch[2].replace(/\s+/g, "");
  }

  const notNull = /NOT\s+NULL/i.test(rest) || /PRIMARY\s+KEY/i.test(rest);
  const isPk = /PRIMARY\s+KEY/i.test(rest);
  const refMatch = rest.match(/REFERENCES\s+([\w`".]+)\s*(?:\(([^)]+)\))?/i);
  let fk = false;
  let references = null;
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

function parseTableLevelConstraint(line, table) {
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

function extractCreateTableBlocks(sql) {
  // Normalize whitespace and remove comments
  let s = sql
    .replace(/--.*$/gm, "") // line comments
    .replace(/\/\*[\s\S]*?\*\//g, "") // block comments
    .replace(/[\r\n]+/g, "\n");

  const blocks = [];
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w`".]+)\s*\(([\s\S]*?)\)\s*;/gi;
  let m;
  while ((m = re.exec(s))) {
    const tableName = normalizeIdent(m[1]);
    const inner = m[2];
    blocks.push({ tableName, inner });
  }
  return blocks;
}

function parseSQL(sql) {
  const blocks = extractCreateTableBlocks(sql);
  const tables = [];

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
  const tableMap = Object.fromEntries(tables.map((t) => [t.name, t]));
  const relationships = [];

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

function ColumnRow({ tableName, col }) {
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

function TableNode({ data }) {
  const table = data?.table;
  const cols = Array.isArray(table?.columns) ? table.columns : [];
  return (
    <div className="rounded-2xl shadow-md bg-white border border-slate-200 min-w-[280px]">
      <div className="px-4 py-2 rounded-t-2xl bg-slate-800 text-white flex items-center justify-between">
        <div className="font-semibold">{table?.name || "(table)"}</div>
      </div>
      <div className="divide-y divide-slate-200">
        {cols.map((c) => (
          <ColumnRow key={`${table?.name || "t"}.${c?.name || "col"}`} tableName={table?.name} col={c} />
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
// Layout (dependency‑free layered layout)
// -----------------------------

function layeredAutoLayout(nodes, edges) {
  const idToIdx = Object.fromEntries(nodes.map((n, i) => [n.id, i]));
  const adj = new Map();
  const indeg = new Map();
  nodes.forEach((n) => {
    adj.set(n.id, new Set());
    indeg.set(n.id, 0);
  });
  edges.forEach((e) => {
    if (!adj.has(e.source) || !indeg.has(e.target)) return;
    if (!adj.get(e.source).has(e.target)) {
      adj.get(e.source).add(e.target);
      indeg.set(e.target, (indeg.get(e.target) || 0) + 1);
    }
  });

  const layers = [];
  const q = [];
  indeg.forEach((d, id) => {
    if (d === 0) q.push(id);
  });
  const seen = new Set();
  while (q.length) {
    const layer = [];
    const next = [];
    q.forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      layer.push(id);
    });
    layer.forEach((id) => {
      adj.get(id).forEach((to) => {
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

function runSelfTests() {
  const results = [];
  function test(name, fn) {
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

  // Test 6: quoted + schema-qualified identifiers
  const SQL5 = `CREATE TABLE "X"."Y" ("Id" INT PRIMARY KEY);
CREATE TABLE "Z" ("YId" INT, FOREIGN KEY ("YId") REFERENCES "X"."Y"("Id"));`;
  const p5 = parseSQL(SQL5);
  test("handles quoted/schema-qualified idents", () => p5.relationships.length === 1);

  return results;
}

// -----------------------------
// Graph helpers
// -----------------------------

function buildGraphFromParsed({ tables, relationships }) {
  const nodes = tables.map((t, idx) => ({
    id: `tbl:${t.name}`,
    type: "erdTable",
    position: { x: (idx % 3) * 360, y: Math.floor(idx / 3) * 280 },
    data: { table: t },
  }));

  const edges = relationships.map((r, i) => ({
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

// -----------------------------
// Main App
// -----------------------------

function Toolbar({ onLoadSample, onFile, sql, setSql, onParse, onLayout, onRunTests, testResults }) {
  const fileRef = useRef();
  return (
    <div className="flex flex-wrap items-center gap-2 p-3 border-b bg-white">
      <button className="px-3 py-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800" onClick={onLoadSample}>
        Load Sample SQL
      </button>
      <button className="px-3 py-2 rounded-xl bg-slate-700 text-white hover:bg-slate-600" onClick={onParse}>
        Parse & Render
      </button>
      <button className="px-3 py-2 rounded-xl bg-slate-600 text-white hover:bg-slate-500" onClick={onLayout}>
        Auto Layout
      </button>
      <button className="px-3 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500" onClick={onRunTests}>
        Run Self‑Tests
      </button>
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

function Canvas({ nodes, edges, onNodesChange, onEdgesChange }) {
  const rf = useReactFlow();

  useEffect(() => {
    const t = setTimeout(() => rf.fitView({ padding: 0.2 }), 50);
    return () => clearTimeout(t);
  }, [nodes.length]);

  return (
    <div className="flex-1 h-[70vh]">
      <ReactFlow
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
        <Background variant="dots" gap={16} size={1} />
      </ReactFlow>
    </div>
  );
}

function AppInner() {
  const [sql, setSql] = useState(SAMPLE_SQL);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [error, setError] = useState("");
  const [testResults, setTestResults] = useState([]);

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

  useEffect(() => {
    onParse();
    setTestResults(runSelfTests());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="w-full h-full flex flex-col">
      <Toolbar
        onLoadSample={() => setSql(SAMPLE_SQL)}
        onFile={() => null}
        sql={sql}
        setSql={setSql}
        onParse={onParse}
        onLayout={onLayout}
        onRunTests={onRunTests}
        testResults={testResults}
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
          <div className="text-xs text-slate-500">
            Hints: Supports inline and table-level PRIMARY KEY / FOREIGN KEY constraints. Multi-column FKs map pairwise. No inference: FK REFERENCES must list target columns.
          </div>
          {testResults?.length > 0 && (
            <div className="text-xs mt-2 p-2 rounded-lg border bg-slate-50">
              <div className="font-semibold mb-1">Self‑Tests</div>
              <ul className="list-disc pl-5 space-y-1">
                {testResults.map((r, i) => (
                  <li key={i} className={r.ok ? "text-emerald-700" : "text-rose-700"}>
                    {r.ok ? "✓" : "✗"} {r.name || `Test ${i + 1}`}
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
