import assert from 'node:assert/strict';

const PROBLEM = '3頂点切断の基本';
const TOTAL_STEPS = 8;
// Longer than the 5 s that one section line takes to draw.
const STEP_TIMEOUT_MS = 15_000;
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const PRESET_SHAPES = {
  '正三角形 (角切り)': '正三角形',
  '台形': '台形',
  '長方形（垂直）': '正方形（長方形の特別な形）',
  '長方形': '長方形',
  '正方形': '正方形（長方形の特別な形）',
  '五角形': '五角形',
  'ひし形': 'ひし形',
  '正三角形': '正三角形',
  '正六角形': '正六角形',
};

/** Checks learning mode, the measurement card and the shape names on the real page (#217). */
export async function checkLearningMode(browser, baseUrl) {
  const context = await browser.newContext({ viewport: DESKTOP });
  try {
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => globalThis.__engine?.getPresets().length > 0);

    const panel = page.locator('.chatgpt-panel');
    const cards = page.locator('#react-root .card');
    const measurement = cards.filter({ hasText: '体積と面積' });
    const press = name => panel.getByRole('button', { name, exact: true }).click();
    const inside = (box, area) =>
      box.x >= area.x - 1 && box.x + box.width <= area.x + area.width + 1 &&
      box.y >= area.y - 1 && box.y + box.height <= area.y + area.height + 1;

    // Every step, up to the cut.
    await page.getByTitle('Learning', { exact: true }).click();
    await panel.getByRole('button', { name: PROBLEM }).click();
    for (let step = 1; step <= TOTAL_STEPS; step += 1) {
      await press('次へ');
      await panel.getByText(`手順 ${step} / ${TOTAL_STEPS}`).waitFor({ timeout: STEP_TIMEOUT_MS });
    }
    await panel.getByText('完成！').waitFor();
    await page.getByText('切断面の形は 正三角形 です。').waitFor();
    const text = await measurement.innerText();
    ['全体の 5/6', '全体の 1/6', '5 : 1', '約55.43cm²'].forEach(value => assert.ok(text.includes(value), text));

    // Both cards fit on the board side by side.
    const [board, first, second] = await Promise.all([
      page.locator('#message-area').boundingBox(), cards.nth(0).boundingBox(), cards.nth(1).boundingBox()
    ]);
    assert.ok(inside(first, board), 'The explanation is cut off.');
    assert.ok(inside(second, board), 'The measurement is cut off.');
    assert.ok(first.x + first.width <= second.x, 'The cards overlap.');

    // On a phone the finished cut stays after the panel closes, and the board scrolls to the values.
    await page.setViewportSize(PHONE);
    await panel.getByTitle('閉じる').click();
    await page.waitForFunction(() =>
      document.documentElement.style.getPropertyValue('--panel-offset') === '0px');
    const lastValue = measurement.locator('dd').last();
    await lastValue.scrollIntoViewIfNeeded();
    const [phoneBoard, value] = await Promise.all([
      page.locator('#message-area').boundingBox(), lastValue.boundingBox()
    ]);
    assert.ok(inside(value, phoneBoard), 'The section area cannot be reached on a phone.');

    // Every built-in preset is explained with its own shape name.
    await page.setViewportSize(DESKTOP);
    await page.getByTitle('Preset', { exact: true }).click();
    const presets = await page.evaluate(() => globalThis.__engine.getPresets());
    assert.deepEqual(presets.map(({ name }) => name).sort(), Object.keys(PRESET_SHAPES).sort());
    for (const { name, category } of presets) {
      await panel.locator('select').first().selectOption(category);
      await press(name);
      await page.getByText(`切断面の形は ${PRESET_SHAPES[name]} です。`).waitFor();
      await measurement.waitFor();
    }

    assert.deepEqual(pageErrors, []);
    console.log(`Learning mode check passed (${TOTAL_STEPS} steps, ${presets.length} preset shapes).`);
  } finally {
    await context.close();
  }
}
