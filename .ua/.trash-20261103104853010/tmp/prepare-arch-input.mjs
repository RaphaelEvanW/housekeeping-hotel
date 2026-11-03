import { readFileSync, writeFileSync } from 'node:fs';
const graph = JSON.parse(readFileSync('.ua/intermediate/assembled-graph.json','utf8'));
const fileTypes = new Set(['file','config','document','service','pipeline','table','schema','resource','endpoint']);
const fileNodes = graph.nodes.filter(n => fileTypes.has(n.type)).map(({id,type,name,filePath,summary,tags}) => ({id,type,name,filePath,summary,tags}));
const ids = new Set(fileNodes.map(n => n.id));
const allEdges = graph.edges.filter(e => ids.has(e.source) && ids.has(e.target)).map(({source,target,type}) => ({source,target,type}));
const importEdges = allEdges.filter(e => e.type === 'imports');
writeFileSync('.ua/tmp/ua-arch-input.json', JSON.stringify({fileNodes,importEdges,allEdges},null,2));
console.log(`Prepared ${fileNodes.length} file-level nodes and ${allEdges.length} file-level edges (${importEdges.length} imports).`);
