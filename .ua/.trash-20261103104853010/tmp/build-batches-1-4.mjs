import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const ua = path.join(root, '.ua');
const batches = JSON.parse(fs.readFileSync(path.join(ua, 'intermediate/batches.json'), 'utf8')).batches;
const words = s => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_./-]+/g, ' ').replace(/\[([^\]]+)\]/g, '$1').replace(/\s+/g, ' ').trim();
const title = s => words(s).replace(/\b\w/g, c => c.toUpperCase());
const complexity = n => n < 50 ? 'simple' : n <= 200 ? 'moderate' : 'complex';
const cleanPath = p => p.replace(/^src\//, '').replace(/\/route\.tsx?$/, '').replace(/\.tsx?$/, '');
function fileInfo(f, batch) {
  const p=f.path, base=path.basename(p), exp=(f.exports??[]).map(x=>x.name).filter(Boolean);
  const area=title(cleanPath(p).split('/').slice(-2).join(' '));
  const test=/\.test\.|\.spec\./.test(p);
  let type='file';
  if(f.fileCategory==='docs') type='document';
  else if(f.fileCategory==='config') type='config';
  else if(f.fileCategory==='infra') type=/\.github\/workflows\//.test(p)?'pipeline':'service';
  else if(f.fileCategory==='data') type=/\.prisma$/.test(p)?'schema':/\.sql$/.test(p)?'table':'schema';
  let summary, tags;
  if(test){
    const domain=title(path.basename(p).replace(/\.(test|spec)\.[^.]+$/, '').replace(/[-_]/g,' '));
    summary=`${/integration/.test(p)?'Integration':'Unit'} tests exercise ${domain} behavior and verify the expected request, validation, and state outcomes.`;
    tags=['test',/integration/.test(p)?'integration':'unit-test','housekeeping','behavior'];
  } else if(p.startsWith('src/app/api/')) {
    const route=cleanPath(p).replace(/^src\/app\/api\//,'').replace(/\//g,' / ');
    const methods=exp.filter(x=>['GET','POST','PATCH','PUT','DELETE'].includes(x));
    summary=`Implements the ${methods.length?methods.join(' and '):'HTTP'} API route for ${route}. The handler connects the request boundary to the corresponding Housekeeping workflow.`;
    tags=['api-handler','route-handler','housekeeping','request-boundary'];
  } else if(p.startsWith('src/server/')) {
    const ops=exp.slice(0,4).map(x=>words(x)).join(', ');
    summary=`Provides server-side ${area.toLowerCase()} logic${ops?`, including ${ops}`:''}. It keeps this workflow's validation and data operations in the server layer.`;
    tags=['server-logic','domain-service','housekeeping','data-access'];
  } else if(p.startsWith('src/app/')) {
    const names=exp.filter(x=>!['metadata'].includes(x));
    summary=`Renders the ${area.toLowerCase()} screen or component for the Housekeeping workspace${names.length?`, exporting ${names.join(', ')}`:''}. It presents the workflow and its related user interactions.`;
    tags=['component','housekeeping-workflow','workspace-ui','user-interaction'];
  } else if(p.startsWith('scripts/')) {
    summary=`Provides the ${area.toLowerCase()} command-line utility used for project maintenance and operational checks.`;
    tags=['script','maintenance','operations','typescript'];
  } else if(p.startsWith('prisma/')) {
    summary=`Defines ${area.toLowerCase()} seed data and setup behavior for the Prisma-backed application database.`;
    tags=['database','prisma','seed-data','setup'];
  } else if(p==='prisma.config.ts') {
    summary='Configures Prisma CLI behavior and points schema and migration commands at the project database setup.';
    tags=['configuration','prisma','database','build-system'];
  } else if(p.startsWith('tests/')) {
    summary=`Contains automated tests for ${area.toLowerCase()}, covering the related Housekeeping behavior.`;
    tags=['test','housekeeping','validation','behavior'];
  } else {
    summary=`Implements ${area.toLowerCase()} functionality within the Housekeeping application.`;
    tags=['application-code','housekeeping','typescript','workflow'];
  }
  const node={id:`${type}:${p}`, type, name:base, filePath:p, summary, tags, complexity:complexity(f.nonEmptyLines??f.totalLines)};
  return node;
}
function fnSummary(name, f, isTest) {
  if(['GET','POST','PATCH','PUT','DELETE'].includes(name)) {
    const act={GET:'Reads the requested resource or list',POST:'Processes the requested creation or workflow action',PATCH:'Validates and applies the requested partial update',PUT:'Applies the requested replacement update',DELETE:'Processes the requested removal'}[name];
    return `${act} through ${path.basename(f.path)} for ${title(cleanPath(f.path).replace(/^src\/app\/api\//,''))}.`;
  }
  if(isTest) return `Exercises the ${words(name).toLowerCase()} scenario in this test module.`;
  const n=words(name).toLowerCase();
  const verbs = name.startsWith('get')||name.startsWith('list')||name.startsWith('read')?`Reads or assembles ${n.replace(/^(get|list|read) /,'')}`:
    name.startsWith('create')||name.startsWith('add')||name.startsWith('save')?`Creates or persists ${n.replace(/^(create|add|save) /,'')}`:
    name.startsWith('update')||name.startsWith('patch')?`Updates ${n.replace(/^(update|patch) /,'')}`:
    name.startsWith('validate')||name.startsWith('parse')?`Validates or parses ${n.replace(/^(validate|parse) /,'')}`:
    name.startsWith('issue')?`Issues ${n.replace(/^issue /,'')}`:
    name.startsWith('receive')?`Processes receipt of ${n.replace(/^receive /,'')}`:
    name.startsWith('verify')?`Verifies ${n.replace(/^verify /,'')}`:
    name.startsWith('report')?`Records a report for ${n.replace(/^report /,'')}`:
    name.startsWith('recover')?`Processes recovery of ${n.replace(/^recover /,'')}`:
    name.startsWith('retire')?`Processes retirement of ${n.replace(/^retire /,'')}`:
    name.startsWith('confirm')?`Confirms ${n.replace(/^confirm /,'')}`:
    `Handles ${n}`;
  return `${verbs} as part of the ${title(cleanPath(f.path).split('/').slice(-1)[0]).toLowerCase()} workflow.`;
}
function build(idx) {
  const batch=batches.find(x=>x.batchIndex===idx);
  const extracted=JSON.parse(fs.readFileSync(path.join(ua,`tmp/ua-file-extract-results-${idx}.json`),'utf8'));
  const fileByPath=new Map(extracted.results.map(f=>[f.path,f]));
  const nodes=[], edges=[], byFile=new Map(), expSet=new Map();
  for(const f of extracted.results){
    const n=fileInfo(f,batch); nodes.push(n); byFile.set(f.path,n);
    expSet.set(f.path,new Set((f.exports??[]).map(x=>x.name)));
  }
  const fnIds=new Map();
  for(const f of extracted.results){
    const fileNode=byFile.get(f.path); const isTest=/\.test\.|\.spec\./.test(f.path); const seen=new Set();
    for(const fn of (f.functions??[])){
      if(!fn.name || seen.has(fn.name)) continue;
      const exported=expSet.get(f.path).has(fn.name), span=(fn.endLine??fn.startLine)-(fn.startLine??0)+1;
      if(!exported && span<10) continue;
      seen.add(fn.name);
      const id=`function:${f.path}:${fn.name}`; fnIds.set(`${f.path}#${fn.name}`,id);
      nodes.push({id,type:'function',name:fn.name,filePath:f.path,lineRange:[fn.startLine,fn.endLine],summary:fnSummary(fn.name,f,isTest),tags:isTest?['test-helper','scenario','housekeeping']:['function','housekeeping','workflow'],complexity:complexity(span)});
      edges.push({source:fileNode.id,target:id,type:'contains',direction:'forward',weight:1.0});
      if(exported) edges.push({source:fileNode.id,target:id,type:'exports',direction:'forward',weight:0.8});
    }
    for(const cls of (f.classes??[])){
      const exported=expSet.get(f.path).has(cls.name), span=(cls.endLine??cls.startLine)-(cls.startLine??0)+1;
      if(!exported && (cls.methods?.length??0)<2 && span<20) continue;
      const id=`class:${f.path}:${cls.name}`;
      nodes.push({id,type:'class',name:cls.name,filePath:f.path,lineRange:[cls.startLine,cls.endLine],summary:`Defines ${words(cls.name).toLowerCase()} as a reusable type for ${title(cleanPath(f.path).split('/').slice(-1)[0]).toLowerCase()}.`,tags:['class','housekeeping','domain-type'],complexity:complexity(span)});
      edges.push({source:fileNode.id,target:id,type:'contains',direction:'forward',weight:1.0});
      if(exported) edges.push({source:fileNode.id,target:id,type:'exports',direction:'forward',weight:0.8});
    }
    for(const call of (f.callGraph??[])){
      const source=fnIds.get(`${f.path}#${call.caller}`); const target=fnIds.get(`${f.path}#${call.callee}`);
      if(source && target && source!==target) edges.push({source,target,type:'calls',direction:'forward',weight:0.8});
    }
    for(const targetPath of batch.batchImportData[f.path]??[]){
      edges.push({source:fileNode.id,target:`file:${targetPath}`,type:'imports',direction:'forward',weight:0.7});
    }
  }
  const expectedImports=Object.entries(batch.batchImportData).reduce((n,[p,arr])=>n+(byFile.has(p)?arr.length:0),0);
  const actualImports=edges.filter(e=>e.type==='imports').length;
  if(expectedImports!==actualImports) throw new Error(`batch ${idx}: import count ${actualImports} != ${expectedImports}`);
  const parts=Math.ceil(Math.max(nodes.length/60,edges.length/120));
  const sortedFiles=[...extracted.results].sort((a,b)=>a.path.localeCompare(b.path));
  const per=Math.ceil(sortedFiles.length/Math.max(1,parts));
  const written=[];
  for(let p=0;p<parts;p++){
    const paths=new Set(sortedFiles.slice(p*per,(p+1)*per).map(f=>f.path));
    const partNodes=nodes.filter(n=>paths.has(n.filePath));
    const ids=new Set(partNodes.map(n=>n.id));
    const partEdges=edges.filter(e=>ids.has(e.source));
    const file=`batch-${idx}-part-${p+1}.json`;
    fs.writeFileSync(path.join(ua,'intermediate',file),JSON.stringify({nodes:partNodes,edges:partEdges},null,2));
    written.push({file,nodes:partNodes.length,edges:partEdges.length});
  }
  return {idx,files:extracted.results.length,nodeCount:nodes.length,edgeCount:edges.length,expectedImports,parts:written,skipped:extracted.filesSkipped??[],unreadable:extracted.filesUnreadable??[]};
}
for(const idx of [1,2,3,4]) console.log(JSON.stringify(build(idx)));



