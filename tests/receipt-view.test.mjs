import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { markup, renderer, stored } from './receipt-fixture.mjs';

const { Window } = createRequire(import.meta.url)('happy-dom');
function mount(t) {
  const dom = new Window({settings:{
    disableJavaScriptEvaluation:true, disableCSSFileLoading:true,
    disableJavaScriptFileLoading:true, disableIframePageLoading:true
  }});
  t.after(() => dom.happyDOM.close());
  const { document, Node } = dom;
  document.body.innerHTML = markup;
  const env = { document, Node };
  runInNewContext(renderer, env);
  const find = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const metrics = () => Object.fromEntries(all('.metric').map(m =>
    [m.querySelector('dt').textContent, m.querySelector('dd').textContent]));
  return {find, all, metrics, document, display:env.display};
}

test('the readable comparison agrees with both stored reports before any execution', t => {
  const {find,all,display} = mount(t);
  display();
  assert(find('#stored-receipts').open);
  assert(find('#current-report').hidden);
  const rows = all('#stored-receipts tbody tr');
  assert.equal(all('thead th[scope=col]').length,3);
  for (const [index,name] of ['changed','matched'].entries()) {
    const {workflow,report} = stored(name);
    assert.equal(rows.length,workflow.steps.length);
    let checks = 0, passed = 0;
    for (const [position,step] of workflow.steps.entries()) {
      const result = report.steps.find(item => item.id===step.id);
      const row = rows[position];
      const title = row.querySelector('th[scope=row]').textContent;
      assert(title.startsWith(String(position+1).padStart(2,'0')));
      if (position) assert(title.endsWith(step.description));
      const label = row.querySelectorAll('td')[index].textContent;
      assert.equal(label.toLowerCase(),result?.status ?? 'no result');
      if (step.action==='assert') {
        checks++;
        if (result?.status==='passed') passed++;
      }
    }
    assert.equal(all('tfoot tr:first-child td')[index].textContent,`${passed} of ${checks}`);
    assert.equal(all('tfoot tr:last-child td')[index].textContent,report.verified?'Verified':'Unverified');
  }
});

test('a receipt can pass before a stop and an absent final check', t => {
  const {find,all,display,metrics,document} = mount(t);
  const fixture = stored('changed');
  const original = structuredClone(fixture);
  display(fixture);
  assert(!find('#stored-receipts').open);
  assert.deepEqual(metrics(),{'Steps passed':'3/5','Checks passed':'1/2','Recovered':'0','Total time':'170ms'});
  assert.deepEqual(all('.report-step .result-tag').map(n => n.textContent),
    ['Passed','Passed','Passed','Abstained','No result']);
  assert.equal(find('.report-abstained .report-step-time').textContent,'0ms');
  assert.equal(find('.report-missing .report-step-time').textContent,'—');
  assert.match(find('.report-title').textContent,/before repeating/);
  assert.match(find('.report-title').textContent,/No result was reported for 1 planned step/);
  const links = all('.report-navigation button');
  assert.equal(links.length,3);
  for (const [index,step] of [4,3,5].entries()) {
    links[index].click();
    assert.equal(document.activeElement,all('.report-step-heading')[step-1]);
    assert.equal(document.activeElement.id,links[index].getAttribute('aria-controls'));
    document.activeElement.parentElement.querySelector('button').click();
    assert.equal(document.activeElement.id,'run-report-title');
  }
  find('#stored-receipts').open = true;
  assert.equal(find('.report-missing .result-tag').textContent,'No result');
  assert.deepEqual(fixture,original);
});

test('preserve each stop explanation and condense only duplicated matched notes', t => {
  const {all,display} = mount(t);
  const changed = stored('changed'), matched = stored('matched');
  for (const fixture of [changed, matched]) {
    assert.equal(fixture.report.steps.filter(step => step.message).length, 2);
  }
  const notes = index => [...all('.report-step')[index].querySelectorAll('.report-message')]
    .map(p => p.textContent);
  display(changed);
  assert.deepEqual(notes(1), ['Target evidence after action: changed.',changed.report.steps[1].message]);
  assert.deepEqual(notes(3), [changed.report.steps[3].message]);
  display(matched);
  for (const index of [1,3]) assert.deepEqual(notes(index), ['Target evidence after action: matched.']);
});

test('a new report and a cleared result discard old rows and navigation', t => {
  const {display,find,all,metrics} = mount(t);
  display(stored('changed'));
  display(stored('matched'));
  assert.equal(find('#run-report-title').textContent,'The outcome checks passed.');
  assert.equal(metrics()['Steps passed'],'5/5');
  assert.equal(metrics()['Checks passed'],'2/2');
  assert.equal(all('.report-missing,.report-abstained').length,0);
  assert.equal(all('.report-navigation button').length,1);
  display();
  assert.equal(all('.report-step,.report-navigation').length,0);
  assert(!find('#report-empty').hidden);
  assert(find('#stored-receipts').open);
});

test('a failed run with no recorded steps does not invent a failed step or timing', t => {
  const {display,find,all,metrics} = mount(t);
  const data = stored('changed');
  data.report.status = 'failed';
  data.report.steps = [];
  display(data);
  assert.equal(find('#run-report-title').textContent,'No step results were reported.');
  assert.equal(metrics()['Steps passed'],'0/5');
  assert.equal(all('.report-missing').length,5);
  assert(all('.report-step-time').every(node => node.textContent==='—'));
  assert.equal(all('.report-navigation button').length,1);
  assert.equal(find('.report-navigation button').textContent,'First missing result · 01');
});

test('a completed action without checks remains unverified', t => {
  const {display,find,metrics} = mount(t);
  const data = stored('matched');
  data.workflow.steps.length = data.report.steps.length = 2;
  data.report.verified = false;
  display(data);
  assert.equal(find('#run-report-title').textContent,'Steps passed. Outcome unverified.');
  assert.equal(metrics()['Checks planned'],'None');
  assert.equal(find('.report-navigation'),null);
});

test('a failed check, a recovered row and a gap keep their own meaning', t => {
  const {display,find,all,metrics} = mount(t);
  const data = stored('matched');
  Object.assign(data.report,{status:'failed',verified:false});
  Object.assign(data.report.steps[4],{status:'failed',message:'Expected a Done receipt.'});
  data.report.steps[1].status = 'recovered';
  data.report.steps.splice(2,1);
  display(data);
  assert.equal(metrics()['Steps passed'],'3/5');
  assert.equal(metrics()['Checks passed'],'0/2');
  assert.equal(metrics().Recovered,'1');
  assert.match(find('.report-title').textContent,/includes recovered steps/);
  assert.equal(all('.report-step .result-tag')[2].textContent,'No result');
  assert.equal(find('.report-failed .report-message').textContent,'Expected a Done receipt.');
  assert.equal(find('.report-failed .report-message').childElementCount,0);
  assert.match(find('.report-navigation').textContent,/Review failure · 05/);
});

test('additional reported entries remain visible without inflating the planned count', t => {
  const {display,metrics,all} = mount(t);
  const data = stored('matched');
  data.report.steps.push({id:'extra',action:'assert',status:'passed',durationMs:0});
  display(data);
  assert.equal(metrics()['Steps passed'],'5/5');
  assert.equal(metrics()['Checks passed'],'2/2');
  assert.equal(all('.report-step').length,6);
  assert.match(all('.report-step').at(-1).textContent,/extra/);
});

test('a long result looks up each planned identifier once', t => {
  const {display,all} = mount(t);
  let reads = 0;
  const workflow = {steps:Array.from({length:200}, (_,i) =>
    ({action:'assert',description:'Check '+i,get id(){ reads++; return 'step'+i; }}))};
  const report = {status:'passed',verified:true,durationMs:0,steps:Array.from({length:200}, (_,i) =>
    ({id:'step'+i,action:'assert',durationMs:0,status:'passed'}))};
  display({workflow,report});
  assert.equal(reads,200);
  assert.equal(all('.report-step').length,200);
});
