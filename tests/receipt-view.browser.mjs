// One in-memory report panel, two stored examples. No app or server startup.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { markup, renderer, stored, styles } from './receipt-fixture.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const browser = await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/google-chrome'});
const issues = [];

try {
  const page = await browser.newPage({offline:true, reducedMotion:'reduce', serviceWorkers:'block'});
  page.on('pageerror', error => issues.push(error.message));
  page.on('request', request => issues.push(request.url()));
  page.setDefaultTimeout(8000);
  await page.setContent(`<!doctype html><html lang="en"><head><title>Stored receipt display</title>
    <meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
    <main class="workspace"><h1>Stored example</h1><div class="project">
    <div role="tablist" class="project-tabs"><button id="tab-report" role="tab" class="view-tab active"
      aria-selected="true" aria-controls="view-report">Run report</button></div>
    ${markup}</div></main></body></html>`);
  await page.addStyleTag({content:styles});
  await page.addScriptTag({content:renderer});
  await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});

  async function inspect(width, view) {
    const result = await page.evaluate(async () => {
      const {violations} = await axe.run(document, {runOnly:{
        type:'tag', values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']
      }});
      const panel = document.querySelector('#report-content');
      return {
        overflow: Math.max(document.documentElement.scrollWidth-innerWidth, panel.scrollWidth-panel.clientWidth),
        violations:violations.map(rule => [rule.id,rule.nodes.map(n => [n.target,n.failureSummary])])
      };
    });
    assert.deepEqual(result,{overflow:0,violations:[]},JSON.stringify({width,view,result},null,2));
    await page.screenshot({path:`artifacts/receipt-${width}-${view}.png`,fullPage:true});
  }

  for (const width of [320,390,768,1440]) {
    await page.setViewportSize({width,height:800});
    await page.evaluate(() => display());
    await inspect(width,'stored');
    await page.locator('#stored-receipts summary').press('Enter');
    assert(await page.locator('#stored-receipts table').isHidden());
    const changed = stored('changed');
    await page.evaluate(data => {
      display(data);
      // The report view focuses its heading when a result arrives.
      document.getElementById('run-report-title').focus();
    }, changed);
    await inspect(width,'stopped');
    const messages = page.locator('.report-step .report-message');
    assert.deepEqual(await messages.allTextContents(), [
      'Target evidence after action: changed.', changed.report.steps[1].message, changed.report.steps[3].message
    ]);
    assert.ok(await messages.evaluateAll(nodes => nodes.every(el =>
      el.clientWidth > 0 && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)));
    const links = page.locator('.report-navigation button');
    for (const [index, step] of [4,3,5].entries()) {
      for (let i=0; i<=index; i++) {
        await page.keyboard.press('Tab');
        assert(await links.nth(i).evaluate(el => {
          const bounds = el.getBoundingClientRect();
          return el === document.activeElement && getComputedStyle(el).outlineStyle !== 'none'
            && bounds.top >= 0 && bounds.bottom <= innerHeight;
        }), 'Tab order and focus at control ' + (i+1) + ' on ' + width);
      }
      await page.keyboard.press('Enter');
      const row = page.locator('.report-step-heading').nth(step-1);
      assert(await row.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return element===document.activeElement && getComputedStyle(element).outlineStyle!=='none'
          && bounds.top>=0 && bounds.bottom<=innerHeight && bounds.left>=0 && bounds.right<=innerWidth;
      }), `Visible focus on step ${step} at ${width}px`);
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(':focus').textContent(),'Back to summary');
      await page.keyboard.press('Enter');
      assert(await page.locator('#run-report-title:focus').count());
    }
    const matched = stored('matched');
    await page.evaluate(data => display(data), matched);
    await inspect(width,'matched');
    assert.deepEqual(await messages.allTextContents(), Array(2).fill('Target evidence after action: matched.'));
    matched.workflow.steps[1].description = 'A long display label ' + 'T'.repeat(180);
    await page.evaluate(data => display(data), matched);
    assert.equal(await page.locator('.report-missing').count(),0);
    assert(await page.locator('#report-content').evaluate(el => el.scrollWidth<=el.clientWidth));
    console.log(width,'stored explanations, tab order, three focus returns, long label and axe passed');
  }
  assert.deepEqual(issues,[]);
} finally {
  await browser.close();
}
