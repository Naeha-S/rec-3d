import { Play, Pause, Sunrise, Sun, Sunset, Moon } from 'lucide-react';
import { formatHourLabel } from '../logic/solar';

interface TimeControlsProps {
  hour: number;
  onChangeHour: (h: number) => void;
  playing: boolean;
  onTogglePlay: () => void;
}

const PRESETS = [
  { id: 'dawn', title: 'Dawn (06:20)', hour: 6.35, Icon: Sunrise },
  { id: 'noon', title: 'Noon (12:30)', hour: 12.5, Icon: Sun },
  { id: 'dusk', title: 'Dusk (17:25)', hour: 17.4, Icon: Sunset },
  { id: 'night', title: 'Night (21:00)', hour: 21.0, Icon: Moon },
] as const;

export function TimeControls({
  hour,
  onChangeHour,
  playing,
  onTogglePlay,
}: TimeControlsProps) {
  return (
    <div className="pointer-events-auto flex w-full sm:w-auto items-center gap-2.5 rounded-full border-2 border-[#35144e] bg-[#fffaf0]/95 px-3 py-1.5 shadow-[0_4px_0_#35144e,0_10px_24px_rgba(34,16,51,0.25)] backdrop-blur">
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={playing ? 'Pause solar time animation' : 'Play solar time animation'}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-[#35144e] shadow-[0_2px_0_#35144e] transition hover:-translate-y-px ${
          playing ? 'bg-[#662793] text-[#ffd34b]' : 'bg-[#ffc94d] text-[#35144e]'
        }`}
      >
        {playing ? <Pause className="h-3 w-3" /> : <Play className="ml-0.5 h-3 w-3" />}
      </button>

      <span className="w-12 shrink-0 text-center text-xs font-black tabular-nums text-[#35144e]">
        {formatHourLabel(hour)}
      </span>

      <input
        type="range"
        min={5}
        max={23}
        step={0.05}
        value={hour}
        aria-label="Campus solar time of day from 05:00 to 23:00 IST"
        onChange={(e) => onChangeHour(Number(e.target.value))}
        className="arch-slider min-w-20 sm:w-28 flex-1"
      />

      <div className="flex shrink-0 items-center gap-1 border-l border-[#35144e]/12 pl-2.5">
        {PRESETS.map(({ id, title, hour: presetHour, Icon }) => {
          const active = Math.abs(hour - presetHour) < 0.35;
          return (
            <button
              key={id}
              type="button"
              title={title}
              onClick={() => onChangeHour(presetHour)}
              aria-label={`Set campus sun to ${title} (${formatHourLabel(presetHour)})`}
              className={`rounded-full p-1.5 transition ${
                active
                  ? 'bg-gradient-to-r from-[#662793] to-[#411c68] text-[#ffd34b] shadow-[0_2px_0_#2a0f45]'
                  : 'text-[#96789f] hover:bg-[#f3e8ff] hover:text-[#35144e]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
