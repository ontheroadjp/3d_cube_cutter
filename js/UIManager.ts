import type {} from './engineApi.js'; // Declares the callbacks that React registers on globalThis.
import type { CutMeasurement } from './geometry/cutMeasurement.js';
import type { DisplayState } from './types.js';

/** Holds the display state and updates the page parts that React does not own. */
export class UIManager {
  countSpan: HTMLElement | null;
  alertContainer: HTMLElement | null;
  displayState: DisplayState;

  constructor() {
    this.countSpan = document.getElementById('count');
    this.alertContainer = document.getElementById('alert-container');
    this.displayState = {
      showVertexLabels: true,
      showFaceLabels: true,
      edgeLabelMode: 'visible',
      showCutSurface: true,
      showPyramid: false,
      cubeTransparent: false,
      showCutPoints: true,
      colorizeCutLines: false,
      showNormalHelper: false,
      faceColorTheme: 'blue'
    };
  }

  getDisplayState(): DisplayState {
    return { ...this.displayState, faceColorTheme: this.displayState.faceColorTheme || 'blue' };
  }

  applyDisplayState(display: Partial<DisplayState> = {}) {
    this.displayState = { ...this.displayState, ...display };
  }

  updateSelectionCount(count: number) {
      if (!this.countSpan) return;
      this.countSpan.textContent = String(count);
  }

  showMessage(message: string, type = 'warning', duration = 5000) {
      if (!this.alertContainer) return;
      const alertEl = document.createElement('div');
      alertEl.className = `alert alert-${type} alert-dismissible fade show m-0`;
      alertEl.role = 'alert';
      alertEl.innerHTML = `${message}<button type="button" class="btn-close" aria-label="Close"></button>`;
      const closeBtn = alertEl.querySelector('.btn-close');
      let timerId: ReturnType<typeof setTimeout> | null = null;
      const dismiss = () => {
          if (timerId !== null) {
              clearTimeout(timerId);
              timerId = null;
          }
          alertEl.remove();
      };
      if (closeBtn) {
          closeBtn.addEventListener('click', dismiss, { once: true });
      }
      this.alertContainer.appendChild(alertEl);
      if (duration > 0) {
          // Dismiss directly via DOM removal instead of relying on globalThis.bootstrap (#214).
          timerId = setTimeout(dismiss, duration);
      }
  }

  /** Replaces the text and the measurement together, so an old measurement never outlives its cut. */
  setExplanation(text: string, measurement: CutMeasurement | null = null) {
      globalThis.__setExplanation?.(text, measurement);
  }
}
