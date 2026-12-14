// Display only. Read the archived examples as data, without starting Studio.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const script = read('studio/app.js');

function section(text, start, end) {
  const a = text.indexOf(start), b = text.indexOf(end, a);
  assert(a >= 0 && b > a, 'Missing report section ' + start);
  return text.slice(a, b);
}

export const markup = section(read('studio/index.html'), '<section id="view-report"', '<section id="view-source"');
export const styles = read('studio/style.css');
export const renderer = [
  'const $ = id => document.getElementById(id);',
  'const state = {};',
  section(script, 'const statusNames =', 'function showNotice('),
  section(script, 'function stepTitle(', 'function renderSteps('),
  section(script, 'function formatDuration(', 'async function startRecording('),
  `
  $('view-report').hidden = false;
  globalThis.display = ({workflow, report} = {}) => {
    state.workflow = workflow;
    state.report = report;
    renderReport();
  };
  `
].join('\n');

export function stored(name) {
  const readExample = kind => JSON.parse(read(`docs/presentation/${name}-${kind}.json`));
  const {steps} = readExample('workflow');
  const report = readExample('report');
  return {
    workflow: {steps: steps.map(({id,action,description}) => ({id,action,description}))},
    report: {
      status:report.status, verified:report.verified, durationMs:report.durationMs,
      steps:report.steps.map(({id,action,status,durationMs}) => ({id,action,status,durationMs}))
    }
  };
}
