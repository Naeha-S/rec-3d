import { Compass, Info, Trophy } from 'lucide-react';
import type { QualityMode } from '../types';
import { usePlayer } from '../profile/identity';

interface ToolbarProps {
  tourActive: boolean;
  onToggleTour: () => void;
  routeOpen: boolean;
  onToggleRoute: () => void;
  onResetOverview: () => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  quality: QualityMode;
  effectiveQuality: 'low' | 'medium' | 'high';
  onCycleQuality: () => void;
  onOpenAbout: () => void;
  northDeg: number;
  onOpenLeaderboard?: () => void;
}

const shell =
  'pointer-events-auto inline-flex items-center gap-0.5 overflow-hidden rounded-full border-2 border-[#35144e] bg-[#fffaf0]/95 p-1 shadow-[0_4px_0_#35144e,0_10px_24px_rgba(34,16,51,0.25)] backdrop-blur max-w-[calc(100vw-1.25rem)]';

const btn = (active: boolean) =>
  `rounded-full px-3 py-1.5 text-xs font-black transition-all whitespace-nowrap ${
    active
      ? 'bg-gradient-to-r from-[#662793] to-[#411c68] text-[#ffd34b] shadow-[0_2px_0_#2a0f45]'
      : 'text-[#5b4468] hover:bg-[#f3e8ff] hover:text-[#35144e]'
  }`;

export function Toolbar({
  tourActive,
  onToggleTour,
  routeOpen,
  onToggleRoute,
  onResetOverview,
  showLabels,
  onToggleLabels,
  quality,
  effectiveQuality,
  onCycleQuality,
  onOpenAbout,
  northDeg,
  onOpenLeaderboard,
}: ToolbarProps) {
  const player = usePlayer();
  return (
    <div role="toolbar" aria-label="Campus map tools" className={shell}>
      <button
        type="button"
        onClick={onToggleTour}
        aria-pressed={tourActive}
        aria-label="Start or exit guided campus tour"
        className={btn(tourActive)}
      >
        Tour
      </button>

      <button
        type="button"
        onClick={onToggleRoute}
        aria-pressed={routeOpen}
        aria-label="Toggle walking directions"
        className={btn(routeOpen)}
      >
        Directions
      </button>

      <button
        type="button"
        onClick={onResetOverview}
        aria-label="Reset aerial overview aligned to campus north"
        title={`Reset aerial view (${northDeg}°)`}
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-black text-[#5b4468] transition hover:bg-[#f3e8ff] hover:text-[#35144e]"
      >
        <Compass
          className="h-4 w-4 text-[#6b2d8f]"
          style={{ transform: `rotate(${northDeg}deg)` }}
        />
        <span className="hidden md:inline">Reset</span>
      </button>

      <button
        type="button"
        onClick={onToggleLabels}
        aria-pressed={showLabels}
        aria-label="Toggle 3D building labels"
        className={btn(showLabels)}
      >
        Labels
      </button>

      <button
        type="button"
        onClick={onCycleQuality}
        aria-label={`Graphics quality: ${quality} (${effectiveQuality}). Click to cycle`}
        title={`Quality: ${quality.toUpperCase()} (${effectiveQuality})`}
        className="rounded-full px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wide text-[#96789f] transition hover:bg-[#f3e8ff] hover:text-[#35144e]"
      >
        {quality}
      </button>

      {onOpenLeaderboard && (
        <button
          type="button"
          onClick={onOpenLeaderboard}
          aria-label={player ? `Leaderboard — signed in as ${player.name} on this device` : 'Leaderboard — claim your device name'}
          title={player ? `${player.name} · device profile` : 'Leaderboard & device name'}
          className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#35144e] bg-gradient-to-r from-[#ffdc4e] to-[#ffb52e] px-3 py-1.5 text-xs font-black text-[#34164f] shadow-[0_2px_0_#35144e] transition hover:-translate-y-px"
        >
          <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">{player ? player.name : 'Leaderboard'}</span>
          <span className="sm:hidden">{player ? player.name.split(' ')[0] : 'Ranks'}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onOpenAbout}
        aria-label="About REC Campus in 3D and OpenStreetMap attribution"
        title="About & attribution"
        className="grid h-8 w-8 place-items-center rounded-full text-[#6b2d8f] transition hover:bg-[#f3e8ff]"
      >
        <Info className="h-4 w-4" />
      </button>
    </div>
  );
}
