const fs=require('fs');
const base='D:/Raphael/Projects/Housekeeping/housekeeping/.ua';
const graph=JSON.parse(fs.readFileSync(base+'/intermediate/assembled-graph.json','utf8'));
const layers=JSON.parse(fs.readFileSync(base+'/intermediate/layers.json','utf8'));
const lite=layers.map(({id,name,description})=>({id,name,description}));
fs.writeFileSync(base+'/tmp/ua-tour-input.json',JSON.stringify({nodes:graph.nodes,edges:graph.edges,layers:lite},null,2));
