import assert from 'node:assert/strict';

async function exercise(browser, baseUrl, touch) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 664 }, hasTouch: touch
  });
  try {
    const page = await context.newPage();
    const project = id => page.evaluate(key => globalThis.__engine.projectSnapPointToClient(key), id);
    const selected = async (...ids) => assert.deepEqual(
      await page.evaluate(() => globalThis.__engine.getSelectedSnapIds()), ids);
    const press = locator => touch ? locator.tap() : locator.click();
    const button = name => page.locator('.mode-button').filter({ hasText: name });
    async function reset() {
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await button('切断').waitFor();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      return project('V:0');
    }

    const v = await reset();
    if (!touch) {
      await page.mouse.move(v.x, v.y);
      assert.equal(await page.evaluate(() => document.body.style.cursor), 'pointer');
      await page.mouse.click(v.x, v.y);
      await selected();
      await press(button('切断'));
      await page.mouse.click(v.x - 15, v.y);
      await selected();
      await page.mouse.click(v.x, v.y);
      await selected('V:0');
      return;
    }

    const session = await context.newCDPSession(page);
    const dispatch = (type, ...offsets) => session.send('Input.dispatchTouchEvent', {
      type, touchPoints: offsets.map((dx, id) => ({ x: v.x + dx, y: v.y, id }))
    });
    const drag = async () => {
      await dispatch('touchStart', 0);
      await dispatch('touchMove', 35);
      await dispatch('touchMove', 0);
      await dispatch('touchEnd');
    };
    const tap = ({ x, y }, dx = 0, dy = 0) => page.touchscreen.tap(x + dx, y + dy);
    await tap(v);
    await drag();
    await selected();
    await reset();
    await press(button('切断'));
    await drag();
    await dispatch('touchStart', 0);
    await dispatch('touchStart', 0, 40);
    await dispatch('touchMove', 0, 65);
    await dispatch('touchEnd');
    await selected();

    await reset();
    await press(button('切断'));
    await tap(await project('E:0-1@1/2'), 0, 8);
    await selected('E:0-1@1/2');
    await reset();
    await press(button('切断'));
    await tap(v, -8);
    await selected('V:0');
    await tap(v, 12);
    await selected('V:0');
    await reset();
    await press(button('切断'));
    await tap(v, 12);
    await selected('V:0');
    await tap(await project('V:2'));
    await selected('V:0', 'V:2');
    await tap(await project('V:5'));
    await selected('V:0', 'V:2', 'V:5');
    await page.locator('.mode-button.is-active').filter({ hasText: '回転' }).waitFor();
    await page.getByText('解説', { exact: true }).first().waitFor();

    await reset();
    await press(button('展開'));
    await press(page.getByTitle('基準面を選ぶ'));
    const opposite = await project('V:5');
    await tap({ x: (v.x + opposite.x) / 2, y: (v.y + opposite.y) / 2 });
    await page.waitForFunction(() => globalThis.__engine.getNetVisible());
  } finally {
    await context.close();
  }
}

export async function checkSelection(browser, baseUrl) {
  await exercise(browser, baseUrl, true);
  await exercise(browser, baseUrl, false);
}
