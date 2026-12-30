import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getEngine, type UiMode } from '../engineApi.js';
import type { CutMeasurement } from '../geometry/cutMeasurement.js';
import { formatArea, formatFraction, formatRatio, formatVolume } from '../geometry/measurement.js';
import { initSidePanel } from './side_panel.js';

// The board has a fixed height, so cards that do not fit side by side must scroll (#217).
const boardStyle: React.CSSProperties = {
  position: 'absolute',
  inset: '12px 24px 40px',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-start',
  alignContent: 'flex-start',
  gap: '8px',
  overflowY: 'auto',
  pointerEvents: 'auto',
  zIndex: 40,
};
const cardStyle: React.CSSProperties = { width: '320px', maxWidth: '100%' };

function MeasurementCard({ measurement }: { measurement: CutMeasurement }) {
  const { keptVolume, keptFraction, removedVolume, removedFraction, sectionAreaSquared } = measurement;
  const rows = [
    ['残った立体', `${formatVolume(keptVolume)}（全体の ${formatFraction(keptFraction)}）`],
    ['切り取った立体', `${formatVolume(removedVolume)}（全体の ${formatFraction(removedFraction)}）`],
    ['体積の比', `${formatRatio(keptVolume, removedVolume)}（残った : 切り取った）`],
    ['切断面の面積', formatArea(sectionAreaSquared)]
  ];
  return React.createElement('div', { className: 'card shadow-sm', style: cardStyle },
    React.createElement('div', { className: 'card-body p-2' },
      React.createElement('div', { className: 'small text-muted mb-1' }, '体積と面積'),
      React.createElement('dl', { className: 'small mb-0' },
        rows.map(([label, value]) => React.createElement(
          'div',
          { key: label, className: 'd-flex flex-wrap justify-content-between' },
          React.createElement('dt', null, label),
          React.createElement('dd', { className: 'mb-0' }, value)
        ))
      )
    )
  );
}

function ExplanationPanel() {
  const [{ text, measurement }, setContent] = useState<{ text: string; measurement: CutMeasurement | null }>(
    { text: '', measurement: null });

  useEffect(() => {
    globalThis.__setExplanation = (nextText, nextMeasurement) => {
      setContent({ text: nextText || '', measurement: nextMeasurement ?? null });
    };
    return () => {
      if (globalThis.__setExplanation) {
        delete globalThis.__setExplanation;
      }
    };
  }, []);

  if (!text) return null;
  return (
    React.createElement('div', { style: boardStyle },
      React.createElement('div', { className: 'card shadow-sm', style: cardStyle },
        React.createElement('div', { className: 'card-body p-2' },
          React.createElement('div', { className: 'small text-muted mb-1' }, '解説'),
          React.createElement('div', { className: 'small', style: { whiteSpace: 'pre-line' } }, text)
        )
      ),
      measurement && React.createElement(MeasurementCard, { measurement })
    )
  );
}

function ModeBar() {
  const [mode, setMode] = useState<UiMode>('rotate');

  useEffect(() => {
    setMode(getEngine().getUiMode());
    globalThis.__setUiMode = (next) => {
      setMode(next);
    };
    return () => {
      if (globalThis.__setUiMode) {
        delete globalThis.__setUiMode;
      }
    };
  }, []);

  const handleModeChange = (next: UiMode) => getEngine().setUiMode(next);

  return (
    React.createElement(React.Fragment, null,
      React.createElement('button', {
        type: 'button',
        className: `mode-button ${mode === 'rotate' ? 'is-active' : ''}`,
        onClick: () => handleModeChange('rotate')
      }, '回転'),
      React.createElement('button', {
        type: 'button',
        className: `mode-button ${mode === 'cut' ? 'is-active' : ''}`,
        onClick: () => handleModeChange('cut')
      }, '切断'),
      React.createElement('button', {
        type: 'button',
        className: `mode-button ${mode === 'net' ? 'is-active' : ''}`,
        onClick: () => handleModeChange('net')
      }, '展開')
    )
  );
}

export function initReactApp() {
  const rootEl = document.getElementById('react-root');
  if (!rootEl) return;
  const root = createRoot(rootEl);
  root.render(
    React.createElement(React.Fragment, null,
      React.createElement(ExplanationPanel)
    )
  );

  const modeRootEl = document.getElementById('mode-bar-root');
  if (modeRootEl) {
    const modeRoot = createRoot(modeRootEl);
    modeRoot.render(React.createElement(ModeBar));
  }

  initSidePanel(); // Call the new SidePanel initialization
}
