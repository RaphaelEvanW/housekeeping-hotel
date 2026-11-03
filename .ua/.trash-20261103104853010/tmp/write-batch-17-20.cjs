const fs = require('node:fs');
const path = require('node:path');
const root = process.cwd();
for (let batchIndex = 17; batchIndex <= 20; batchIndex++) {
  const extracted = JSON.parse(fs.readFileSync(path.join(root, `.ua/tmp/ua-file-extract-results-${batchIndex}.json`), 'utf8'));
  const nodes = extracted.results.map(file => {
    const basename = path.posix.basename(file.path);
    let type = file.fileCategory === 'docs' ? 'document' : 'file';
    let summary = '';
    let tags = ['documentation', 'reference', 'project-guidance'];
    if (file.path.startsWith('.agents/skills/systematic-debugging/')) {
      const summaries = {
        'CREATION-LOG.md': ['Records the source material, structure, safeguards, and evaluation approach used to assemble the systematic-debugging skill.', ['documentation', 'debugging', 'skill-design']],
        'SKILL.md': ['Defines a root-cause-first debugging process with investigation, pattern analysis, hypothesis testing, and implementation phases.', ['documentation', 'debugging', 'workflow']],
        'condition-based-waiting.md': ['Explains replacing arbitrary sleeps with polling for explicit conditions, including implementation patterns and common mistakes.', ['documentation', 'debugging', 'async-waiting']],
        'defense-in-depth.md': ['Describes validating assumptions at multiple layers, from entry points through business logic and environment guards.', ['documentation', 'debugging', 'validation']],
        'find-polluter.sh': ['Bisects a test-file set to identify which test creates an unwanted file or state.', ['test', 'shell-script', 'debugging']],
        'root-cause-tracing.md': ['Shows how to trace a symptom backward through its callers to the original trigger, with stack-trace and test-pollution techniques.', ['documentation', 'debugging', 'root-cause']],
        'test-academic.md': ['Presents an academic-context evaluation scenario for checking whether the systematic-debugging guidance is applied appropriately.', ['documentation', 'debugging', 'evaluation']],
        'test-pressure-1.md': ['Tests debugging behavior under an emergency production-fix scenario with time pressure and a tempting quick fix.', ['documentation', 'debugging', 'evaluation', 'time-pressure']],
        'test-pressure-2.md': ['Tests debugging behavior under sunk-cost pressure and exhaustion, asking the reader to choose a response.', ['documentation', 'debugging', 'evaluation', 'decision-making']],
        'test-pressure-3.md': ['Tests debugging behavior when authority and social pressure encourage skipping a disciplined investigation.', ['documentation', 'debugging', 'evaluation', 'decision-making']],
      };
      [summary, tags] = summaries[basename];
      if (basename === 'find-polluter.sh') type = 'file';
    } else {
      const headings = file.sections || [];
      const title = headings[0]?.heading || path.posix.basename(file.path, '.md');
      if (basename === 'AGENTS.md') {
        summary = 'Compiles the repository’s React and Next.js performance guidance into prioritized rules spanning async work, bundles, server rendering, client fetching, rendering, and JavaScript.';
        tags = ['documentation', 'react', 'nextjs', 'performance'];
      } else if (basename === 'README.md') {
        summary = 'Describes the rule repository structure and the workflows for installing dependencies, building the compiled guide, validating rules, and adding a new rule.';
        tags = ['documentation', 'react', 'repository-guide'];
      } else if (basename === 'SKILL.md') {
        summary = 'Explains when and how to apply the React and Next.js performance rules, including priority categories and quick-reference guidance.';
        tags = ['documentation', 'react', 'nextjs', 'performance'];
      } else if (basename === '_sections.md') {
        summary = 'Lists the eight performance-rule categories and their names, priorities, and identifiers.';
        tags = ['documentation', 'react', 'performance', 'taxonomy'];
      } else if (basename === '_template.md') {
        summary = 'Provides a reusable structure for authoring an individual React or Next.js performance rule.';
        tags = ['documentation', 'react', 'rule-authoring'];
      } else {
        const group = basename.split('-')[0];
        const tagsByGroup = { advanced: 'advanced-patterns', async: 'async-performance', bundle: 'bundle-optimization', client: 'client-performance', js: 'javascript-performance', rendering: 'rendering-performance', rerender: 'rerender-optimization', server: 'server-performance' };
        summary = `Documents the React and Next.js performance guideline “${title},” explaining the recommended implementation pattern and its rationale.`;
        tags = ['documentation', 'react', 'performance', tagsByGroup[group] || 'react-performance'];
      }
    }
    const complexity = file.nonEmptyLines > 200 ? 'complex' : file.nonEmptyLines >= 50 ? 'moderate' : 'simple';
    return { id: `${type}:${file.path}`, type, name: basename, filePath: file.path, summary, tags, complexity };
  });
  const edges = [];
  if (batchIndex === 17) {
    const skill = 'document:.agents/skills/systematic-debugging/SKILL.md';
    for (const target of ['document:.agents/skills/systematic-debugging/root-cause-tracing.md', 'document:.agents/skills/systematic-debugging/defense-in-depth.md', 'document:.agents/skills/systematic-debugging/condition-based-waiting.md']) edges.push({ source: skill, target, type: 'documents', direction: 'forward', weight: 0.5 });
    edges.push({ source: 'document:.agents/skills/systematic-debugging/root-cause-tracing.md', target: 'file:.agents/skills/systematic-debugging/find-polluter.sh', type: 'documents', direction: 'forward', weight: 0.5 });
  }
  const outPath = path.join(root, `.ua/intermediate/batch-${batchIndex}.json`);
  fs.writeFileSync(outPath, JSON.stringify({ nodes, edges }, null, 2));
  JSON.parse(fs.readFileSync(outPath, 'utf8'));
  process.stdout.write(`batch-${batchIndex}.json nodes=${nodes.length} edges=${edges.length}\n`);
}
