import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getEngine, type UiMode } from '../engineApi.js';
import { initSidePanel } from './side_panel.js';

const panelStyle = {
  position: 'absolute',
  top: '64px',
  left: '12px',
  width: '320px',
  maxWidth: '70vw',
  zIndex: 40,
};

function ExplanationPanel() {
  const [text, setText] = useState<string>('');

  useEffect(() => {
    globalThis.__setExplanation = (next) => {
      setText(next || '');
    };
    return () => {
      if (globalThis.__setExplanation) {
        delete globalThis.__setExplanation;
      }
    };
  }, []);

  if (!text) return null;
  return (
    React.createElement('div', { className: 'card shadow-sm', style: panelStyle },
      React.createElement('div', { className: 'card-body p-2' },
        React.createElement('div', { className: 'small text-muted mb-1' }, '解説'),
        React.createElement('div', { className: 'small' }, text)
      )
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
