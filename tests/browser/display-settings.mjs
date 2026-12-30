import assert from 'node:assert/strict';

const TRAPEZOID = '台形';
const TRIANGLE = '正三角形 (角切り)';
const TRAPEZOID_COMPUTED_POINT = 'E:4-5@3/10';
const FACE_DIAGONALS = [['V:0', 'V:5'], ['V:1', 'V:6'], ['V:4', 'V:6'], ['V:0', 'V:2'], ['V:0', 'V:7'], ['V:3', 'V:6']];
// Four non-coplanar corners: any camera move, rotation or zoom changes at least one projection.
const CAMERA_PROBE_VERTICES = ['V:0', 'V:1', 'V:4', 'V:6'];
const MARKER_CLIP_PX = 17;
const STABLE_FRAMES = 4;
const MAX_STABLE_WAIT_FRAMES = 600;
const CANVAS_ONLY = 'body > :not(canvas) { opacity: 0 !important; }';

/** Checks display settings across the net view, cuts, learning mode and hover popups (#235). */
export async function checkDisplaySettings(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err instanceof Error ? err.message : String(err)));

    const engine = (method, ...args) => page.evaluate(
      ([name, values]) => globalThis.__engine[name](...values), [method, args]);
    const frames = (count) => page.evaluate(async (total) => {
      for (let i = 0; i < total; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    }, count);
    const idle = () => page.waitForFunction(() => !globalThis.__engine.getNetStepInfo().isPlaying);
    const canvasShot = () => page.screenshot({ style: CANVAS_ONLY });
    const settledCanvas = async () => {
      // Wait for timed camera moves (such as moveHome inside applyPreset) to finish first;
      // while the camera is already home, screenshots would match during that pause before focusOnFace starts.
      await idle();
      await page.evaluate(async ({ vertices, stableFrames, maxFrames }) => {
        let previous = '';
        let stable = 0;
        for (let frame = 0; frame < maxFrames; frame += 1) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          if (globalThis.__engine.getNetStepInfo().isPlaying) {
            previous = '';
            stable = 0;
            continue;
          }
          // Compare unrounded projected coordinates so exponential lerp (focusOnFace) cannot stop early near its target.
          const current = JSON.stringify(
            vertices.map((id) => {
              const pt = globalThis.__engine.projectSnapPointToClient(id);
              return pt ? [pt.x, pt.y, pt.z] : null;
            })
          );
          if (current === previous) {
            stable += 1;
            if (stable >= stableFrames) return;
          } else {
            previous = current;
            stable = 0;
          }
        }
        throw new Error('Camera did not settle.');
      }, { vertices: CAMERA_PROBE_VERTICES, stableFrames: STABLE_FRAMES, maxFrames: MAX_STABLE_WAIT_FRAMES });
      return canvasShot();
    };
    const clipAround = async (points) => {
      const clips = [];
      for (const { x, y } of points) {
        clips.push(await page.screenshot({
          style: CANVAS_ONLY,
          clip: {
            x: Math.round(x - MARKER_CLIP_PX / 2),
            y: Math.round(y - MARKER_CLIP_PX / 2),
            width: MARKER_CLIP_PX,
            height: MARKER_CLIP_PX
          }
        }));
      }
      return clips;
    };
    const openNet = async () => {
      await idle();
      await engine('setUiMode', 'net');
      await engine('startNetSelection');
      for (const ids of FACE_DIAGONALS) {
        const [a, b] = await page.evaluate(
          (keys) => keys.map((id) => globalThis.__engine.projectSnapPointToClient(id)), ids);
        await page.mouse.click((a.x + b.x) / 2, (a.y + b.y) / 2);
        if (await engine('getNetVisible')) {
          await idle();
          await page.waitForTimeout(1600);
          return;
        }
      }
      throw new Error('No base face could be selected.');
    };

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => globalThis.__engine?.getPresets().length > 0);
    await page.locator('.mode-button').first().waitFor();

    // 1. Settings panel label clicks toggle switches and select radio options.
    await page.getByTitle('Settings', { exact: true }).click();
    const panel = page.locator('.chatgpt-panel');
    await panel.getByText('頂点ラベルを表示', { exact: true }).click();
    await panel.getByText('面ラベルを表示', { exact: true }).click();
    await panel.getByLabel('辺の長さ').selectOption('hidden');
    await panel.getByText('赤（ピンク）系', { exact: true }).click();
    let display = await engine('getDisplayState');
    assert.equal(display.showVertexLabels, false);
    assert.equal(display.showFaceLabels, false);
    assert.equal(display.edgeLabelMode, 'hidden');
    assert.equal(display.faceColorTheme, 'red');
    await panel.getByText('青系', { exact: true }).click();
    await panel.getByTitle('閉じる').click();
    await page.waitForFunction(() =>
      document.documentElement.style.getPropertyValue('--panel-offset') === '0px');

    // 2. Disabled labels stay hidden through auto net unfold/fold, and setting changes keep the net pose.
    await openNet();
    await engine('startNetUnfold');
    await idle();
    const unfoldedOff = await settledCanvas();

    await engine('setDisplayState', { showVertexLabels: true, showFaceLabels: true, edgeLabelMode: 'visible' });
    await frames(2);
    const unfoldedOn = await canvasShot();
    assert.ok(!unfoldedOn.equals(unfoldedOff), 'Labels did not appear when enabled on the unfolded net.');

    await engine('setDisplayState', { showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'hidden' });
    await frames(2);
    const unfoldedOffAgain = await canvasShot();
    assert.ok(unfoldedOffAgain.equals(unfoldedOff),
      'Unfolded net either showed disabled labels initially or lost its unfolded pose on toggle.');

    await engine('setDisplayState', { cubeTransparent: true });
    await frames(2);
    const unfoldedTransparent = await canvasShot();
    assert.ok(!unfoldedTransparent.equals(unfoldedOff), 'Transparency change did not apply on unfolded net.');
    await engine('setDisplayState', { cubeTransparent: false });
    await frames(2);
    assert.ok((await canvasShot()).equals(unfoldedOff), 'Transparency toggle altered the unfolded net pose.');

    await engine('startNetFold');
    await page.waitForFunction(() => !globalThis.__engine.getNetVisible());
    const afterFoldOff = await settledCanvas();
    await engine('setDisplayState', { showVertexLabels: true, showFaceLabels: true, edgeLabelMode: 'visible' });
    await frames(2);
    const afterFoldOn = await canvasShot();
    assert.ok(!afterFoldOn.equals(afterFoldOff), 'Labels did not toggle after net closed.');
    await engine('setDisplayState', { showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'hidden' });
    await frames(2);
    assert.ok((await canvasShot()).equals(afterFoldOff), 'Disabled labels reappeared after the net closed.');

    // 3. Step playback keeps the figure visible and preserves the face pose on setting changes.
    await openNet();
    await engine('setNetPlaybackMode', 'step');
    const stepClosed = await settledCanvas();
    await engine('stepNetForward');
    await idle();
    const stepOpen = await settledCanvas();
    assert.ok(!stepOpen.equals(stepClosed), 'Step playback did not open a face.');

    await engine('setDisplayState', { cubeTransparent: true });
    await frames(2);
    const stepTransparentBlue = await canvasShot();
    assert.ok(!stepTransparentBlue.equals(stepOpen), 'Transparency did not apply in step playback.');
    await engine('setDisplayState', { faceColorTheme: 'red' });
    await frames(2);
    const stepTransparentRed = await canvasShot();
    assert.ok(!stepTransparentRed.equals(stepTransparentBlue),
      'Figure was hidden in step playback when display settings changed.');
    await engine('setDisplayState', { cubeTransparent: false, faceColorTheme: 'blue' });
    await frames(2);
    assert.ok((await canvasShot()).equals(stepOpen), 'Step playback pose changed after display toggles.');

    await engine('stepNetBackward');
    await idle();
    await engine('startNetFold');
    await page.waitForFunction(() => !globalThis.__engine.getNetVisible());

    // 4. "切断点を表示" hides and restores all three selected point markers on a triangle preset.
    await engine('setDisplayState', {
      showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'hidden', showCutPoints: true
    });
    await engine('applyPreset', TRIANGLE);
    await settledCanvas();
    const selected = await engine('getSelectedSnapIds');
    assert.equal(selected.length, 3);
    const markerPoints = await page.evaluate(
      (ids) => ids.map((id) => globalThis.__engine.projectSnapPointToClient(id)), selected);
    const withMarkers = await clipAround(markerPoints);
    await engine('setDisplayState', { showCutPoints: false });
    await frames(2);
    const withoutMarkers = await clipAround(markerPoints);
    for (let i = 0; i < selected.length; i += 1) {
      assert.ok(!withoutMarkers[i].equals(withMarkers[i]), `Selected marker ${selected[i]} stayed visible.`);
    }
    await engine('setDisplayState', { showCutPoints: true });
    await frames(2);
    const restoredMarkers = await clipAround(markerPoints);
    for (let i = 0; i < selected.length; i += 1) {
      assert.ok(restoredMarkers[i].equals(withMarkers[i]), `Selected marker ${selected[i]} was not restored.`);
    }

    // 5. Marked points in learning mode follow showVertexLabels.
    await engine('setDisplayState', { showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'hidden' });
    const problems = await engine('getLearningProblems');
    await engine('startLearningSolution', problems[0]);
    await page.waitForFunction(() => globalThis.__engine.getLearningState().status === 'active');
    await engine('advanceLearningStep');
    await engine('advanceLearningStep');
    await page.waitForFunction(() => globalThis.__engine.getSelectedSnapIds().length === 1);
    const learningOff = await settledCanvas();
    await engine('setDisplayState', { showVertexLabels: true });
    await frames(2);
    assert.ok(!(await canvasShot()).equals(learningOff), 'Vertex labels did not appear in learning mode.');
    await engine('setDisplayState', { showVertexLabels: false });
    await frames(2);
    assert.ok((await canvasShot()).equals(learningOff),
      'Marked point label appeared in learning mode while vertex labels were off.');
    await engine('stopLearning');

    // 6. Popup edge-length mode shows split lengths when hovering a computed cut point after a cut.
    await engine('setDisplayState', {
      showVertexLabels: false, showFaceLabels: false, edgeLabelMode: 'popup', showCutPoints: true
    });
    await engine('applyPreset', TRAPEZOID);
    await page.mouse.move(100, 10);
    const beforeHover = await settledCanvas();
    const computed = await engine('projectSnapPointToClient', TRAPEZOID_COMPUTED_POINT);
    await page.mouse.move(computed.x, computed.y);
    await frames(2);
    const duringHover = await canvasShot();
    assert.equal(await page.evaluate(() => document.body.style.cursor), 'pointer');
    assert.ok(!duringHover.equals(beforeHover), 'Hovering the computed cut point did not show split lengths.');
    await page.mouse.move(100, 10);
    await frames(2);
    assert.ok((await canvasShot()).equals(beforeHover), 'Split lengths did not clear after moving off the cut point.');

    assert.deepEqual(pageErrors, []);
    console.log('Display settings check passed.');
  } finally {
    await context.close();
  }
}
