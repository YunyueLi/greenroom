import assert from 'node:assert/strict';

/** Real date controls: relevant initial year, bounded future choices, and lossless legacy dates. */
export async function checkResumeDates(page) {
  await page.evaluate(async () => {
    const { React, createRoot } = await import('/@id/__x00__virtual:resume-date-runtime');
    const { ResumeDateField } = await import('/src/components/ResumeDateField.tsx');
    const { LanguageScope } = await import('/src/i18n.tsx');
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    document.body.style.cssText = 'margin:0;padding:24px;background:white';
    const root = createRoot(host);
    let sequence = 0;
    function Sample({ initial, futureYears, mode, caseKey }) {
      const [value, setValue] = React.useState(initial);
      return React.createElement(LanguageScope, { lang: 'zh', onChange: () => {} },
        React.createElement(ResumeDateField, {
          value, onChange: setValue, futureYears, mode, family: '2023.04',
          resumeLang: 'zh', label: '日期回归', dataCell: `regression-${caseKey}`,
        }), React.createElement('output', { id: 'date-saved-value' }, value));
    }
    window.renderDateRegression = props => {
      const caseKey = ++sequence;
      root.render(React.createElement(Sample, { ...props, key: caseKey, caseKey }));
      return caseKey;
    };
    window.unmountDateRegression = () => root.unmount();
  });
  const currentYear = await page.evaluate(() => new Date().getFullYear());
  const cases = [
    { initial: '', futureYears: 1, mode: 'range', part: 'start', max: currentYear + 1, focus: currentYear },
    { initial: '', futureYears: 8, mode: 'range', part: 'end', max: currentYear + 8, focus: currentYear },
    { initial: '', futureYears: 0, mode: 'single', part: 'start', max: currentYear, focus: currentYear },
    { initial: `${currentYear + 20}.04 – 至今`, futureYears: 1, mode: 'range', part: 'start', max: currentYear + 20, focus: currentYear + 20 },
  ];
  try {
    for (const width of [1280, 390, 320]) {
      await page.setViewport({ width, height: 900 });
      for (const sample of cases) {
        const caseKey = await page.evaluate(props => window.renderDateRegression(props), sample);
        const trigger = `.red-date-trigger[data-cell="regression-${caseKey}"]`;
        await page.waitForSelector(trigger, { visible: true });
        await page.click(trigger);
        const selector = `.red-date-pop [data-date-part="${sample.part}"] .sel`;
        await page.waitForSelector(selector);
        await page.click(selector);
        await page.waitForFunction(year => document.activeElement?.textContent?.trim() === `${year} 年`, {}, sample.focus);
        const state = await page.evaluate(() => {
          const menu = document.querySelector('.red-date-select-menu');
          const selected = document.activeElement.getBoundingClientRect();
          const bounds = menu.getBoundingClientRect();
          return {
            years: [...menu.querySelectorAll('[role="menuitemradio"]')].map(n => Number(n.textContent.replace('年', '').trim())).filter(Boolean),
            visible: selected.top >= bounds.top - 1 && selected.bottom <= bounds.bottom + 1,
            inside: bounds.left >= -1 && bounds.right <= innerWidth + 1,
            saved: document.querySelector('#date-saved-value').textContent,
          };
        });
        assert.equal(Math.max(...state.years), sample.max, 'Future choices match the date context; stored exceptions are retained');
        assert.ok(state.visible && state.inside, `Focused year must be visible at ${width}px: ${JSON.stringify(state)}`);
        assert.equal(state.saved, sample.initial, 'Opening and focusing the menu must not change the saved date');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => !document.querySelector('.red-date-select-menu'));
        assert.ok(await page.$eval(`.red-date-pop [data-date-part="${sample.part}"]`, (node, year) => node.dataset.dateValue.startsWith(`${year}-`), sample.focus));
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('.red-date-pop'));
        assert.equal(await page.$eval('#date-saved-value', n => n.textContent), sample.initial, 'Cancelling does not save a focused or partially selected date');
      }
    }
  } finally {
    await page.evaluate(() => window.unmountDateRegression());
  }
}
