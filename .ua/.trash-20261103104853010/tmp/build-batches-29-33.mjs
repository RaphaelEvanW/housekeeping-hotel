import fs from 'node:fs';
import path from 'node:path';
const root=process.cwd();
const batchDoc={
'antislop-behavior':'Checks mobile inventory item selection, table layout, and navigation behavior across small-screen routes.',
'antislop-keyboard':'Exercises keyboard-only navigation, search, table switching, empty results, mobile menu, and invalid-query recovery.',
'antislop-measurements':'Measures responsive layout, target sizes, image dimensions, console errors, and text contrast on dashboard and inventory.',
'catalog-size-check':'Checks catalog card and photo dimensions at several viewport widths, then verifies the login password remains masked.',
'create-item-check':'Exercises item type creation validation, duplicate handling, API error states, pending submission behavior, and responsive dialog fit.',
'create-item-nested-check':'Verifies Escape closes the nested item form while preserving the selected item units and current search.',
'cursor-diagnosis':'Inspects the emitted CSS and matching rules to diagnose pointer cursor styling on the add-item action.',
'dashboard-type-check':'Checks the dashboard inventory link typography, target size, responsive fit, and navigation destination.',
'edge-clear-emulation':'Resets Chromium device emulation and records the resulting viewport and layout metrics.',
'edge-fit-window':'Captures browser viewport and layout measurements while diagnosing a window sizing issue.',
'edge-native-window':'Records native browser window and viewport metrics for a layout diagnosis.',
'edge-viewport-diagnosis':'Captures viewport width and document scroll width to diagnose horizontal overflow.',
'edit-item-backend-check':'Checks item editing behavior against the item update API and records the observed result.',
'edit-item-description-check':'Exercises item type name and description editing, validation, save feedback, and responsive form behavior.',
'inspect-existing-items':'Collects a small snapshot of existing inventory item names for visual inspection.',
'inspect-layout':'Inspects rendered layout geometry and styles in the running application.',
'login-glass':'Captures login screen styling and surface treatment for visual review.',
'login-palette':'Captures login palette and color styling for visual review.',
'motion-baseline':'Records baseline animation and motion behavior in the application UI.',
'refinement-motion-check':'Checks refined UI motion behavior and captures interaction results.',
'refinement-visual-check':'Captures the refined application UI at selected viewport sizes for visual review.',
'rename-action-row-check':'Checks the rename action row layout and interaction behavior.',
'rename-item-check':'Exercises the item rename flow and captures its UI states.',
'rename-session':'Stores a one-line session marker for a rename UI review.',
'sidebar-drawer-check':'Checks the sidebar and drawer layout across the application.',
'sidebar-drawer-interactions':'Exercises open and close interactions between the sidebar and drawer.',
'spinner-diagnosis':'Inspects the loading spinner behavior and its rendered styles.',
'stock-accordion-location-check':'Checks stock form disclosure behavior and the initial storage location selection.',
'stock-catalog-check':'Exercises catalog and stock interactions, including item creation, stock registration, and unit details.',
'stock-pending-check':'Checks pending stock submission, duplicate submission prevention, cancellation rules, and API rejection recovery.',
'stock-usability-check':'Checks stock form controls, optional unit data, per-unit conditions, detail presentation, and responsive fit.',
'validate-interactions':'Exercises inventory pagination, card/table switching, search, item selection, empty state, and mobile navigation.',
'validate-layout':'Measures dashboard and inventory layout at desktop, tablet, and mobile viewport widths.'
};
const summaryMap={
'.agents/skills/antislop/SKILL.md':'Project-local design quality guidance that sets visual, responsive, accessibility, and evidence-based UI requirements.',
'.agents/skills/housekeeping-context/SKILL.md':'Project handoff guide for resuming Housekeeping work by checking the context snapshot and recent development log.',
'.agents/skills/playwright/references/cli.md':'Playwright CLI reference covering browser navigation, interaction, extraction, DevTools, and session commands.',
'.agents/skills/playwright/references/workflows.md':'Playwright workflow guide for browser interaction loops, form submission, data extraction, debugging, and configuration.',
'.agents/skills/playwright/scripts/playwright_cli.sh':'Shell wrapper that invokes the Playwright CLI and forwards an optional saved session.',
'.agents/skills/security-best-practices/SKILL.md':'Security guidance outlining review workflow, issue reporting, remediation, and general web application advice.',
'.agents/skills/systematic-debugging/condition-based-waiting-example.ts':'TypeScript examples for waiting on thread events with timeouts and predicates instead of arbitrary sleeps.',
'.agents/skills/test-driven-development/SKILL.md':'Test-driven development guide describing the red-green-refactor cycle and implementation workflow.',
'.agents/skills/test-driven-development/writing-good-tests.md':'Guidance for writing focused, maintainable tests with useful assertions and clear test structure.',
'.agents/skills/verification-before-completion/SKILL.md':'Checklist for verifying work with relevant commands and evidence before reporting completion.',
'.agents/skills/web-design-guidelines/SKILL.md':'Compact instruction for reviewing web interfaces against accessibility and interaction guidelines.',
'docs/design-history/DESIGN_SYSTEM-before-consolidation-2026-10-22.md':'Historical design-system notes preserved from before the October 2026 consolidation.',
'docs/guides/UNIT-PHOTO-STOCK-IMPLEMENTATION.md':'Implementation guide for requiring and storing physical-unit photos during stock registration.',
'eslint.config.mjs':'ESLint flat configuration for the project source and generated-file exclusions.',
'next.config.ts':'Next.js configuration for the standalone Housekeeping application.',
'.ua/config.json':'Understand-Anything project settings with English as the graph output language.'
};
const typeInfo={
'user':'Authentication and application account records', 'session':'Active sign-in session records', 'account':'External or credential account records', 'verification':'Authentication verification records', 'role':'Access role definitions', 'user_role':'User-to-role assignments', 'location':'Housekeeping storage locations', 'audit_event':'Audited operational and administrative changes', 'item':'Loanable item type catalog', 'item_unit':'Individual tracked physical inventory units', 'stock_batch':'Atomic unit stock additions', 'item_deactivation_request':'Requests and decisions for item type deactivation', 'guest_visit':'Registered guest stay and room snapshots', 'item_unit_photo':'Physical-unit condition and transaction evidence', 'borrowing':'Guest borrowing transactions', 'borrowing_line':'Individual physical units issued in borrowings', 'item_photo':'Item catalog photographs', 'return_batch':'Combined physical return events', 'return_line':'Per-unit lines in physical return events', 'borrowing_loss_report':'Reports for units unresolved after borrowing', 'borrowing_loss_settlement':'Approved compensation, replacement, or write-off decisions', 'borrowing_loss_settlement_photo':'Evidence images attached to replacement settlements'
};
const appPages={ inventory:'src/app/(workspace)/inventory/page.tsx', dashboard:'src/app/(workspace)/dashboard/page.tsx', guests:'src/app/(workspace)/guests/page.tsx', maintenance:'src/app/(workspace)/maintenance/page.tsx', loss:'src/app/(workspace)/loss/page.tsx' };
const safeTags=(...t)=>[...new Set(t.filter(Boolean))].slice(0,5);
const categoryType=(f)=>{
 if(f.path==='prisma/schema.prisma') return 'schema';
 if(f.path.endsWith('vitest.config.mts')||f.path.endsWith('migration_lock.toml')||f.path.startsWith('.impeccable/')||f.path==='.ua/config.json'||f.path.endsWith('/openai.yaml')) return 'config';
 if(f.fileCategory==='docs') return 'document';
 if(f.fileCategory==='config') return 'config';
 return 'file';
};
const nodeId=(f)=>`${categoryType(f)}:${f.path}`;
const human=(s)=>s.replace(/\.pw\.txt$/,'').replace(/[-_]+/g,' ');
const commonSummary=(f)=>{
 if(summaryMap[f.path]) return summaryMap[f.path];
 if(f.path.startsWith('output/playwright/')) { const k=path.basename(f.path,'.pw.txt'); return batchDoc[k]||`Playwright browser check artifact for ${human(k)}, recording UI interactions or diagnostic measurements.`; }
 if(f.path==='innerWidth') return 'Browser evaluation error output recording a syntax error caused by an invalid assignment expression.';
 if(f.path.startsWith('l.includes(')) return 'Standalone text artifact containing the Playwright CLI version string.';
 if(f.path==='.agents/skills/antislop/VERSION') return 'Version marker identifying the installed Anti Slop guidance package.';
 if(f.path==='.agents/skills/security-best-practices/LICENSE.txt') return 'License text for the bundled security best-practices guidance.';
 if(f.path.endsWith('/agents/openai.yaml')) return `Agent interface metadata for the ${f.path.includes('playwright')?'Playwright':'security review'} skill.`;
 if(f.path==='.impeccable/config.local.json') return 'Local Impeccable settings recording the user consent preference for its review hook.';
 if(f.path==='.impeccable/live/config.json') return 'Live Impeccable injection settings targeting the application layout.';
 if(f.path==='.impeccable/config.json') return 'Impeccable configuration for its build output and review hook limits.';
 if(f.path==='output/verify-drawer-layout.mjs') return 'Browser verification script for the inventory unit drawer layout.';
 if(f.path==='output/verify-unit-details.mjs') return 'Browser verification script for inventory unit detail presentation and interaction.';
 if(f.path==='scripts/create-dev-user.ts') return 'Development utility that provisions local Housekeeping users and role assignments.';
 if(f.path==='scripts/qa/loss-workflow.mjs') return 'End-to-end browser workflow for guest borrowing loss reports and Supervisor settlement decisions.';
 if(f.path.startsWith('prisma/migrations/')) { const base=path.basename(path.dirname(f.path)); return `PostgreSQL migration ${base} changes Housekeeping authentication, inventory, guest borrowing, returns, or loss-settlement data structures.`; }
 if(f.path==='prisma/schema.prisma') return 'Prisma data model defining PostgreSQL authentication, inventory, guest visit, borrowing, return, audit, and loss-settlement records.';
 if(f.path==='prisma/migrations/migration_lock.toml') return 'Prisma migration provider lock declaring PostgreSQL as the migration database.';
 const basename=path.basename(f.path);
 if(f.path.includes('/error.tsx')) return `Next.js error boundary for the ${f.path.includes('/guests/')?'guest':f.path.includes('/loss/')?'loss':'maintenance'} workspace route, with a retry action.`;
 if(f.path.includes('/loading.tsx')) return `Next.js loading state for the ${f.path.includes('/guests/')?'guest':f.path.includes('/loss/')?'loss':'maintenance'} workspace route.`;
 if(f.path.includes('/not-found.tsx')) return `Next.js not-found state for the ${f.path.includes('/loss/')?'borrowing loss report':'maintenance handover'} detail route.`;
 if(f.path==='src/app/layout.tsx') return 'Root Next.js layout that applies global styles and wraps application routes in the document shell.';
 if(f.path==='src/app/page.tsx') return 'Root route that redirects visitors to the operational dashboard.';
 if(f.path==='src/app/globals.css') return 'Global application styles for shared page layout, color tokens, and base elements.';
 if(f.path==='src/app/login/login.module.css') return 'Scoped styles for the Housekeeping login screen.';
 if(f.path==='tests/setup.ts') return 'Shared Vitest setup module loaded before unit tests.';
 if(f.path==='vitest.config.mts') return 'Vitest configuration for Node-based TypeScript tests, path aliases, and shared setup.';
 return `${categoryType(f)==='document'?'Project documentation':'Project file'} for ${basename}, supporting the Housekeeping application workflow.`;
};
const complexity=(size)=>size>=250?'complex':size>=80?'moderate':'simple';
const baseTags=(f)=>{
 const cat=categoryType(f); const ext=path.extname(f.path).slice(1).toLowerCase();
 const t=[];
 if(cat==='document') t.push('documentation'); else if(cat==='config') t.push('configuration'); else if(cat==='schema') t.push('database','schema-definition'); else if(cat==='file') t.push(f.fileCategory==='script'?'script':'source-file');
 if(ext) t.push(ext==='pw.txt'?'playwright':'format-'+ext.replace(/[^a-z0-9]+/g,'-'));
 if(f.path.includes('playwright')) t.push('browser-check');
 if(f.path.includes('prisma/migrations')) t.push('database','migration');
 if(f.path.includes('loss')||f.path.includes('borrowing_loss')) t.push('borrowing-loss');
 if(f.path.includes('inventory')||f.path.includes('stock')||f.path.includes('item')) t.push('inventory');
 if(f.path.includes('.agents/skills')) t.push('agent-guidance');
 return safeTags(...t,'housekeeping');
};
const nodes=[],edges=[];
const batches=JSON.parse(fs.readFileSync(path.join(root,'.ua/intermediate/batches.json'),'utf8')).batches;
const selected=batches.filter(b=>[29,30,31,32,33].includes(b.batchIndex));
const files=new Map();
for(const b of selected) for(const f of b.files) files.set(f.path,f);
for(const f of files.values()){
 const type=categoryType(f), id=nodeId(f);
 nodes.push({id,type,name:type==='file'||type==='document'||type==='config'||type==='schema'?path.basename(f.path):path.basename(f.path),filePath:f.path,summary:commonSummary(f),tags:baseTags(f),complexity:complexity(f.sizeLines)});
}
for(const b of selected){
 const result=JSON.parse(fs.readFileSync(path.join(root,`.ua/tmp/ua-file-extract-results-${b.batchIndex}.json`),'utf8'));
 for(const f of b.files){
  const src=nodeId(f);
  for(const targetPath of (b.batchImportData[f.path]||[])) edges.push({source:src,target:`file:${targetPath}`,type:'imports',direction:'forward',weight:0.7});
  const parsed=result.results.find(r=>r.path===f.path);
  if(!parsed) continue;
  const exported=new Set((parsed.exports||[]).map(e=>e.name));
  for(const fn of parsed.functions||[]){
   const lines=fn.endLine-fn.startLine+1;
   if(lines<10&&!exported.has(fn.name)) continue;
   const fid=`function:${f.path}:${fn.name}`;
   if(nodes.some(n=>n.id===fid)) continue;
   nodes.push({id:fid,type:'function',name:fn.name,filePath:f.path,lineRange:[fn.startLine,fn.endLine],summary:`${fn.name} implements an exported or substantial operation in ${path.basename(f.path)}.`,tags:safeTags('function',exported.has(fn.name)?'exported':'implementation',f.path.includes('loss')?'borrowing-loss':'application-logic'),complexity:complexity(lines)});
   edges.push({source:src,target:fid,type:'contains',direction:'forward',weight:1.0});
   if(exported.has(fn.name)) edges.push({source:src,target:fid,type:'exports',direction:'forward',weight:0.8});
  }
 }
}
// Add canonical database table nodes from the Prisma schema, then connect migrations to affected tables.
const schema=fs.readFileSync(path.join(root,'prisma/schema.prisma'),'utf8');
const modelNames=[...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map(m=>m[1]);
const dbTables=[];
for(let i=0;i<modelNames.length;i++){
 const name=modelNames[i], start=schema.indexOf(`model ${name} {`), nextModel=schema.indexOf('\nmodel ',start+1), nextEnum=schema.indexOf('\nenum ',start+1);
 let end=[nextModel,nextEnum].filter(x=>x>=0).sort((a,b)=>a-b)[0]??schema.length; const block=schema.slice(start,end);
 const mapped=block.match(/@@map\("([^"]+)"\)/); const table=mapped?.[1]??name;
 dbTables.push(table);
 const id=`table:prisma/schema.prisma:${table}`;
 nodes.push({id,type:'table',name:table,filePath:'prisma/schema.prisma',summary:typeInfo[table]||`${name} model persisted as a PostgreSQL table in the Housekeeping data model.`,tags:safeTags('database','table','prisma-schema','housekeeping'),complexity:block.split('\n').length>35?'moderate':'simple'});
 edges.push({source:'schema:prisma/schema.prisma',target:id,type:'defines_schema',direction:'forward',weight:0.8});
}
const tableSet=new Set(dbTables);
for(const f of files.values()) if(f.path.startsWith('prisma/migrations/')&&f.path.endsWith('migration.sql')){
 const sql=fs.readFileSync(path.join(root,f.path),'utf8');
 const affected=[...sql.matchAll(/(?:CREATE TABLE|ALTER TABLE)\s+"([^"]+)"/gi)].map(m=>m[1]);
 for(const table of new Set(affected)) if(tableSet.has(table)) edges.push({source:`file:${f.path}`,target:`table:prisma/schema.prisma:${table}`,type:'migrates',direction:'forward',weight:0.7});
}
const schemaCfg='config:prisma/migrations/migration_lock.toml';
if(nodes.some(n=>n.id===schemaCfg)) edges.push({source:schemaCfg,target:'schema:prisma/schema.prisma',type:'configures',direction:'forward',weight:0.6});
// Relate the UI check artifacts to the application route they exercise.
for(const f of files.values()) if(f.path.startsWith('output/playwright/')){
 const s=commonSummary(f); const page=s.includes('dashboard')?'dashboard':s.includes('guest')?'guests':s.includes('maintenance')?'maintenance':s.includes('loss')?'loss':'inventory';
 const target=`file:${appPages[page]}`;
 edges.push({source:`document:${f.path}`,target,type:'related',direction:'forward',weight:0.5});
}
// Route shell imports the global stylesheet.
const outMap=new Map();
for(const b of selected){
 const ns=nodes.filter(n=>n.filePath&&b.files.some(f=>f.path===n.filePath));
 const ids=new Set(ns.map(n=>n.id));
 const es=edges.filter(e=>ids.has(e.source)|| (b.batchIndex===32&&e.type==='defines_schema'&&e.source==='schema:prisma/schema.prisma'));
 // For SQL targets, include no nodes outside the batch except canonical tables from schema are included with batch 32.
 const out={nodes:ns,edges:es};
 const name=path.join(root,`.ua/intermediate/batch-${b.batchIndex}.json`);
 fs.writeFileSync(name,JSON.stringify(out,null,2)+'\n');
 outMap.set(b.batchIndex,{nodes:ns.length,edges:es.length});
}
console.log(JSON.stringify({files:files.size,tableNodes:dbTables.length,batches:Object.fromEntries(outMap)},null,2));

