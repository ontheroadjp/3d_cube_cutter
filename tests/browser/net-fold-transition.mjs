import assert from 'node:assert/strict';

const TRAPEZOID = '台形';
const TRIANGLE = '正三角形 (角切り)';
const SAVED_NAME = 'saved cuboid';
const SAVED_SIZE = { lx: 10, ly: 6, lz: 4 };
const SAVED_LABELS = ['P', 'Q', 'R', 'S', 'T', 'U', 'W', 'X'];
const DEFAULT_SIZE = { lx: 8, ly: 8, lz: 8 };
// Opposite corners of each face: their midpoint is the face center.
const FACE_DIAGONALS = [['V:0', 'V:5'], ['V:1', 'V:6'], ['V:4', 'V:6'], ['V:0', 'V:2'], ['V:0', 'V:7'], ['V:3', 'V:6']];

/** Checks that changes requested while the net moves survive the deferred reset (#228). */
export async function checkNetFoldTransition(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();

    // Runs all calls in one task, so no animation frame can pass between them.
    const engine = (...calls) => page.evaluate(list => {
      const api = globalThis.__engine;
      for (const [name, ...args] of list) api[name](...args);
      return {
        netVisible: api.getNetVisible(),
        playing: api.getNetStepInfo().isPlaying,
        selected: api.getSelectedSnapIds(),
        size: api.getCubeSize(),
        labels: api.getVertexLabelMap()
      };
    }, calls);
    const idle = () => page.waitForFunction(() => !globalThis.__engine.getNetStepInfo().isPlaying);
    const closed = async () => {
      await page.waitForFunction(() => !globalThis.__engine.getNetVisible());
      const atClose = await engine();
      await idle();
      const settled = await engine();
      assert.deepEqual(settled.selected, atClose.selected);
      assert.equal(settled.netVisible, false);
      return settled;
    };
    const load = async () => {
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => globalThis.__engine?.getPresets().length > 0);
      await page.locator('.mode-button').first().waitFor();
    };

    async function openNet() {
      await idle();
      await engine(['setUiMode', 'net'], ['startNetSelection']);
      for (const ids of FACE_DIAGONALS) {
        const [a, b] = await page.evaluate(
          keys => keys.map(id => globalThis.__engine.projectSnapPointToClient(id)), ids);
        await page.mouse.click((a.x + b.x) / 2, (a.y + b.y) / 2);
        if ((await engine()).netVisible) {
          await idle();
          return;
        }
      }
      throw new Error('No base face could be selected.');
    }
    async function unfold() {
      const started = await engine(['startNetUnfold']);
      assert.equal(started.playing, true);
    }
    async function startFold() {
      const started = await engine(['startNetFold']);
      assert.equal(started.playing, true);
      // Let the camera move finish, so that the faces themselves are folding.
      await page.waitForTimeout(1000);
      const folding = await engine();
      assert.ok(folding.netVisible && folding.playing, 'The net is not folding.');
    }
    async function foldFreshNet() {
      await load();
      await openNet();
      await startFold();
    }
    async function whileFolding(...calls) {
      const state = await engine(...calls);
      assert.equal(state.netVisible, true, 'The change was not requested during the fold.');
    }

    // With the net closed, presets apply at once. These selections are the expected results below.
    await load();
    const trapezoid = (await engine(['applyPreset', TRAPEZOID])).selected;
    const triangle = (await engine(['applyPreset', TRIANGLE])).selected;
    assert.equal(trapezoid.length, 3);
    assert.equal(triangle.length, 3);
    assert.notDeepEqual(trapezoid, triangle);
    const saved = await engine(
      ['configureCube', SAVED_SIZE.lx, SAVED_SIZE.ly, SAVED_SIZE.lz],
      ['configureVertexLabels', SAVED_LABELS],
      ['applyPreset', TRAPEZOID]);
    assert.deepEqual(saved.size, SAVED_SIZE);
    await engine(['saveUserPreset', { name: SAVED_NAME, category: '', description: '' }]);
    await page.waitForFunction(() => globalThis.__engine.listUserPresets().length === 1);
    const savedId = await page.evaluate(() => globalThis.__engine.listUserPresets()[0].id);
    const assertSaved = state => {
      assert.deepEqual(state.size, saved.size);
      assert.deepEqual(state.labels, saved.labels);
      assert.deepEqual(state.selected, saved.selected);
    };

    // The reported steps: unfold, then use the preset panel. Opening the panel starts the fold.
    await load();
    await openNet();
    await unfold();
    await idle();
    await page.getByTitle('Preset', { exact: true }).click();
    const panel = page.locator('.chatgpt-panel');
    const category = panel.locator('select').first();
    await category.selectOption('quad');
    await panel.getByRole('button', { name: TRAPEZOID, exact: true }).click();
    await whileFolding();
    await category.selectOption('saved');
    await panel.getByRole('button', { name: '適用', exact: true }).click();
    await whileFolding();
    assertSaved(await closed());
    await page.getByText('頂点 Q を通る切断面です。').waitFor();

    // The latest of several selections wins, also when a saved preset is replaced.
    await foldFreshNet();
    await whileFolding(['applyPreset', TRIANGLE], ['applyUserPreset', savedId], ['applyPreset', TRAPEZOID]);
    let state = await closed();
    assert.deepEqual(state.selected, trapezoid);
    assert.deepEqual(state.size, DEFAULT_SIZE);
    await page.getByText('頂点 B を通る切断面です。').waitFor();

    // An invalid size is rejected without dropping the waiting preset.
    await foldFreshNet();
    await whileFolding(['applyPreset', TRAPEZOID], ['configureCube', 0, 6, 4]);
    state = await closed();
    assert.deepEqual(state.selected, trapezoid);
    assert.deepEqual(state.size, DEFAULT_SIZE);

    // A new size keeps vertex names that change while it waits.
    await foldFreshNet();
    await whileFolding(
      ['configureCube', SAVED_SIZE.lx, SAVED_SIZE.ly, SAVED_SIZE.lz],
      ['configureVertexLabels', SAVED_LABELS]);
    state = await closed();
    assert.deepEqual(state.size, SAVED_SIZE);
    assert.deepEqual(state.labels, saved.labels);

    // A reset requested last cancels the waiting preset.
    await foldFreshNet();
    await whileFolding(['applyPreset', TRAPEZOID], ['resetScene']);
    assert.deepEqual((await closed()).selected, []);

    // Turning the animation off stops the fold, which must not strand the waiting preset.
    await foldFreshNet();
    await whileFolding(['applyPreset', TRAPEZOID]);
    await engine(['setAnimationSpecEnabled', false]);
    assert.deepEqual((await closed()).selected, trapezoid);

    // Unfolding never completes a fold, so the preset closes the net at once.
    await load();
    await openNet();
    await unfold();
    await page.waitForTimeout(500);
    state = await engine(['applyPreset', TRAPEZOID]);
    assert.equal(state.netVisible, false);
    assert.deepEqual((await closed()).selected, trapezoid);

    // An ordinary fold closes the net and keeps the cut that was unfolded.
    await load();
    await engine(['applyPreset', TRIANGLE]);
    await openNet();
    await unfold();
    await idle();
    await startFold();
    assert.deepEqual((await closed()).selected, triangle);

    console.log('Net fold transition check passed.');
  } finally {
    await context.close();
  }
}
