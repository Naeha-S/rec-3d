import { Check, LoaderCircle, TriangleAlert } from 'lucide-react';
import type { CampusLoadError } from '../data/load';

interface LoaderProps {
  progress: number;
  stage: string;
  error: CampusLoadError | null;
  onRetry: () => void;
}

const STEPS = [
  { label: 'Surveying the grounds', at: 0.02 },
  { label: 'Raising campus buildings', at: 0.35 },
  { label: 'Planting avenues & lamps', at: 0.62 },
  { label: 'Plotting your route', at: 0.88 },
];

export function Loader({ progress, stage, error, onRetry }: LoaderProps) {
  const pct = Math.max(4, Math.min(100, Math.round(progress * 100)));

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-gradient-to-br from-[#2a1445] via-[#43205f] to-[#2a1445] p-4 text-white"
    >
      <div className="chrome-blob-a pointer-events-none absolute -left-24 top-1/4 h-80 w-80 rounded-full bg-[#ff6b57]/25 blur-3xl" aria-hidden="true" />
      <div className="chrome-blob-b pointer-events-none absolute -right-20 bottom-10 h-72 w-72 rounded-full bg-[#ffc94d]/20 blur-3xl" aria-hidden="true" />

      {error ? (
        <div
          role="alert"
          className="chrome-anim-pop relative w-full max-w-md rounded-[1.5rem] border-2 border-[#35144e] border-t-8 border-t-[#ff6b57] bg-[#fffaf0] p-6 text-[#35144e] shadow-[0_7px_0_#1c0b30,0_30px_60px_rgba(12,5,24,0.5)]"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#ffe3d9] text-[#c2432b]">
              <TriangleAlert className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-black">
                {error.kind === 'not-found'
                  ? 'Campus data not found (404)'
                  : error.kind === 'validation'
                    ? 'Invalid campus data format'
                    : 'Failed to load campus map'}
              </h2>
              <p className="text-xs font-semibold text-[#96789f]">REC 3D · Thandalam</p>
            </div>
          </div>
          <p className="mt-4 text-sm font-semibold leading-relaxed text-[#6b5578]">{error.message}</p>
          {error.details.length > 0 && (
            <ul className="mt-3 max-h-28 overflow-y-auto rounded-xl bg-[#35144e]/5 p-3 font-mono text-[10px] text-[#6b5578] space-y-0.5">
              {error.details.slice(0, 6).map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={onRetry}
            className="mt-5 w-full rounded-2xl border-2 border-[#35144e] bg-gradient-to-r from-[#ffdc4e] to-[#ffb52e] px-4 py-3 text-sm font-black text-[#34164f] shadow-[0_4px_0_#35144e] transition hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none"
          >
            Try loading again
          </button>
        </div>
      ) : (
        <div
          aria-label="Loading map"
          className="chrome-anim-pop relative w-full max-w-sm rounded-[1.75rem] border-2 border-[#35144e] bg-[#fffaf0] p-6 text-[#35144e] shadow-[0_7px_0_#1c0b30,0_30px_60px_rgba(12,5,24,0.5)]"
        >
          <div className="flex items-center gap-4">
            <img
              src="./rec-logo.png"
              alt="Rajalakshmi Engineering College"
              className="h-14 w-auto shrink-0 rounded-xl bg-white object-contain p-1.5 ring-1 ring-[#35144e]/10"
            />
            <div className="min-w-0">
              <p className="font-black leading-tight">REC 3D Campus</p>
              <p className="truncate text-xs font-bold text-[#96789f]">Rajalakshmi Engineering College</p>
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-black text-[#6b2d8f]">
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                {pct}% ready
              </p>
            </div>
          </div>

          <div className="mt-5 h-3 w-full overflow-hidden rounded-full bg-[#35144e]/10 ring-1 ring-[#35144e]/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#ff6b57] via-[#ffc94d] to-[#7be495] transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>

          <ul className="mt-4 space-y-2" aria-label="Loading steps">
            {STEPS.map((step, i) => {
              const done = progress >= step.at + 0.12 || pct >= 100;
              const active = !done && (i === 0 || progress >= STEPS[i - 1].at);
              return (
                <li
                  key={step.label}
                  className={`flex items-center gap-2.5 text-[13px] font-bold transition-colors ${
                    done ? 'text-[#1e7a5a]' : active ? 'text-[#35144e]' : 'text-[#b49ab5]'
                  }`}
                >
                  <span
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${
                      done
                        ? 'border-[#7be495] bg-[#7be495] text-white'
                        : active
                          ? 'border-[#6b2d8f] bg-[#6b2d8f] text-white'
                          : 'border-[#35144e]/20 text-transparent'
                    }`}
                  >
                    {done ? <Check className="h-3 w-3" strokeWidth={3.5} aria-hidden="true" /> : <span className="block h-1.5 w-1.5 rounded-full bg-white" />}
                  </span>
                  {step.label}
                </li>
              );
            })}
          </ul>

          <p className="mt-4 truncate border-t-2 border-dashed border-[#35144e]/12 pt-3 text-center text-[11px] font-bold text-[#96789f]">
            {stage || 'Opening the campus gates…'}
          </p>
        </div>
      )}
    </div>
  );
}
