import { useEffect, useRef, useState } from 'react';
import { Building2, DoorOpen, Footprints, Trophy, X } from 'lucide-react';
import type { CampusMeta } from '../types';

interface AboutProps {
  open: boolean;
  onClose: () => void;
  meta: CampusMeta;
  buildingCount: number;
  roomCount: number;
  onOpenLeaderboard?: () => void;
}

function useCountUp(target: number, active: boolean): number {
  const [value, setValue] = useState(0);
  const rafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!active) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduced) {
      setValue(target);
      return;
    }
    const start = performance.now();
    const duration = 750;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active, target]);
  return value;
}

export function About({ open, onClose, meta, buildingCount, roomCount, onOpenLeaderboard }: AboutProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const buildings = useCountUp(buildingCount, open);
  const rooms = useCountUp(roomCount, open);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#221033]/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="chrome-anim-pop w-full max-w-md overflow-hidden rounded-[1.75rem] border-2 border-[#35144e] bg-[#fffaf0] text-[#35144e] shadow-[0_7px_0_#35144e,0_30px_70px_rgba(20,8,34,0.5)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative overflow-hidden bg-gradient-to-r from-[#4a1c73] to-[#3c1560] px-6 py-5 text-white">
          <div className="chrome-blob-b pointer-events-none absolute -right-8 -top-14 h-32 w-32 rounded-full bg-[#ffc94d]/25 blur-2xl" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-3">
            <div>
              <h2 id="about-modal-title" className="text-xl font-black leading-tight">
                {meta.name}
              </h2>
              <p className="mt-0.5 text-[11px] font-bold tabular-nums text-white/65">
                Thandalam, Chennai · {meta.origin[1].toFixed(4)}°N, {meta.origin[0].toFixed(4)}°E
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close about dialog"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/30 bg-white/10 text-white transition hover:bg-white/25"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        <div className="max-h-[70dvh] overflow-y-auto px-6 py-5">
          <p className="text-sm font-semibold leading-relaxed text-[#6b5578]">
            A living 3D model of the real REC campus — search any room, walk
            slope-weighted routes from the gate, ride the solar day, then
            sprint the same roads in <strong className="text-[#35144e]">REC RUN</strong>.
          </p>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {[
              { Icon: Building2, value: buildings, label: 'Structures' },
              { Icon: DoorOpen, value: rooms, label: 'Rooms & labs' },
              { Icon: Footprints, value: 3, label: 'Run chapters' },
            ].map(({ Icon, value, label }) => (
              <div key={label} className="rounded-2xl border-2 border-[#35144e]/10 bg-white px-3 py-3 text-center shadow-sm">
                <Icon className="mx-auto h-4.5 w-4.5 text-[#6b2d8f]" aria-hidden="true" />
                <p className="mt-1 text-xl font-black tabular-nums">{value}</p>
                <p className="text-[9px] font-black uppercase tracking-wider text-[#96789f]">{label}</p>
              </div>
            ))}
          </div>

          {onOpenLeaderboard && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLeaderboard();
              }}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#35144e] bg-gradient-to-r from-[#ffdc4e] to-[#ffb52e] px-4 py-3 text-sm font-black text-[#34164f] shadow-[0_4px_0_#35144e] transition hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none"
            >
              <Trophy className="h-4.5 w-4.5" aria-hidden="true" />
              View the REC RUN leaderboard
            </button>
          )}

          <div className="mt-4 rounded-2xl border-2 border-[#35144e]/10 bg-white p-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#96789f]">Shortcuts</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs font-bold text-[#6b5578]">
              {[
                ['Ctrl/⌘ K', 'Search'],
                ['Enter', 'Route there'],
                ['← / →', 'Tour stops'],
                ['Esc', 'Close'],
              ].map(([key, label]) => (
                <span key={key} className="flex items-center gap-2">
                  <kbd className="rounded-lg border border-[#35144e]/20 border-b-2 bg-[#fffaf0] px-2 py-1 font-mono text-[10px] font-black text-[#35144e]">
                    {key}
                  </kbd>
                  {label}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-3 rounded-2xl border-2 border-[#35144e]/10 bg-white p-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#96789f]">Sources & Attribution</p>
            <p className="mt-2 text-xs font-semibold leading-relaxed text-[#6b5578]">
              Footprints & roads: <strong className="text-[#35144e]">© OpenStreetMap contributors (ODbL 1.0)</strong> and{' '}
              <code className="rounded bg-[#35144e]/5 px-1 py-0.5 font-mono text-[10px]">REC.kml</code> ({meta.generated}).
              Elevation: <strong className="text-[#35144e]">NASA SRTM1 30 m DEM</strong>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
