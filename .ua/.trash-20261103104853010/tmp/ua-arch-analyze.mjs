import { readFileSync, writeFileSync } from 'node:fs';
const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const {fileNodes, importEdges, allEdges} = input;
const nodeById = new Map(fileNodes.map(n => [n.id,n]));
const paths = fileNodes.map(n => String(n.filePath || n.id).replaceAll('\\','/'));
const pathParts = paths.map(p => p.split('/'));
let common = pathParts.length ? pathParts[0].slice(0,-1) : [];
for (const parts of pathParts.slice(1)) { let i=0; while(i<common.length && i<parts.length-1 && common[i]===parts[i]) i++; common=common.slice(0,i); }
const commonPrefix = common.length ? common.join('/') + '/' : '';
const patternMap = {
  api:'api', routes:'api', controllers:'api', endpoints:'api', handlers:'api', routers:'api',
  services:'service', core:'service', lib:'service', domain:'service', logic:'service', internal:'service',
  models:'data', db:'data', data:'data', persistence:'data', repository:'data', entities:'data', migrations:'data', sql:'data', database:'data', schema:'data',
  components:'ui', views:'ui', pages:'ui', ui:'ui', layouts:'ui', screens:'ui', app:'ui',
  middleware:'middleware', plugins:'middleware', interceptors:'middleware', guards:'middleware',
  utils:'utility', helpers:'utility', common:'utility', shared:'utility', tools:'utility', pkg:'utility',
  config:'config', constants:'config', env:'config', settings:'config', management:'config', commands:'config',
  test:'test', tests:'test', '__tests__':'test', spec:'test', specs:'test',
  types:'types', interfaces:'types', contracts:'types', dtos:'types', dto:'types', request:'types', response:'types',
  hooks:'hooks', store:'state', state:'state', reducers:'state', actions:'state', slices:'state',
  assets:'assets', static:'assets', public:'assets', docs:'documentation', documentation:'documentation', wiki:'documentation',
  deploy:'infrastructure', deployment:'infrastructure', infra:'infrastructure', infrastructure:'infrastructure', docker:'infrastructure', k8s:'infrastructure', kubernetes:'infrastructure', helm:'infrastructure', charts:'infrastructure',
  '.github':'ci-cd', '.gitlab':'ci-cd', '.circleci':'ci-cd', cmd:'entry', bin:'entry'
};
const filePattern = p => { const s=p.toLowerCase(); const b=s.split('/').pop(); if(/(^|\/)([^/]+\.)?(test|spec)\.[^/]+$/.test(s) || /(^|\/)test_[^/]+\.py$/.test(s) || /_test\.(go|rs|cc|cpp|cxx)$/.test(s))return 'test'; if(b.endsWith('.d.ts'))return 'types'; if(['dockerfile','compose.yaml','compose.yml','makefile'].includes(b)||b.startsWith('docker-compose.')||b.endsWith('.tf')||b.endsWith('.tfvars'))return 'infrastructure'; if(b.endsWith('.sql'))return 'data'; if(b.endsWith('.md')||b.endsWith('.rst')||b.endsWith('.txt')||b.endsWith('.mdx'))return 'documentation'; if(/(^|\/)\.github\/workflows\//.test(s))return 'ci-cd'; if(/(^|\/)package\.json$|(^|\/)tsconfig\.[^/]+$|(^|\/)next\.config\./.test(s))return 'config'; if(/(^|\/)index\.(ts|js)$/.test(s))return 'entry'; return 'project'; };
const groupFor = p => { let q=p; if(commonPrefix && q.startsWith(commonPrefix)) q=q.slice(commonPrefix.length); const parts=q.split('/').filter(Boolean); if(parts.length>1)return parts[0]; if(parts.length===1)return filePattern(p); return 'project'; };
const directoryGroups={}, nodeTypeGroups={}; const groupById=new Map(), pathById=new Map();
for(const n of fileNodes){ const p=String(n.filePath||n.id).replaceAll('\\','/'); const group=groupFor(p); (directoryGroups[group]??=[]).push(n.id); (nodeTypeGroups[n.type]??=[]).push(n.id); groupById.set(n.id,group); pathById.set(n.id,p); }
const fanIn={},fanOut={}, adjacency=new Map(); for(const n of fileNodes) adjacency.set(n.id,{out:new Set(),in:new Set()});
const inter=new Map(), density=new Map();
for(const e of importEdges){ const a=adjacency.get(e.source), b=adjacency.get(e.target); if(!a||!b)continue; a.out.add(e.target); b.in.add(e.source); const ga=groupById.get(e.source),gb=groupById.get(e.target); const k=`${ga}\u0000${gb}`; inter.set(k,(inter.get(k)||0)+1); for(const g of new Set([ga,gb])){ const d=density.get(g)||{internalEdges:0,totalEdges:0}; d.totalEdges++; if(ga===gb)d.internalEdges++; density.set(g,d); } }
for(const [id,a] of adjacency){ if(a.in.size)fanIn[id]=a.in.size; if(a.out.size)fanOut[id]=a.out.size; }
const interGroupImports=[...inter].map(([k,count])=>{const [from,to]=k.split('\u0000');return {from,to,count};}).sort((a,b)=>b.count-a.count||a.from.localeCompare(b.from)||a.to.localeCompare(b.to));
const intraGroupDensity=Object.fromEntries([...density].map(([g,d])=>[g,{...d,density:d.totalEdges?d.internalEdges/d.totalEdges:0}]));
const cross=new Map(); for(const e of allEdges){const a=nodeById.get(e.source),b=nodeById.get(e.target);if(!a||!b)continue;const k=`${a.type}\u0000${b.type}\u0000${e.type}`;cross.set(k,(cross.get(k)||0)+1);}
const crossCategoryEdges=[...cross].map(([k,count])=>{const [fromType,toType,edgeType]=k.split('\u0000');return{fromType,toType,edgeType,count};}).sort((a,b)=>b.count-a.count);
const direction=new Map();for(const e of interGroupImports){if(e.from===e.to)continue;const k=[e.from,e.to].sort().join('\u0000');const d=direction.get(k)||{a:e.from,b:e.to,ab:0,ba:0};if(e.from===d.a)d.ab=e.count;else d.ba=e.count;direction.set(k,d);}
const dependencyDirection=[...direction.values()].map(d=>d.ab>=d.ba?{dependent:d.a,dependsOn:d.b,weight:d.ab}:{dependent:d.b,dependsOn:d.a,weight:d.ba}).sort((a,b)=>b.weight-a.weight);
const fileStats={totalFileNodes:fileNodes.length,filesPerGroup:Object.fromEntries(Object.entries(directoryGroups).map(([g,ids])=>[g,ids.length])),nodeTypeCounts:Object.fromEntries(Object.entries(nodeTypeGroups).map(([t,ids])=>[t,ids.length]))};
const pList=fileNodes.map(n=>String(n.filePath||'').replaceAll('\\','/')); const lower=pList.map(p=>p.toLowerCase());
const infraFiles=pList.filter(p=>/(^|\/)(dockerfile(?:\.[^/]*)?|compose\.ya?ml|docker-compose\.[^/]+|makefile|[^/]+\.tf|[^/]+\.tfvars)$/.test(p.toLowerCase())||/\.github\/workflows\//i.test(p));
const deploymentTopology={hasDockerfile:lower.some(p=>/(^|\/)dockerfile(?:\.[^/]*)?$/.test(p)),hasCompose:lower.some(p=>/(^|\/)(compose\.ya?ml|docker-compose\.[^/]+)$/.test(p)),hasK8s:lower.some(p=>/(^|\/)(k8s|kubernetes|helm)\//.test(p)),hasTerraform:lower.some(p=>/\.tf(vars)?$/.test(p)),hasCI:lower.some(p=>/\.github\/workflows\//.test(p)||/\.gitlab-ci\.yml$/.test(p)||/jenkinsfile$/.test(p)),infraFiles};
const schemaFiles=pList.filter(p=>/\.prisma$|\.graphql$|\.gql$|\.proto$|(^|\/)schema\./i.test(p)); const migrationFiles=pList.filter(p=>/(^|\/)migrations?\//i.test(p)); const dataModelFiles=pList.filter(p=>/^src\/(?:server|lib)\//.test(p)&&/db|model|item|guest|borrow|return/i.test(p)); const apiHandlerFiles=pList.filter(p=>/^src\/app\/api\/.+\/route\.(ts|js)$/.test(p));
const groupsWithDocs=Object.keys(directoryGroups).filter(g=>directoryGroups[g].some(id=>nodeById.get(id)?.type==='document'||/readme\.md$/i.test(pathById.get(id)||''))).length; const allGroups=Object.keys(directoryGroups);
const result={scriptCompleted:true,commonPathPrefix:commonPrefix,directoryGroups,nodeTypeGroups,importEdges:importEdges.length,crossCategoryEdges,interGroupImports,intraGroupDensity,patternMatches:Object.fromEntries(allGroups.map(g=>[g,patternMap[g.toLowerCase()]||'unclassified'])),deploymentTopology,dataPipeline:{schemaFiles,migrationFiles,dataModelFiles,apiHandlerFiles},docCoverage:{groupsWithDocs,totalGroups:allGroups.length,coverageRatio:allGroups.length?groupsWithDocs/allGroups.length:0,undocumentedGroups:allGroups.filter(g=>!directoryGroups[g].some(id=>nodeById.get(id)?.type==='document'||/readme\.md$/i.test(pathById.get(id)||'')))},dependencyDirection,fileStats,fileFanIn:fanIn,fileFanOut:fanOut};
writeFileSync(process.argv[3],JSON.stringify(result,null,2)); console.log(`Analyzed ${fileNodes.length} file-level nodes in ${allGroups.length} groups; ${importEdges.length} imports and ${allEdges.length} all-type edges.`);
