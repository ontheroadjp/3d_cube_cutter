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
      for (const id of ['E:0-1@1/3', 'E:0-1@2/3']) {
        await reset();
        await press(button('切断'));
        const point = await project(id);
        await page.mouse.click(point.x, point.y);
        await selected(id);
      }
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
    for (const id of ['E:0-1@1/3', 'E:0-1@2/3']) {
      await reset();
      await press(button('切断'));
      await tap(await project(id));
      await selected(id);
    }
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

// Checks resizing, vertex names and user presets through the real engine and IndexedDB (#216).
async function exerciseConfiguration(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.locator('.mode-button').first().waitFor();
    const engine = (method, ...args) => page.evaluate(
      ([name, values]) => globalThis.__engine[name](...values), [method, args]);
    const explanation = () => page.locator('#react-root').innerText();
    // Resetting the scene animates the camera, so wait until the projection stops moving.
    const settledPoints = async () => {
      let previous = '';
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const points = await page.evaluate(() => ['V:0', 'V:1', 'V:4']
          .map(id => globalThis.__engine.projectSnapPointToClient(id)));
        const current = JSON.stringify(points.map(({ x, y }) => [x.toFixed(1), y.toFixed(1)]));
        if (current === previous) return points;
        previous = current;
        await page.waitForTimeout(200);
      }
      throw new Error('Camera did not settle.');
    };
    const widthToHeight = async () => {
      const [a, b, e] = await settledPoints();
      return Math.hypot(b.x - a.x, b.y - a.y) / Math.hypot(e.x - a.x, e.y - a.y);
    };
    const state = async () => ({
      size: await engine('getCubeSize'),
      labels: await engine('getVertexLabelMap'),
      selected: await engine('getSelectedSnapIds'),
      explanation: await explanation()
    });

    const cubeRatio = await widthToHeight();
    await engine('configureCube', 10, 6, 4);
    assert.deepEqual(await engine('getCubeSize'), { lx: 10, ly: 6, lz: 4 });
    const cuboidRatio = await widthToHeight();
    assert.ok(Math.abs(cuboidRatio / cubeRatio - 10 / 6) < 0.03,
      `Solid was not redrawn as 10x6x4: ${cubeRatio} -> ${cuboidRatio}`);

    await engine('applyPreset', '台形');
    await page.getByText('頂点 B を通る切断面です。').waitFor();
    await engine('configureVertexLabels', ['P', 'Q', 'R', 'S', 'T', 'U', 'W', 'X']);
    await page.getByText('頂点 Q を通る切断面です。').waitFor();
    const saved = await state();
    assert.equal(saved.selected.length, 3);
    assert.doesNotMatch(saved.explanation, /[VEF]:\d/);

    for (const size of [[0, 6, 4], [10, -1, 4], [10, 6, NaN]]) {
      await engine('configureCube', ...size);
      assert.deepEqual(await state(), saved);
    }

    await engine('saveUserPreset', { name: 'cuboid', category: '', description: '' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => globalThis.__engine?.listUserPresets().length === 1);
    assert.deepEqual(await engine('getCubeSize'), { lx: 8, ly: 8, lz: 8 });
    const [{ id }] = await engine('listUserPresets');
    await engine('applyUserPreset', id);
    await page.getByText('頂点 Q を通る切断面です。').waitFor();
    assert.deepEqual(await state(), saved);

    await page.evaluate(() => {
      globalThis.__engine.listUserPresets()[0].cube.size.lx = 0;
    });
    await engine('applyUserPreset', id);
    assert.deepEqual(await state(), saved);
  } finally {
    await context.close();
  }
}

export async function checkSelection(browser, baseUrl) {
  await exerciseConfiguration(browser, baseUrl);
  await exercise(browser, baseUrl, true);
  await exercise(browser, baseUrl, false);
}
