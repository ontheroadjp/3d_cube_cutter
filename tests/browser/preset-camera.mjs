import assert from 'node:assert/strict';

const PRESET_COUNT = 9;
// Longer than the 650 ms camera reset that runs before the camera turns to the cut face.
const CAMERA_RESET_MS = 800;
const FRAMES_BETWEEN_CHECKS = 10;
const MAX_SETTLE_CHECKS = 60;
// Places samples between the center of the selected points and each of them, inside the cut face.
const SAMPLE_SPREAD = 0.6;
const SAMPLE_SIZE_PX = 9;
// Only the canvas may affect the compared pixels.
const CANVAS_ONLY = 'body > :not(canvas) { opacity: 0 !important; }';

/** Checks that every built-in preset turns the camera to a cut face that nothing hides (#226). */
export async function checkPresetCamera(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const engine = (method, ...args) => page.evaluate(
      ([name, values]) => globalThis.__engine[name](...values), [method, args]);
    const frames = count => page.evaluate(async total => {
      for (let i = 0; i < total; i += 1) await new Promise(resolve => requestAnimationFrame(resolve));
    }, count);
    const project = ids => page.evaluate(
      keys => keys.map(id => globalThis.__engine.projectSnapPointToClient(id)), ids);

    async function settledPoints(ids) {
      await page.waitForTimeout(CAMERA_RESET_MS);
      let previous = '';
      for (let check = 0; check < MAX_SETTLE_CHECKS; check += 1) {
        await frames(FRAMES_BETWEEN_CHECKS);
        const points = await project(ids);
        const current = JSON.stringify(points.map(({ x, y }) => [x.toFixed(1), y.toFixed(1)]));
        if (current === previous) return points;
        previous = current;
      }
      throw new Error('Camera did not settle.');
    }
    async function capture(points, showCutSurface) {
      await engine('setDisplayState', { showCutSurface });
      await frames(2);
      const images = [];
      for (const { x, y } of points) {
        images.push(await page.screenshot({
          style: CANVAS_ONLY,
          clip: {
            x: Math.round(x - SAMPLE_SIZE_PX / 2),
            y: Math.round(y - SAMPLE_SIZE_PX / 2),
            width: SAMPLE_SIZE_PX,
            height: SAMPLE_SIZE_PX
          }
        }));
      }
      return images;
    }

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => globalThis.__engine?.getPresets().length > 0);
    const presets = await engine('getPresets');
    assert.equal(presets.length, PRESET_COUNT);

    await page.getByTitle('Preset', { exact: true }).click();
    const panel = page.locator('.chatgpt-panel');
    // Labels and markers are drawn over the solid, so they would hide what the samples measure.
    await engine('setDisplayState', {
      showVertexLabels: false, showFaceLabels: false, showCutPoints: false, edgeLabelMode: 'hidden'
    });

    const failures = [];
    for (const { name, category } of presets) {
      await panel.locator('select').first().selectOption(category);
      await panel.getByRole('button', { name, exact: true }).click();
      const selected = await engine('getSelectedSnapIds');
      assert.equal(selected.length, 3, `${name} was not applied.`);

      const corners = await settledPoints(selected);
      const display = await engine('getDisplayState');
      assert.equal(display.cubeTransparent, false, 'The solid must be opaque.');
      assert.deepEqual(await engine('getSelectedSnapIds'), selected);

      const center = {
        x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
        y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length
      };
      const samples = [center, ...corners.map(({ x, y }) => ({
        x: center.x + (x - center.x) * SAMPLE_SPREAD,
        y: center.y + (y - center.y) * SAMPLE_SPREAD
      }))];
      // Hiding the cut face changes a pixel only where the face was visible.
      const withoutFace = await capture(samples, false);
      const withFace = await capture(samples, true);
      const hidden = samples.filter((_, i) => withFace[i].equals(withoutFace[i])).length;
      if (hidden > 0) failures.push(`${name}: ${hidden} of ${samples.length} samples hidden`);
    }
    assert.deepEqual(failures, []);

    console.log(`Preset camera check passed (${presets.length} presets).`);
  } finally {
    await context.close();
  }
}
