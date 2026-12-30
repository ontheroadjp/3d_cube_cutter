import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLabel } from '../../js/utils.js';

describe('createLabel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // jsdom has no canvas backend, so provide the browser's text metrics.
  const createLabelWithTextWidth = (width) => {
    const fillText = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width }),
      fillText,
    });
    const sprite = createLabel('8.94cm', 2);
    return { sprite, canvas: sprite.material.map.image, fillText };
  };

  it('fits long text in the canvas without distorting it', () => {
    const { sprite, canvas, fillText } = createLabelWithTextWidth(210);

    expect(canvas.width).toBeGreaterThanOrEqual(210);
    expect(fillText).toHaveBeenCalledWith('8.94cm', canvas.width / 2, canvas.height / 2);
    expect(sprite.scale.y).toBe(2);
    expect(sprite.scale.x / sprite.scale.y).toBeCloseTo(canvas.width / canvas.height);
  });

  it('keeps short labels square', () => {
    const { sprite, canvas } = createLabelWithTextWidth(40);

    expect(canvas.width).toBe(canvas.height);
    expect(sprite.scale.x).toBe(2);
  });
});
