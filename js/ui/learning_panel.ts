import React, { useEffect, useState } from 'react';
import { getEngine, type LearningState } from '../engineApi.js';
import type { LearningProblem } from '../types.js';

const DIFFICULTY_LABELS: Record<NonNullable<LearningProblem['difficulty']>, string> = {
  easy: 'やさしい',
  medium: 'ふつう',
  hard: 'むずかしい'
};

function DifficultyBadge({ difficulty }: Pick<LearningProblem, 'difficulty'>) {
  if (!difficulty) return null;
  return React.createElement('span', { className: 'badge bg-secondary' }, DIFFICULTY_LABELS[difficulty]);
}

function ProblemList() {
  const problems = getEngine().getLearningProblems();
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('p', { className: 'small' },
      '問題を始めると、立体は1辺8cmの立方体、頂点の名前はA〜Hに変わります。終わっても、前の大きさや名前には自動で戻りません。'
    ),
    React.createElement('div', { className: 'list-group' },
      problems.map(problem => React.createElement(
        'button',
        {
          key: problem.id,
          type: 'button',
          className: 'list-group-item list-group-item-action',
          onClick: () => getEngine().startLearningSolution(problem)
        },
        React.createElement('div', { className: 'd-flex justify-content-between align-items-center' },
          React.createElement('span', { className: 'fw-semibold' }, problem.title),
          React.createElement(DifficultyBadge, { difficulty: problem.difficulty })
        ),
        React.createElement('div', { className: 'small' }, problem.prompt)
      ))
    )
  );
}

function StepGuide({ state }: { state: Exclude<LearningState, { status: 'list' }> }) {
  if (state.status === 'finished') {
    return React.createElement('p', { className: 'fw-semibold' }, '完成！ 切断面の形と、体積や面積を確かめよう。');
  }
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('p', { className: 'fw-semibold mb-1' },
      state.instruction ?? 'まず自分で考えてから、「次へ」を押そう。'),
    state.reason && React.createElement('p', { className: 'small' }, state.reason)
  );
}

function ProblemGuide({ state }: { state: Exclude<LearningState, { status: 'list' }> }) {
  const { problem, stepIndex, totalSteps } = state;
  const isActive = state.status === 'active';
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('div', { className: 'd-flex justify-content-between align-items-center mb-2' },
      React.createElement('span', { className: 'fw-semibold' }, problem.title),
      React.createElement(DifficultyBadge, { difficulty: problem.difficulty })
    ),
    React.createElement('p', null, problem.prompt),
    React.createElement('div', { className: 'small mb-2' }, `手順 ${stepIndex} / ${totalSteps}`),
    React.createElement('div', { className: 'border rounded p-3 mb-3', 'aria-live': 'polite' },
      React.createElement(StepGuide, { state })
    ),
    React.createElement('div', { className: 'd-flex flex-wrap gap-2' },
      isActive && React.createElement('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        disabled: state.isRunning,
        onClick: () => getEngine().advanceLearningStep()
      }, '次へ'),
      isActive && React.createElement('button', {
        type: 'button',
        className: 'btn btn-outline-primary btn-sm',
        onClick: () => getEngine().finishLearning()
      }, '今すぐ切断'),
      React.createElement('button', {
        type: 'button',
        className: 'btn btn-outline-secondary btn-sm',
        onClick: () => getEngine().startLearningSolution(problem)
      }, '最初から'),
      React.createElement('button', {
        type: 'button',
        className: 'btn btn-outline-secondary btn-sm',
        onClick: () => getEngine().stopLearning()
      }, '一覧に戻る')
    )
  );
}

export function LearningContent() {
  const [state, setState] = useState<LearningState>(() => getEngine().getLearningState());

  useEffect(() => {
    setState(getEngine().getLearningState());
    globalThis.__setLearningState = next => setState(next);
    return () => {
      delete globalThis.__setLearningState;
    };
  }, []);

  return React.createElement(
    'div',
    null,
    React.createElement('h5', { className: 'mb-3' }, '学習モード'),
    state.status === 'list'
      ? React.createElement(ProblemList)
      : React.createElement(ProblemGuide, { state })
  );
}
