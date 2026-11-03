const fs=require('fs');
const [inputPath,outputPath]=process.argv.slice(2);
try {
 const d=JSON.parse(fs.readFileSync(inputPath,'utf8'));
 const {nodes,edges,layers}=d;
 if(!Array.isArray(nodes)||!Array.isArray(edges)||!Array.isArray(layers)) throw new Error('Expected nodes, edges and layers arrays');
 const byId=new Map(nodes.map(n=>[n.id,n]));
 const fanIn=new Map(nodes.map(n=>[n.id,0])),fanOut=new Map(nodes.map(n=>[n.id,0]));
 for(const e of edges){if(fanIn.has(e.target))fanIn.set(e.target,fanIn.get(e.target)+1);if(fanOut.has(e.source))fanOut.set(e.source,fanOut.get(e.source)+1)}
 const ranking=(m,key)=>[...m].map(([id,v])=>({id,[key]:v,name:byId.get(id)?.name||id})).sort((a,b)=>b[key]-a[key]||a.id.localeCompare(b.id));
 const inRank=ranking(fanIn,'fanIn'),outRank=ranking(fanOut,'fanOut');
 const code=nodes.filter(n=>n.type==='file');
 const sortedOut=[...code].map(n=>fanOut.get(n.id)||0).sort((a,b)=>b-a),sortedIn=[...code].map(n=>fanIn.get(n.id)||0).sort((a,b)=>a-b);
 const p90=sortedOut[Math.max(0,Math.ceil(sortedOut.length*.1)-1)]||0;
 const p25=sortedIn[Math.max(0,Math.floor(sortedIn.length*.25))]||0;
 const entryNames=new Set(['index.ts','index.js','main.ts','main.js','app.ts','app.js','server.ts','server.js','mod.rs','main.go','main.py','main.rs','manage.py','app.py','wsgi.py','asgi.py','run.py','__main__.py','application.java','main.java','program.cs','config.ru','index.php','app.swift','application.kt','main.cpp','main.c']);
 const pathOf=n=>n.filePath||n.id.replace(/^[^:]+:/,'');
 const candidates=[];
 for(const n of nodes){let score=0;const p=pathOf(n),name=(n.name||p.split(/[\\/]/).pop()||'');if(n.type==='document'){if(p.toLowerCase()==='readme.md')score+=5;else if(/^[^/\\]+\.md$/i.test(p))score+=2;} else if(n.type==='file') {if(entryNames.has(name.toLowerCase()))score+=3;if(p.split(/[\\/]/).length<=2)score+=1;if((fanOut.get(n.id)||0)>=p90&&p90>0)score+=1;if((fanIn.get(n.id)||0)<=p25)score+=1;}if(score)candidates.push({id:n.id,score,name:n.name||name,summary:n.summary||''})}
 candidates.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 const codeStart=candidates.find(c=>byId.get(c.id)?.type==='file')?.id||null;
 const adjacency=new Map(nodes.map(n=>[n.id,[]]));
 for(const e of edges)if((e.type==='imports'||e.type==='calls')&&adjacency.has(e.source)&&adjacency.has(e.target))adjacency.get(e.source).push(e.target);
 const depthMap={},order=[];if(codeStart){const q=[codeStart];depthMap[codeStart]=0;while(q.length){const id=q.shift();order.push(id);for(const next of adjacency.get(id)||[])if(depthMap[next]===undefined){depthMap[next]=depthMap[id]+1;q.push(next)}}}
 const byDepth={};for(const id of order)(byDepth[depthMap[id]]??=[]).push(id);
 const fileGroups={documentation:['document'],infrastructure:['service','pipeline','resource'],data:['table','schema','endpoint'],config:['config']};const nonCodeFiles={};for(const [group,types] of Object.entries(fileGroups))nonCodeFiles[group]=nodes.filter(n=>types.includes(n.type)).map(n=>({id:n.id,name:n.name,type:n.type,summary:n.summary||''}));
 const dirs=new Map();for(const e of edges.filter(e=>e.type==='imports'||e.type==='calls')){if(e.source===e.target)continue;dirs.set(e.source+'\0'+e.target,(dirs.get(e.source+'\0'+e.target)||0)+1)}
 const pairs=[];for(const [k,count] of dirs){const [a,b]=k.split('\0');if(a<b&&dirs.has(b+'\0'+a)){const mutual=count+dirs.get(b+'\0'+a);pairs.push({nodes:[a,b],edgeCount:mutual})}}
 const clusters=[];const seen=new Set();pairs.sort((a,b)=>b.edgeCount-a.edgeCount);for(const pair of pairs){let group=new Set(pair.nodes);let changed=true;while(changed&&group.size<5){changed=false;for(const id of nodes.map(n=>n.id)){if(group.has(id))continue;let links=0;for(const member of group)if(dirs.has(id+'\0'+member)||dirs.has(member+'\0'+id))links++;if(links>=2){group.add(id);changed=true;if(group.size>=5)break}}}const arr=[...group].sort();const key=arr.join('|');if(!seen.has(key)){seen.add(key);let count=0;for(const a of arr)for(const b of arr)if(a!==b)count+=dirs.get(a+'\0'+b)||0;clusters.push({nodes:arr,edgeCount:count})}}
 clusters.sort((a,b)=>b.edgeCount-a.edgeCount);const summaryIndex={};for(const n of nodes)summaryIndex[n.id]={name:n.name,type:n.type,summary:n.summary||''};
 const output={scriptCompleted:true,entryPointCandidates:candidates.slice(0,5),fanInRanking:inRank.slice(0,20),fanOutRanking:outRank.slice(0,20),bfsTraversal:{startNode:codeStart,order,depthMap,byDepth},nonCodeFiles,clusters:clusters.slice(0,10),layers:{count:layers.length,list:layers},nodeSummaryIndex:summaryIndex,totalNodes:nodes.length,totalEdges:edges.length};
 fs.writeFileSync(outputPath,JSON.stringify(output,null,2));
} catch(e){process.stderr.write(e.stack+'\n');process.exit(1)}
