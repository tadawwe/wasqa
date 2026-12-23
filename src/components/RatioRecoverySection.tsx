import React, { useState } from 'react';
import {
  Scale,
  Maximize2,
  Minimize2,
  Layers,
  Target,
  RotateCcw,
} from 'lucide-react';
import { TradeParameters } from '../types';
import { autoRecoveryStorage } from '../services/autoRecoveryStorage';

interface RatioRecoverySectionProps {
  params: TradeParameters;
  onUpdateParams: (newParams: Partial<TradeParameters>) => void;
  onResetRatioRecovery?: () => void;
  ratioLossCount?: number;
  ratioAccumulatedLoss?: number;
  isInRatioStepRecovery?: boolean;
  ratioRecoveryNeedsTriggerWin?: boolean;
  ratioStepWinStreak?: number;
  ratioStepStake?: number;
  currentCalculatedStake?: number;
  disabled?: boolean;
}

export const RatioRecoverySection: React.FC<RatioRecoverySectionProps> = ({
  params,
  onUpdateParams,
  onResetRatioRecovery,
  ratioLossCount = 0,
  ratioAccumulatedLoss = 0,
  isInRatioStepRecovery = false,
  ratioRecoveryNeedsTriggerWin = false,
  ratioStepWinStreak = 0,
  ratioStepStake = 0,
  currentCalculatedStake = 0,
  disabled = false,
}) => {
  const [isMaximized, setIsMaximized] = useState<boolean>(() => {
    return autoRecoveryStorage.loadRatioRecoveryMaximized();
  });
  const [countDraft, setCountDraft] = useState<string | null>(null);
  const [stepsDraft, setStepsDraft] = useState<string | null>(null);

  const handleToggleMaximize = (nextVal?: boolean) => {
    const updated = typeof nextVal === 'boolean' ? nextVal : !isMaximized;
    setIsMaximized(updated);
    autoRecoveryStorage.saveRatioRecoveryMaximized(updated);
  };

  const isEnabled = Boolean(params.ratioRecoveryEnabled);
  const countToSwitch = Math.max(1, Math.round(params.ratioRecoveryCountToSwitch ?? 3));
  const recoverySteps = Math.max(1, Math.round(params.ratioRecoverySteps ?? 3));
  const baseStake = Math.max(0.35, Number(params.stake ?? 0.35));
  const payoutPercent = Math.max(10, Number(params.autoMartingalePayoutPercent ?? 83));

  const nextStakeDisplay = currentCalculatedStake > 0
    ? currentCalculatedStake
    : isInRatioStepRecovery && !ratioRecoveryNeedsTriggerWin && ratioStepStake > 0
    ? ratioStepStake
    : baseStake;

  return (
    <div
      id="ratio-recovery-card"
      className={`rounded-xl border transition-all ${
        disabled
          ? 'bg-zinc-950/40 border-zinc-800/60 opacity-45 pointer-events-none select-none'
          : isEnabled
          ? 'bg-zinc-950/70 border-teal-500/40 shadow-sm shadow-teal-950/20'
          : 'bg-zinc-950/50 border-zinc-800/80'
      } p-2.5 sm:p-3 space-y-2.5`}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-wrap">
          <Scale className={`w-3.5 h-3.5 shrink-0 ${isEnabled ? 'text-teal-400' : 'text-zinc-500'}`} />
          <span className="text-[11px] sm:text-xs font-semibold text-zinc-200 truncate">
            Ratio Recovery
          </span>
          {isEnabled && (
            <>
              {isInRatioStepRecovery ? (
                ratioRecoveryNeedsTriggerWin ? (
                  <span
                    id="ratio-recovery-phase-badge"
                    className="text-[9px] font-mono font-bold text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/35 shrink-0"
                  >
                    Base Wait (${baseStake.toFixed(2)}) • Need 1 Win • Loss: ${ratioAccumulatedLoss.toFixed(2)}
                  </span>
                ) : (
                  <span
                    id="ratio-recovery-phase-badge"
                    className="text-[9px] font-mono font-bold text-emerald-300 bg-emerald-500/20 px-1.5 py-0.5 rounded border border-emerald-500/35 shrink-0"
                  >
                    Step Recovery ({ratioStepWinStreak}/{recoverySteps} Wins) • Stake: ${nextStakeDisplay.toFixed(2)} • Rem: ${ratioAccumulatedLoss.toFixed(2)}
                  </span>
                )
              ) : (
                <span
                  id="ratio-recovery-phase-badge"
                  className="text-[9px] font-mono font-bold text-teal-300 bg-teal-500/20 px-1.5 py-0.5 rounded border border-teal-500/35 shrink-0"
                >
                  Collecting: {ratioLossCount}/{countToSwitch} Losses • Loss: ${ratioAccumulatedLoss.toFixed(2)} • Next: ${baseStake.toFixed(2)}
                </span>
              )}
            </>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="toggle-maximize-ratio-recovery-btn"
            onClick={() => handleToggleMaximize()}
            className="flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-xs font-medium bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 border border-zinc-700/60 transition-all cursor-pointer"
            title={isMaximized ? 'Minimize' : 'Maximize'}
          >
            {isMaximized ? (
              <>
                <Minimize2 className="w-3 h-3 text-zinc-400" />
                <span>Minimize</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3 h-3 text-teal-400" />
                <span>Maximize</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-1.5">
            <span className={`text-[10px] font-mono font-bold ${isEnabled && !disabled ? 'text-teal-400' : 'text-zinc-500'}`}>
              {disabled ? 'AUTO' : isEnabled ? 'ON' : 'OFF'}
            </span>
            <button
              id="toggle-ratio-recovery-btn"
              type="button"
              disabled={disabled}
              role="switch"
              aria-checked={isEnabled && !disabled}
              onClick={() => {
                if (disabled) return;
                const nextState = !isEnabled;
                onUpdateParams({ ratioRecoveryEnabled: nextState });
                if (nextState) {
                  handleToggleMaximize(true);
                }
              }}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:cursor-not-allowed ${
                isEnabled && !disabled ? 'bg-teal-600' : 'bg-zinc-700 hover:bg-zinc-600'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  isEnabled && !disabled ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Expanded Settings */}
      {isMaximized && (
        <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Count to Switch */}
            <div className="flex items-center justify-between gap-2 bg-zinc-900/60 px-2.5 py-2 rounded-lg border border-zinc-800/70">
              <label
                htmlFor="ratio-count-to-switch-input"
                className="text-[11px] sm:text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
              >
                <Layers className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                <span>Count to Switch:</span>
              </label>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  id="ratio-count-to-switch-input"
                  type="number"
                  min="1"
                  max="50"
                  step="1"
                  value={countDraft !== null ? countDraft : String(countToSwitch)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setCountDraft(raw);
                    const parsed = parseInt(raw, 10);
                    if (!isNaN(parsed) && parsed >= 1 && parsed <= 50) {
                      onUpdateParams({ ratioRecoveryCountToSwitch: parsed });
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseInt(countDraft ?? '', 10);
                    const clamped = isNaN(parsed) ? countToSwitch : Math.max(1, Math.min(50, parsed));
                    setCountDraft(null);
                    onUpdateParams({ ratioRecoveryCountToSwitch: clamped });
                  }}
                  className="w-16 bg-zinc-950 border border-zinc-700 rounded px-2 py-0.5 text-xs font-mono font-bold text-center text-white focus:outline-none focus:ring-1 focus:ring-teal-500"
                />
                <span className="text-[10px] text-zinc-500 font-mono">losses</span>
              </div>
            </div>

            {/* Recovery Steps */}
            <div className="flex items-center justify-between gap-2 bg-zinc-900/60 px-2.5 py-2 rounded-lg border border-zinc-800/70">
              <label
                htmlFor="ratio-recovery-steps-input"
                className="text-[11px] sm:text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
              >
                <Target className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Recovery Steps:</span>
              </label>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  id="ratio-recovery-steps-input"
                  type="number"
                  min="1"
                  max="50"
                  step="1"
                  value={stepsDraft !== null ? stepsDraft : String(recoverySteps)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setStepsDraft(raw);
                    const parsed = parseInt(raw, 10);
                    if (!isNaN(parsed) && parsed >= 1 && parsed <= 50) {
                      onUpdateParams({ ratioRecoverySteps: parsed });
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseInt(stepsDraft ?? '', 10);
                    const clamped = isNaN(parsed) ? recoverySteps : Math.max(1, Math.min(50, parsed));
                    setStepsDraft(null);
                    onUpdateParams({ ratioRecoverySteps: clamped });
                  }}
                  className="w-16 bg-zinc-950 border border-zinc-700 rounded px-2 py-0.5 text-xs font-mono font-bold text-center text-emerald-200 focus:outline-none focus:ring-1 focus:ring-teal-500"
                />
                <span className="text-[10px] text-zinc-500 font-mono">wins</span>
              </div>
            </div>
          </div>

          {/* Live Recovery Flow Summary */}
          <div className="bg-zinc-900/50 px-2.5 py-2 rounded-lg border border-zinc-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-300 font-mono">
              <span>
                Base Stake: <strong className="text-white">${baseStake.toFixed(2)}</strong>
              </span>
              <span>
                Count: <strong className="text-teal-300">{ratioLossCount}/{countToSwitch}</strong>
              </span>
              <span>
                Total Loss: <strong className={ratioAccumulatedLoss > 0 ? 'text-rose-400' : 'text-zinc-400'}>${ratioAccumulatedLoss.toFixed(2)}</strong>
              </span>
              <span>
                Step Plan: <strong className="text-emerald-300">{recoverySteps} wins @ {payoutPercent}%</strong>
              </span>
              {isInRatioStepRecovery && (
                <span>
                  Streak: <strong className="text-amber-300">{ratioStepWinStreak}/{recoverySteps}</strong>
                </span>
              )}
            </div>

            {onResetRatioRecovery && (
              <button
                type="button"
                id="reset-ratio-recovery-btn"
                onClick={onResetRatioRecovery}
                className="text-[10px] text-zinc-400 hover:text-white bg-zinc-800/80 hover:bg-zinc-700 px-2 py-0.5 rounded border border-zinc-700/70 flex items-center gap-1 cursor-pointer transition-colors"
                title="Reset Ratio Recovery counts and accumulated loss back to base stake"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Ratio</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
