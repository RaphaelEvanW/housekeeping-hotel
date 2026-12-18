import { readFileSync, writeFileSync } from 'node:fs';
const graph=JSON.parse(readFileSync('.ua/intermediate/assembled-graph.json','utf8'));
const analysis=JSON.parse(readFileSync('.ua/tmp/ua-arch-results.json','utf8'));
const fileTypes=new Set(['file','config','document','service','pipeline','table','schema','resource','endpoint']);
const nodes=graph.nodes.filter(n=>fileTypes.has(n.type));
const groups={
 'layer:ui':{name:'UI & Route Pages',description:'Next.js App Router pages, layouts, forms, and reusable interface components for housekeeping staff and managers.',nodeIds:[]},
 'layer:api':{name:'HTTP API',description:'Next.js route handlers that validate requests, authorize operational actions, and expose guest, inventory, borrowing, return, and administration endpoints.',nodeIds:[]},
 'layer:service':{name:'Domain Services & Shared Logic',description:'Server workflows and shared business rules for inventory, guest visits, borrowing, returns, maintenance, loss handling, permissions, and history.',nodeIds:[]},
 'layer:data':{name:'Data & Persistence',description:'Prisma schema, generated table model nodes, database migrations, and database access foundations that persist operational records.',nodeIds:[]},
 'layer:test':{name:'Tests & Verification',description:'Unit and integration tests, browser snapshots, and verification scripts used to check Housekeeping workflows and interface behavior.',nodeIds:[]},
 'layer:config':{name:'Configuration',description:'Application manifests, TypeScript, linting, test, environment-example, and Prisma tooling configuration.',nodeIds:[]},
 'layer:infrastructure':{name:'Local Infrastructure',description:'Local Docker Compose infrastructure for the PostgreSQL development and test databases.',nodeIds:[]},
 'layer:documentation':{name:'Project Documentation & Guidance',description:'Product and domain specifications, operational and design notes, contributor guidance, skills, and supporting project artifacts.',nodeIds:[]}
};
const add=(layer,n)=>{if(!groups[layer])throw new Error(`Unknown layer ${layer}`);groups[layer].nodeIds.push(n.id);};
const norm=p=>String(p||'').replaceAll('\\','/');
for(const n of nodes){const p=norm(n.filePath||n.id);const b=p.split('/').pop().toLowerCase();
  if(n.type==='table'||n.type==='schema'||p.startsWith('prisma/')){add('layer:data',n);continue;}
  if(n.type==='service'||n.type==='resource'||n.type==='pipeline'){add('layer:infrastructure',n);continue;}
  if(n.type==='config'){add('layer:config',n);continue;}
  if(n.type==='document'){
    if(p.startsWith('.playwright-cli/')||p.startsWith('output/playwright/'))add('layer:test',n);
    else add('layer:documentation',n);
    continue;
  }
  if(n.type==='endpoint'){add('layer:api',n);continue;}
  if(n.type!=='file'){add('layer:documentation',n);continue;}
  if(p.startsWith('src/app/api/')){add('layer:api',n);continue;}
  if(p.startsWith('src/app/')){add('layer:ui',n);continue;}
  if(p==='src/server/db.ts'||p.startsWith('prisma/')){add('layer:data',n);continue;}
  if(p.startsWith('src/server/')||p.startsWith('src/lib/')){add('layer:service',n);continue;}
  if(p.startsWith('tests/')||p.startsWith('.playwright-cli/')||p.startsWith('output/playwright/')||(/^scripts\/(?:.*test.*|migrate-test|verify)/i.test(p))){add('layer:test',n);continue;}
  if(p.startsWith('public/')||p.startsWith('src/components/')||p.startsWith('src/styles/')){add('layer:ui',n);continue;}
  if(/(^|\/)(dockerfile|compose\.ya?ml)$/.test(p.toLowerCase())||p.startsWith('.github/workflows/')){add('layer:infrastructure',n);continue;}
  if(p.startsWith('src/')){add('layer:service',n);continue;}
  if(p.startsWith('output/')||p.startsWith('.impeccable/')||p.startsWith('anti-slop/')||p.startsWith('design-previews/')||p.startsWith('.agents/')){add('layer:documentation',n);continue;}
  if(p.startsWith('scripts/')){add('layer:test',n);continue;}
  // Root-level project files are configuration unless their node is documentation.
  add('layer:config',n);
}
const layers=Object.entries(groups).filter(([,v])=>v.nodeIds.length>0).map(([id,v])=>({id,name:v.name,description:v.description,nodeIds:[...new Set(v.nodeIds)]}));
const expected=new Set(nodes.map(n=>n.id));const counts=new Map();for(const l of layers)for(const id of l.nodeIds)counts.set(id,(counts.get(id)||0)+1);
const missing=[...expected].filter(id=>!counts.has(id));const repeated=[...counts].filter(([,c])=>c!==1).map(([id,c])=>`${id}(${c})`);const extra=[...counts.keys()].filter(id=>!expected.has(id));
if(layers.length<3||layers.length>10||missing.length||repeated.length||extra.length)throw new Error(JSON.stringify({layers:layers.length,expected:expected.size,assigned:counts.size,missing:missing.slice(0,20),repeated:repeated.slice(0,20),extra:extra.slice(0,20)}));
const groupCount=analysis.fileStats.totalFileNodes;if(groupCount!==expected.size)throw new Error(`Structural analysis input had ${groupCount}, current graph has ${expected.size}`);
writeFileSync('.ua/intermediate/layers.json',JSON.stringify(layers,null,2));
console.log(`Wrote ${layers.length} layers covering ${counts.size}/${expected.size} file-level nodes.`);for(const l of layers)console.log(`${l.name}: ${l.nodeIds.length}`);
