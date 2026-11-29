import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Board } from '../components/Board';
import { initializeGame } from './gameEngine';

it('marks placed/empty cells, completed pattern lines, rows and columns explicitly', () => {
  const board = initializeGame(['A','B'], ['ai','human'], ['neural','normal'], false, false).players[0];
  board.patternLines[1] = ['red','red'];
  board.wall[0].forEach(cell => { cell.placed = true; });
  board.wall.forEach(row => { row[0].placed = true; });
  const html = renderToStaticMarkup(createElement(Board, { board, isActive: true, compact: true }));
  expect(html).toContain('AI 深層学習');
  expect(html).toContain('図案ライン2: 2/2 完成');
  expect(html).toContain('壁 1行1列: 配置済み');
  expect(html).toContain('壁 2行2列: 空き');
  expect(html).toContain('縦1列: 5/5 完成');
  expect(html).toContain('横1行: 5/5 完成');
  expect(html).toContain('border-dashed');
});

it('uses explicit gray-wall mode even for cells whose placeholder colour matches the standard wall', () => {
  const board = initializeGame(['A','B'], ['human','human'], ['normal','normal'], true, false).players[0];
  const html = renderToStaticMarkup(createElement(Board, { board, isActive: true, variantGrayWall: true }));
  expect(html).toContain('壁 1行1列: 空き（自由配置）');
  expect(html.match(/aria-label="壁 .*?自由配置/g)).toHaveLength(25);
});
