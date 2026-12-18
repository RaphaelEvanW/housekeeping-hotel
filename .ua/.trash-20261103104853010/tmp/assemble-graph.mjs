import fs from 'node:fs';
const root = process.cwd();
const inter = `${root}/.ua/intermediate`;
const scan = JSON.parse(fs.readFileSync(`${inter}/scan-result.json`, 'utf8'));
const graph = JSON.parse(fs.readFileSync(`${inter}/assembled-graph.json`, 'utf8'));
const rawLayers = JSON.parse(fs.readFileSync(`${inter}/layers.json`, 'utf8'));
const rawTour = JSON.parse(fs.readFileSync(`${inter}/tour.json`, 'utf8'));
const layers = Array.isArray(rawLayers) ? rawLayers : (Array.isArray(rawLayers.layers) ? rawLayers.layers : []);
const tour = Array.isArray(rawTour) ? rawTour : (Array.isArray(rawTour.steps) ? rawTour.steps : []);
const prefixes = ['file:', 'config:', 'document:', 'service:', 'pipeline:', 'table:', 'schema:', 'resource:', 'endpoint:'];
const existing = new Set((graph.nodes || []).map(n => n.id));
const normalizeIds = values => (Array.isArray(values) ? values : []).map(v => typeof v === 'string' ? v : (v && typeof v.id === 'string' ? v.id : '')).filter(Boolean).map(id => prefixes.some(p => id.startsWith(p)) ? id : `file:${id}`).filter(id => existing.has(id));
const normalizedLayers = layers.map((layer, i) => {
  const name = layer.name || `Layer ${i + 1}`;
  const id = layer.id || `layer:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  return { id, name, description: layer.description || 'No description available', nodeIds: normalizeIds(layer.nodeIds ?? layer.nodes) };
});
const normalizedTour = tour.map((step, i) => {
  const out = { order: Number(step.order ?? i + 1), title: step.title || `Step ${i + 1}`, description: step.description || step.whyItMatters || 'No description available', nodeIds: normalizeIds(step.nodeIds ?? step.nodesToInspect) };
  if (typeof step.languageLesson === 'string') out.languageLesson = step.languageLesson;
  return out;
}).sort((a, b) => a.order - b.order);
const finalGraph = {
  version: '1.0.0',
  project: {
    name: scan.name,
    languages: scan.languages,
    frameworks: scan.frameworks,
    description: scan.description,
    analyzedAt: new Date().toISOString(),
    gitCommitHash: '7ba2a7cb90ad02877743f68feb812bbabec5372e'
  },
  nodes: graph.nodes || [],
  edges: graph.edges || [],
  layers: normalizedLayers,
  tour: normalizedTour
};
fs.writeFileSync(`${inter}/assembled-graph.json`, JSON.stringify(finalGraph, null, 2));
console.log(`Assembled ${finalGraph.nodes.length} nodes, ${finalGraph.edges.length} edges, ${finalGraph.layers.length} layers, ${finalGraph.tour.length} tour steps.`);
