import React from 'react';
import { PlayerBoard, TileColor, WallCell } from '../types/game';
import { Tile } from './Tile';
import { cn } from '../utils/cn';

interface BoardProps {
  board: PlayerBoard;
  isActive: boolean;
  isValidTargetRows?: boolean[]; // [bool, bool, bool, bool, bool] for pattern rows 1-5
  isPlacing?: boolean; // true if a tile is currently selected and we are waiting for target
  onRowClick?: (rowIndex: number) => void;
  onFloorClick?: () => void;
  compact?: boolean;
  variantGrayWall?: boolean;
}

export const Board: React.FC<BoardProps> = ({
  board,
  isActive,
  isValidTargetRows = [false, false, false, false, false],
  isPlacing = false,
  onRowClick,
  onFloorClick,
  compact = false,
  variantGrayWall = false,
}) => {
  const tileSize = compact ? 'xs' : 'sm';
  const completedRows = board.wall.map(row => row.filter(cell => cell.placed).length);
  const completedColumns = Array.from({ length: 5 }, (_, c) => board.wall.filter(row => row[c].placed).length);
  const floorPenalties = [1, 1, 2, 2, 2, 3, 3];

  const getWallCellBg = (cell: WallCell) => {
    if (variantGrayWall) return 'text-slate-500';
    switch (cell.color) {
      case 'blue': return 'text-blue-400/70';
      case 'red': return 'text-red-400/70';
      case 'yellow': return 'text-amber-300/70';
      case 'black': return 'text-slate-300/70';
      case 'cyan': return 'text-cyan-300/70';
    }
  };

  const getWallCellPattern = (color: TileColor) => {
    switch (color) {
      case 'blue': return 'B';
      case 'red': return 'R';
      case 'yellow': return 'Y';
      case 'black': return 'K';
      case 'cyan': return 'C';
    }
  };

  return (
    <div
      className={cn(
        'w-full rounded-2xl shadow-xl border flex flex-col relative overflow-hidden transition-all backdrop-blur-md',
        compact ? 'p-3 md:p-3.5 gap-3' : 'p-4 md:p-5 gap-4',
        isActive 
          ? 'border-indigo-400/40 bg-slate-900/70 ring-1 ring-indigo-400/30 shadow-[0_20px_60px_rgba(79,70,229,0.18)]' 
          : 'border-white/10 bg-slate-900/45'
      )}
    >
      {isActive && (
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-400 via-cyan-400 to-indigo-400" />
      )}

      {/* Header: Player Info */}
      <div className="flex justify-between items-center border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <div className={cn(
            "w-2.5 h-2.5 rounded-full",
            isActive ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)] animate-pulse" : "bg-slate-600"
          )} />
          <h3 className="font-bold text-slate-100 flex items-center gap-1.5 md:text-lg">
            {board.name}
            {board.type === 'ai' && (
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border select-none ${
                board.aiDifficulty === 'neural'
                  ? 'bg-violet-500/20 text-violet-200 border-violet-400/40'
                  : board.aiDifficulty === 'hard'
                  ? 'bg-rose-500/15 text-rose-200 border-rose-400/30'
                  : board.aiDifficulty === 'normal'
                  ? 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                  : 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
              }`}>
                AI {board.aiDifficulty === 'neural' ? '深層学習' : board.aiDifficulty === 'hard' ? '最強' : board.aiDifficulty === 'normal' ? '中級' : '初級'}
              </span>
            )}
          </h3>
        </div>
        <div className="bg-white/5 rounded-xl px-3 py-1.5 flex items-center gap-2 border border-white/10">
          <span className="text-[10px] font-semibold text-slate-400 tracking-wider">SCORE</span>
          <span className="text-xl font-extrabold text-indigo-200 font-mono">{board.score}</span>
        </div>
      </div>

      {/* Main Board Grid: Pattern Lines on Left, Wall on Right */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-300" aria-label="壁の凡例">
        <span>■ ✓ 配置済み</span><span className="text-slate-400">▧ 破線は空きマス</span>
        <span className="text-emerald-300">横 {completedRows.filter(n => n === 5).length}/5・縦 {completedColumns.filter(n => n === 5).length}/5 完成</span>
      </div>
      <div className="overflow-x-auto pb-1">
      <div className={cn("grid grid-cols-[1fr_auto_1fr] min-w-[356px] items-end", compact ? "gap-2 py-1" : "gap-3 py-2")} >
        
        {/* Left: Pattern Lines (図案ライン) */}
        <div className="flex flex-col gap-2 items-end">
          <div className="text-[10px] text-slate-400 h-5">図案ライン</div>
          {board.patternLines.map((line, rowIndex) => {
            const isValid = isValidTargetRows[rowIndex];
            const capacity = rowIndex + 1;
            const filled = line.filter(Boolean).length;
            const complete = filled === capacity;

            return (
              <div
                key={rowIndex}
                onClick={() => {
                  if (isActive && isPlacing && isValid && onRowClick) {
                    onRowClick(rowIndex);
                  }
                }}
                className={cn(
                  'flex gap-1 items-center rounded-md transition-all ring-1 ring-transparent',
                  complete && 'bg-emerald-500/15 ring-emerald-400/40',
                  isActive && isPlacing && isValid && 'bg-emerald-500/10 outline outline-1 outline-dashed outline-emerald-400/50 cursor-pointer hover:bg-emerald-500/15 scale-[1.02] shadow-sm',
                  isActive && isPlacing && !isValid && 'opacity-25'
                )}
              >
                <span className={cn("text-[9px] font-mono font-bold w-7 text-right shrink-0", complete ? 'text-emerald-300' : 'text-slate-400')}
                  aria-label={`図案ライン${capacity}: ${filled}/${capacity}${complete ? ' 完成' : ' 未完成'}`}>
                  {complete ? '✓' : ''}{filled}/{capacity}
                </span>
                {/* Visual feedback if a line is valid for clicking */}


                {/* Empty spaces + Tiles on the line (Right-justified) */}
                <div className="flex gap-1">
                  {Array(capacity)
                    .fill(null)
                    .map((_, colIndex) => {
                      const tile = line[colIndex];
                      if (tile) {
                        return <Tile key={colIndex} color={tile} size={tileSize} />;
                      } else {
                        return <Tile key={colIndex} color="empty" size={tileSize} />;
                      }
                    })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Vertical Divider */}
        <div className="w-px h-full bg-white/10" />

        {/* Right: Wall (壁) */}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-6 gap-1 h-5 items-center" aria-label="壁の縦列の充足数">
            {completedColumns.map((count, c) => (
              <span key={c} title={`縦${c + 1}列: ${count}/5${count === 5 ? ' 完成' : ''}`}
                className={cn('text-[9px] text-center font-mono rounded', count === 5 ? 'bg-emerald-400/20 text-emerald-200 font-bold' : 'text-slate-400')}>
                {count === 5 ? '✓5' : `${count}/5`}
              </span>
            ))}
            <span className="text-[9px] text-slate-400 text-center">横</span>
          </div>
          {board.wall.map((row, rIndex) => (
            <div key={rIndex} className="grid grid-cols-6 gap-1 items-center">
              {row.map((cell, cIndex) => {
                const label = `壁 ${rIndex + 1}行${cIndex + 1}列: ${cell.placed ? '配置済み' : '空き'}${variantGrayWall && !cell.placed ? '（自由配置）' : ` ${cell.color}`}`;
                return cell.placed ? (
                  <div key={cIndex} className="relative w-fit rounded-sm ring-1 ring-white/70 shadow-[0_2px_4px_rgba(0,0,0,0.7)]" title={label} aria-label={label}>
                    <Tile color={cell.color} size={tileSize} />
                    <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 bg-slate-950 text-white rounded-full w-2.5 h-2.5 text-[7px] flex items-center justify-center ring-1 ring-white/70">✓</span>
                  </div>
                ) : (
                  <div key={cIndex} title={label} aria-label={label} className={cn(
                    compact ? 'w-6 h-6' : 'w-7 h-7',
                    'text-[9px] rounded-sm flex items-center justify-center border border-dashed border-slate-500/50 bg-slate-950/80 shadow-inner select-none', getWallCellBg(cell))}>
                    {variantGrayWall ? '空' : getWallCellPattern(cell.color)}
                  </div>
                );
              })}
              <span title={`横${rIndex + 1}行: ${completedRows[rIndex]}/5${completedRows[rIndex] === 5 ? ' 完成' : ''}`}
                className={cn('text-[9px] text-center font-mono rounded', completedRows[rIndex] === 5 ? 'bg-emerald-400/20 text-emerald-200 font-bold' : 'text-slate-400')}>
                {completedRows[rIndex] === 5 ? '✓5' : `${completedRows[rIndex]}/5`}
              </span>
            </div>
          ))}
        </div>
      </div>
      </div>

      {/* Bottom: Floor Line (床ライン) */}
      <div className="border-t border-white/10 pt-3 flex flex-col gap-1.5">
        <div className="flex justify-between items-center text-xs text-slate-400 font-semibold px-1 select-none">
          <span>床ライン (ペナルティ)</span>
          {isActive && isPlacing && (
            <span className="text-emerald-600 font-bold animate-pulse flex items-center gap-1">
              ⬇️ 床ライン配置可能
            </span>
          )}
        </div>
        
        <div
          onClick={() => {
            if (isActive && isPlacing && onFloorClick) {
              onFloorClick();
            }
          }}
          className={cn(
            'flex gap-1 p-2 rounded-xl bg-slate-950/60 border-white/15 border items-center justify-start min-h-[44px] transition-all overflow-x-auto',
            isActive && isPlacing && 'bg-emerald-500/10 border-emerald-400/50 border-dashed cursor-pointer hover:bg-emerald-500/15 shadow-inner'
          )}
        >
          {Array(7)
            .fill(null)
            .map((_, index) => {
              const item = board.floor[index];
              const penalty = floorPenalties[index];

              return (
                <div key={index} className="flex flex-col items-center gap-0.5">
                  {item ? (
                    item === 'first' ? (
                      <Tile color="first" size={tileSize} />
                    ) : item === 'special_5' ? (
                      <Tile color="special_5" size={tileSize} />
                    ) : (
                      <Tile color={item as TileColor} size={tileSize} />
                    )
                  ) : (
                    <div className="w-6 h-6 border border-slate-500/50 border-dashed bg-white/[0.03] rounded flex items-center justify-center text-[9px] font-bold text-slate-500 font-mono select-none">
                      -{penalty}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
};
export default Board;
