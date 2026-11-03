import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const ua = path.join(root, '.ua');
const batches = JSON.parse(fs.readFileSync(path.join(ua, 'intermediate/batches.json'), 'utf8')).batches;
const special = {
  'src/server/dashboard-summary.ts': 'Derives inventory totals and availability counts from physical unit state, active item types, and outstanding borrowing obligations.',
  'src/server/item-reactivation.ts': 'Reactivates an inactive item type transactionally, with required reason, stale-state checks, idempotency, and audit history; also lists reactivation events.',
  'src/server/borrowing-loss.ts': 'Implements the borrowing-loss lifecycle: locking an outstanding borrowing line, reporting and deciding loss, reading report details, and cancelling pending reports.',
  'src/server/borrowing-loss-settlement.ts': 'Coordinates compensation, replacement, and write-off proposals and decisions under row locks, eligibility checks, and transactional audit recording.',
  'src/server/recover-borrowed-unit.ts': 'Records physical recovery of a unit previously reported lost, preserving its borrowing history while updating custody, readiness, evidence, and audit events.',
  'src/server/report-unit-damage.ts': 'Records unit damage and condition corrections with photo evidence, idempotency, state validation, and audit events.',
  'src/server/global-history.ts': 'Queries and maps audited borrowing, loss, maintenance, and inventory activity into a searchable, paginated history feed.',
  'src/server/maintenance-log.ts': 'Builds maintenance-cycle status from audit events and returns filtered, paginated maintenance records for inspection and verification tracking.',
  'src/app/(workspace)/loss/[reportId]/page.tsx': 'Loads and presents a borrowing-loss report, its current recovery and settlement state, unit history, and actions allowed for the active user.',
  'src/app/(workspace)/loss/page.tsx': 'Lists borrowing-loss reports with status and search controls for Housekeeping users who can view loss records.',
  'src/app/(workspace)/history/page.tsx': 'Validates history query filters, checks history-view permission, and renders the global activity feed.',
  'src/app/(workspace)/maintenance/page.tsx': 'Presents searchable maintenance and inspection cycles with status filters, pagination, and permission-gated handover access.',
  'src/app/(workspace)/history/history-view.tsx': 'Renders the global history result state, including activity rows, empty and invalid states, and pagination context.',
  'src/lib/global-history-view.ts': 'Defines activity filter choices and builds localized titles and links for global history records.',
  'src/lib/permissions.ts': 'Maps application permissions to roles and exposes the shared permission predicate used by server pages and actions.',
  'src/lib/unit-damage-report.ts': 'Normalizes a confirmed unit-damage report into the display shape consumed by Housekeeping workflows.',
  'src/server/global-history-input.ts': 'Validates global history filters and computes inclusive date bounds for database queries.',
  'src/server/require-active-user.ts': 'Requires an authenticated, active application user for protected server operations.',
  'src/server/require-permission.ts': 'Enforces a named application permission for an active user and raises a typed denial error.',
  'src/app/login/login-form.tsx': 'Collects account credentials, submits sign-in, and presents authentication validation and error feedback.',
  'src/app/login/page.tsx': 'Provides the Housekeeping sign-in page and redirects users according to their authenticated state.',
  'src/app/start/page.tsx': 'Routes a visitor from the start URL to the appropriate application entry page.',
  'src/app/access-denied/page.tsx': 'Explains that the current user lacks permission to view the requested workspace page.',
  'src/app/api/dashboard/summary/route.ts': 'Serves the authenticated dashboard summary from the inventory aggregation service.',
};

const pretty = value => value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_/()[\]]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const base = p => path.posix.basename(p);
const domain = p => {
  const s = p.toLowerCase();
  if (s.includes('borrowing-loss') || s.includes('/loss/')) return 'borrowing-loss reporting and resolution';
  if (s.includes('recover')) return 'physical recovery of missing or lost units';
  if (s.includes('damage') || s.includes('condition')) return 'unit condition and damage reporting';
  if (s.includes('maintenance') || s.includes('verification')) return 'unit maintenance and verification';
  if (s.includes('history')) return 'operational history';
  if (s.includes('reactivation')) return 'item reactivation';
  if (s.includes('dashboard')) return 'inventory dashboard';
  if (s.includes('permission') || s.includes('active-user') || s.includes('auth')) return 'authentication and access control';
  if (s.includes('login')) return 'user sign-in';
  return pretty(p.split('/').slice(-2, -1)[0] || 'workspace');
};
function fileSummary(p) {
  if (special[p]) return special[p];
  const n = base(p);
  if (p.startsWith('tests/')) return `Automated ${p.includes('/integration/') ? 'integration' : 'unit'} coverage for ${domain(p)}, including representative request, validation, and state-transition behavior.`;
  if (p.startsWith('src/app/api/')) return `Next.js API route for ${domain(p)}; delegates request validation and authorized state changes or reads to the server layer.`;
  if (p.startsWith('src/app/(workspace)/')) return `Workspace screen for ${domain(p)}, composing server data, permission checks, and focused Housekeeping controls.`;
  if (p.startsWith('src/app/')) return `Next.js application page or route for ${domain(p)}.`;
  if (p.startsWith('src/server/')) return `Server-side ${domain(p)} logic for ${pretty(n.replace(/\.[^.]+$/, ''))}, with database and domain-rule handling kept off the client.`;
  if (p.startsWith('src/lib/')) return `Shared ${domain(p)} helpers and display or validation rules used across the application.`;
  if (p.startsWith('src/components/')) return `Reusable interface component for ${domain(p)}.`;
  return `Application module supporting ${domain(p)}.`;
}
function tags(p, kind='file') {
  const s = p.toLowerCase();
  if (kind === 'test' || s.startsWith('tests/')) return s.includes('/integration/') ? ['test', 'integration-test', 'domain-workflow'] : ['test', 'unit-test', 'validation'];
  if (kind === 'function') {
    if (s.startsWith('src/app/api/')) return ['api-handler', 'route-handler', 'nextjs'];
    if (s.startsWith('src/app/')) return ['component', 'workspace-ui', 'react'];
    if (s.startsWith('src/server/')) return ['server-side', 'domain-logic', 'database'];
    return ['utility', 'application-logic', 'typescript'];
  }
  if (s.startsWith('tests/')) return s.includes('/integration/') ? ['test', 'integration-test', 'domain-workflow'] : ['test', 'unit-test', 'validation'];
  if (s.startsWith('src/app/api/')) return ['api-handler', 'route-handler', 'nextjs'];
  if (s.startsWith('src/app/')) return ['component', 'workspace-ui', 'nextjs'];
  if (s.startsWith('src/server/')) return ['service', 'server-side', 'domain-logic'];
  if (s.startsWith('src/lib/')) return ['utility', 'shared-logic', 'typescript'];
  if (s.startsWith('src/components/')) return ['component', 'reusable-ui', 'react'];
  return ['application', 'typescript', 'housekeeping'];
}
function complexity(lines) { return lines > 200 ? 'complex' : lines >= 50 ? 'moderate' : 'simple'; }
function functionSummary(p, name) {
  const d = domain(p);
  const k = name.toLowerCase();
  if (name === 'GET' || name === 'POST' || name === 'PATCH' || name === 'DELETE') return `${name} route handler for ${d}; passes the request through server-side validation and authorization, then returns the operation result.`;
  if (name.endsWith('Page')) return `Loads and renders the ${d} page, applying the route's active-user and permission checks.`;
  if (/^test|^expect|^post|^get|^input|^prepare|^issue|^loss|^maintenance|^verify|^history|^render|^response/i.test(name) && p.startsWith('tests/')) return `Builds test input or exercises ${d} behavior in the automated test suite.`;
  if (/^list/i.test(name)) return `Validates filters and retrieves paginated ${d} records for the calling workflow.`;
  if (/^get/i.test(name)) return `Retrieves and maps ${d} data for an authorized server or page consumer.`;
  if (/^report|^record/i.test(name)) return `Validates and records ${d} activity with the corresponding unit-state and audit updates.`;
  if (/^decide/i.test(name)) return `Applies an authorized decision to a pending ${d} request within the transaction boundary.`;
  if (/^recover/i.test(name)) return `Records ${d} while preserving the existing obligation history and updating the unit's operational state.`;
  if (/^propose/i.test(name)) return `Validates and records a proposed ${d} resolution for a later authorized decision.`;
  if (/^lock|^assert|^mapTransaction|^findReplay|^hash|^isReadiness|^jsonObject|^removeStaged/i.test(name)) return `Supports ${d} by checking transactional preconditions, replay state, or persisted event data.`;
  if (/view|rows|cycle/i.test(name)) return `Maps persisted ${d} events into the list or detail representation used by the UI.`;
  if (p.startsWith('src/app/')) return `Renders the ${d} interface and its user actions.`;
  return `Implements ${pretty(name)} for ${d}.`;
}

for (const index of [9, 10, 11, 12]) {
  const b = batches.find(x => x.batchIndex === index);
  const extracted = JSON.parse(fs.readFileSync(path.join(ua, `tmp/ua-file-extract-results-${index}.json`), 'utf8'));
  const nodes = [];
  const edges = [];
  const nodeIds = new Set();
  const pushNode = n => { if (!nodeIds.has(n.id)) { nodeIds.add(n.id); nodes.push(n); } };
  const typeFor = f => f.fileCategory === 'config' ? 'config' : f.fileCategory === 'docs' ? 'document' : f.fileCategory === 'infra' ? 'service' : f.fileCategory === 'data' ? (f.path.endsWith('.sql') ? 'table' : 'schema') : 'file';
  for (const f of extracted.results) {
    const type = typeFor(f);
    const id = `${type}:${f.path}`;
    const count = f.nonEmptyLines ?? f.totalLines ?? 0;
    pushNode({id, type, name: base(f.path), filePath: f.path, summary: fileSummary(f.path), tags: tags(f.path), complexity: complexity(count)});
    const symbols = new Map();
    for (const fn of f.functions || []) {
      const exported = (f.exports || []).some(e => e.name === fn.name);
      const lines = (fn.endLine || fn.startLine) - fn.startLine + 1;
      if (lines < 10 && !exported) continue;
      const fid = `function:${f.path}:${fn.name}`;
      symbols.set(fn.name, fid);
      pushNode({id: fid, type: 'function', name: fn.name, filePath: f.path, lineRange: [fn.startLine, fn.endLine], summary: functionSummary(f.path, fn.name), tags: tags(f.path, 'function'), complexity: complexity(lines)});
      edges.push({source: id, target: fid, type: 'contains', direction: 'forward', weight: 1.0});
      if (exported) edges.push({source: id, target: fid, type: 'exports', direction: 'forward', weight: 0.8});
    }
    for (const c of f.classes || []) {
      const exported = (f.exports || []).some(e => e.name === c.name);
      const lines = (c.endLine || c.startLine) - c.startLine + 1;
      if ((c.methods || []).length < 2 && lines < 20 && !exported) continue;
      const cid = `class:${f.path}:${c.name}`;
      pushNode({id: cid, type: 'class', name: c.name, filePath: f.path, lineRange: [c.startLine, c.endLine], summary: `${c.name} defines the typed error or domain object used by ${domain(f.path)}.`, tags: ['class', 'domain-model', 'typescript'], complexity: complexity(lines)});
      edges.push({source: id, target: cid, type: 'contains', direction: 'forward', weight: 1.0});
      if (exported) edges.push({source: id, target: cid, type: 'exports', direction: 'forward', weight: 0.8});
    }
  }
  let expectedImports = 0;
  for (const [from, targets] of Object.entries(b.batchImportData || {})) {
    expectedImports += targets.length;
    for (const target of targets) edges.push({source: `file:${from}`, target: `file:${target}`, type: 'imports', direction: 'forward', weight: 0.7});
    if (from.startsWith('tests/')) for (const target of targets) edges.push({source: `file:${target}`, target: `file:${from}`, type: 'tested_by', direction: 'forward', weight: 0.5});
  }
  const actualImports = edges.filter(e => e.type === 'imports').length;
  if (actualImports !== expectedImports) throw new Error(`batch ${index}: imports ${actualImports}/${expectedImports}`);
  const outDir = path.join(ua, 'intermediate');
  if (nodes.length <= 60 && edges.length <= 120) {
    const output = path.join(outDir, `batch-${index}.json`);
    fs.writeFileSync(output, JSON.stringify({nodes, edges}, null, 2));
    console.log(`batch ${index}: ${nodes.length} nodes, ${edges.length} edges (${actualImports} imports) -> ${output}`);
    continue;
  }
  const byId = new Map(nodes.map(n => [n.id, n]));
  const fileGroups = new Map();
  for (const n of nodes) {
    const key = n.filePath;
    if (!fileGroups.has(key)) fileGroups.set(key, {nodes: [], edges: []});
    fileGroups.get(key).nodes.push(n);
  }
  for (const e of edges) {
    const sourceFile = byId.get(e.source)?.filePath;
    const targetFile = byId.get(e.target)?.filePath;
    const owner = sourceFile || targetFile;
    if (!owner || !fileGroups.has(owner)) throw new Error(`batch ${index}: cannot assign edge ${e.source} -> ${e.target}`);
    fileGroups.get(owner).edges.push(e);
  }
  const parts = [];
  let current = {nodes: [], edges: []};
  for (const group of fileGroups.values()) {
    if (group.nodes.length > 60 || group.edges.length > 120) throw new Error(`batch ${index}: one file exceeds graph-fragment limits`);
    if (current.nodes.length && (current.nodes.length + group.nodes.length > 60 || current.edges.length + group.edges.length > 120)) {
      parts.push(current); current = {nodes: [], edges: []};
    }
    current.nodes.push(...group.nodes); current.edges.push(...group.edges);
  }
  if (current.nodes.length || current.edges.length) parts.push(current);
  const stale = path.join(outDir, `batch-${index}.json`);
  if (fs.existsSync(stale)) fs.unlinkSync(stale);
  parts.forEach((part, i) => {
    const output = path.join(outDir, `batch-${index}-part-${i + 1}.json`);
    fs.writeFileSync(output, JSON.stringify(part, null, 2));
    console.log(`batch ${index} part ${i + 1}: ${part.nodes.length} nodes, ${part.edges.length} edges -> ${output}`);
  });
}
