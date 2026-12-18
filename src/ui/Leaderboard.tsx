import { useEffect, useMemo, useState } from 'react';
import { Coins, Crown, Lock, RefreshCw, Smartphone, Trophy, X } from 'lucide-react';
import {
  claimName,
  fetchLeaderboard,
  getDeviceId,
  getLocalRuns,
  mergeLeaderboard,
  shortDeviceId,
  usePlayer,
  validatePlayerName,
  type RunRecord,
} from '../profile/identity';

interface LeaderboardProps {
  open: boolean;
  onClose: () => void;
}

type BoardTab = 'global' | 'device';

function formatScore(value: number): string {
  return Math.max(0, Math.floor(value)).toLocaleString('en-IN');
}

function formatDistance(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(2)} km`;
  return `${Math.max(0, Math.round(value))} m`;
}

function formatDate(ts: number): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

const PODIUM_STYLES = [
  { bar: 'from-[#ffe08a] to-[#ffb52e]', ring: 'border-[#f2af22]', text: 'text-[#8a5a12]', medal: 'bg-[#ffc94d] text-[#35144e]' },
  { bar: 'from-[#e8edf2] to-[#b9c4cf]', ring: 'border-[#9fb0bf]', text: 'text-[#54677a]', medal: 'bg-[#d7e0e8] text-[#43586b]' },
  { bar: 'from-[#ffd9b8] to-[#e09a5c]', ring: 'border-[#cd7f45]', text: 'text-[#8a4f1e]', medal: 'bg-[#f0bd8d] text-[#6b3a12]' },
];

export function Leaderboard({ open, onClose }: LeaderboardProps) {
  const player = usePlayer();
  const deviceId = getDeviceId();
  const [tab, setTab] = useState<BoardTab>('global');
  const [globalEntries, setGlobalEntries] = useState<RunRecord[] | null>(null);
  const [globalSource, setGlobalSource] = useState<'api' | 'local' | 'loading'>('loading');
  const [localVersion, setLocalVersion] = useState(0);
  const [claimValue, setClaimValue] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setGlobalSource('loading');
    void fetchLeaderboard(50).then((entries) => {
      if (cancelled) return;
      if (entries) {
        setGlobalEntries(entries);
        setGlobalSource('api');
      } else {
        setGlobalEntries(null);
        setGlobalSource('local');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, localVersion]);

  const localRuns = useMemo(() => getLocalRuns(), [open, localVersion, player]);
  const entries = useMemo<RunRecord[]>(() => {
    if (tab === 'device') return localRuns;
    if (globalSource === 'api' && globalEntries) return mergeLeaderboard(globalEntries, localRuns);
    return localRuns;
  }, [tab, globalEntries, globalSource, localRuns]);

  const podium = entries.slice(0, 3);
  const rest = entries.slice(3);
  const myBest = useMemo(() => {
    const mine = localRuns.filter((r) => r.deviceId === deviceId);
    return mine.length ? mine[0] : null;
  }, [localRuns, deviceId]);

  if (!open) return null;

  const submitClaim = () => {
    const result = validatePlayerName(claimValue);
    if (!result.ok) {
      setClaimError(result.error);
      return;
    }
    try {
      claimName(result.name);
      setLocalVersion((v) => v + 1);
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : 'Could not claim that name.');
    }
  };

  const isMine = (entry: RunRecord) => entry.deviceId === deviceId;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="leaderboard-title"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#221033]/60 p-3 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="chrome-anim-pop flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[1.75rem] border-2 border-[#35144e] bg-gradient-to-b from-[#fffaf0] to-[#ffeecb] text-[#35144e] shadow-[0_7px_0_#35144e,0_30px_70px_rgba(20,8,34,0.5)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative overflow-hidden bg-gradient-to-r from-[#4a1c73] via-[#5b287c] to-[#3c1560] px-5 py-4 text-white sm:px-7">
          <div className="chrome-blob-a pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-[#ffc94d]/25 blur-2xl" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-[#ffc94d]">
                <Trophy className="h-4 w-4" aria-hidden="true" /> REC Run leaderboard
              </p>
              <h2 id="leaderboard-title" className="mt-1 text-2xl font-black sm:text-3xl">
                {player ? `${player.name}’s board` : 'Campus leaderboard'}
              </h2>
              <p className="mt-1 text-xs font-semibold text-white/65">
                {tab === 'global'
                  ? globalSource === 'api'
                    ? 'Runs synced from every device (Vercel KV).'
                    : globalSource === 'loading'
                      ? 'Syncing runs from every device…'
                      : 'Global sync connects on the production deployment — showing this device meanwhile.'
                  : 'Every run recorded on this device, best first.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close leaderboard"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/30 bg-white/10 text-white transition hover:bg-white/25"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {/* Tabs */}
          <div className="relative mt-4 flex gap-2" role="tablist" aria-label="Leaderboard source">
            {([
              { id: 'global' as BoardTab, label: 'Global board' },
              { id: 'device' as BoardTab, label: 'This device' },
            ]).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-full px-4 py-2 text-xs font-black uppercase tracking-wider transition ${
                  tab === t.id
                    ? 'bg-[#ffc94d] text-[#35144e] shadow-[0_3px_0_#1c0b30]'
                    : 'bg-white/12 text-white/75 hover:bg-white/20 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
            <span className="ml-auto hidden items-center gap-1.5 self-center text-[10px] font-bold text-white/55 sm:inline-flex">
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> Device {shortDeviceId(deviceId)}
            </span>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {/* Claim-locked identity strip */}
          {player ? (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-[#35144e]/15 bg-white/70 px-4 py-3">
              <span className="grid h-10 w-10 place-items-center rounded-full border-2 border-[#35144e] bg-gradient-to-br from-[#662793] to-[#411c68] text-sm font-black text-[#ffc94d]">
                {player.name.charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-black">{player.name}</p>
                <p className="flex items-center gap-1 text-[11px] font-bold text-[#96789f]">
                  <Lock className="h-3 w-3" aria-hidden="true" /> Name locked to this device
                  {myBest ? ` · your best ${formatScore(myBest.score)}` : ' · no runs yet'}
                </p>
              </div>
              <span className="rounded-full bg-[#dff3ec] px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-[#1e7a5a]">
                Device profile
              </span>
            </div>
          ) : (
            <form
              className="rounded-2xl border-2 border-dashed border-[#6b2d8f]/40 bg-[#f3e8ff]/70 px-4 py-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                submitClaim();
              }}
            >
              <label htmlFor="leaderboard-claim" className="text-xs font-black uppercase tracking-wider text-[#6b2d8f]">
                Claim your runner name to appear on the global board
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="leaderboard-claim"
                  value={claimValue}
                  onChange={(e) => {
                    setClaimValue(e.target.value);
                    setClaimError(null);
                  }}
                  placeholder="Your name — locked to this device"
                  autoComplete="off"
                  maxLength={28}
                  className="min-w-0 flex-1 rounded-xl border-2 border-[#35144e]/20 bg-white px-3.5 py-2.5 text-sm font-bold text-[#35144e] placeholder:text-[#b49ab5] focus:border-[#ffc94d] focus:outline-none"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-xl border-2 border-[#35144e] bg-[#ffc94d] px-4 py-2.5 text-sm font-black text-[#35144e] shadow-[0_3px_0_#35144e] transition hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none"
                >
                  Claim
                </button>
              </div>
              {claimError && (
                <p role="alert" className="mt-2 text-xs font-bold text-[#c2432b]">
                  {claimError}
                </p>
              )}
              <p className="mt-1.5 text-[11px] font-semibold text-[#96789f]">
                No email or password — device login only. Names can’t be changed after claiming.
              </p>
            </form>
          )}

          {/* Podium */}
          {tab === 'global' && globalSource === 'loading' ? (
            <div className="mt-5 space-y-2" aria-label="Loading leaderboard">
              {[0, 1, 2].map((i) => (
                <div key={i} className="chrome-skeleton h-16 rounded-2xl" />
              ))}
            </div>
          ) : entries.length === 0 ? (
            <div className="mt-8 rounded-3xl border-2 border-dashed border-[#35144e]/20 px-6 py-10 text-center">
              <Trophy className="mx-auto h-10 w-10 text-[#d8b45e]" aria-hidden="true" />
              <p className="mt-3 text-lg font-black">No runs on the board yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm font-semibold text-[#96789f]">
                Finish a REC RUN and your score lands here{player ? ` under “${player.name}”` : ''} — be the first name on it.
              </p>
            </div>
          ) : (
            <>
              {podium.length > 0 && (
                <div className="mt-6 flex items-end justify-center gap-2 sm:gap-3" aria-label="Top three runs">
                  {[podium[1], podium[0], podium[2]].map((entry, slot) => {
                    if (!entry) return <div key={slot} className="w-24 sm:w-32" />;
                    const rank = slot === 1 ? 1 : slot === 0 ? 2 : 3;
                    const style = PODIUM_STYLES[rank - 1];
                    const heights = ['h-16 sm:h-20', 'h-24 sm:h-28', 'h-12 sm:h-16'];
                    return (
                      <div key={`${entry.deviceId}-${entry.ts}-${rank}`} className="flex w-24 flex-col items-center sm:w-32">
                        <span className="grid h-11 w-11 place-items-center rounded-full border-[3px] border-[#35144e] bg-white text-base font-black shadow-[0_3px_0_#35144e]">
                          {entry.name.charAt(0).toUpperCase()}
                        </span>
                        <p className="mt-1.5 w-full truncate text-center text-xs font-black sm:text-sm">
                          {entry.name}
                          {isMine(entry) && <span className="ml-1 rounded-full bg-[#2fae9c] px-1.5 py-0.5 align-middle text-[8px] font-black text-white">YOU</span>}
                        </p>
                        <p className="text-[11px] font-bold tabular-nums text-[#96789f]">{formatScore(entry.score)}</p>
                        <div
                          className={`chrome-podium-card mt-2 flex w-full flex-col items-center justify-start rounded-t-2xl border-2 border-b-0 bg-gradient-to-b pt-2 ${style.bar} ${heights[rank - 1]} ${style.ring}`}
                          style={{ animationDelay: `${rank === 1 ? 0 : rank === 2 ? 90 : 180}ms` }}
                        >
                          {rank === 1 ? (
                            <Crown className="h-5 w-5 text-[#8a5a12]" aria-hidden="true" />
                          ) : (
                            <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-black ${style.medal}`}>{rank}</span>
                          )}
                          <span className={`mt-1 text-[10px] font-black uppercase tracking-wider ${style.text}`}>
                            {formatDistance(entry.distance)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Full list */}
              <ol className="mt-5 space-y-2 pb-1" aria-label={`${tab === 'global' ? 'Global' : 'This device'} leaderboard entries`}>
                {entries.map((entry, index) => {
                  const mine = isMine(entry);
                  return (
                    <li
                      key={`${entry.deviceId}-${entry.ts}-${index}`}
                      className={`chrome-row-in flex items-center gap-3 rounded-2xl border-2 px-3.5 py-3 sm:px-4 ${
                        mine
                          ? 'border-[#2fae9c] bg-[#dff3ec] shadow-[0_3px_0_#1e7a5a]'
                          : 'border-[#35144e]/12 bg-white/80'
                      }`}
                      style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
                    >
                      <span
                        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-black ${
                          index === 0
                            ? 'bg-[#ffc94d] text-[#35144e] ring-2 ring-[#35144e]'
                            : index === 1
                              ? 'bg-[#d7e0e8] text-[#43586b]'
                              : index === 2
                                ? 'bg-[#f0bd8d] text-[#6b3a12]'
                                : 'bg-[#f3e8ff] text-[#6b2d8f]'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-black">
                          {entry.name}
                          {mine && (
                            <span className="ml-2 rounded-full bg-[#2fae9c] px-2 py-0.5 align-middle text-[9px] font-black uppercase text-white">
                              You
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] font-bold text-[#96789f]">
                          Ch {entry.chapter || 1} · {formatDistance(entry.distance)} · {formatDate(entry.ts)}
                        </p>
                      </div>
                      <span className="hidden shrink-0 items-center gap-1 text-xs font-bold tabular-nums text-[#b07a1e] sm:inline-flex">
                        <Coins className="h-4 w-4" aria-hidden="true" /> {formatScore(entry.coins)}
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-base font-black tabular-nums sm:text-lg">{formatScore(entry.score)}</span>
                        <span className="block text-[9px] font-black uppercase tracking-wider text-[#b49ab5]">pts</span>
                      </span>
                    </li>
                  );
                })}
                {rest.length === 0 && entries.length <= 3 && (
                  <p className="pt-1 text-center text-xs font-semibold text-[#b49ab5]">
                    Finish more runs to fill the board below the podium.
                  </p>
                )}
              </ol>
            </>
          )}

          <div className="mt-4 flex items-center justify-between gap-3 pb-1">
            <p className="text-[11px] font-semibold text-[#b49ab5]">
              {player ? `Signed in as ${player.name} on this device.` : 'Playing as guest — claim a name to own your runs.'}
            </p>
            <button
              type="button"
              onClick={() => setLocalVersion((v) => v + 1)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/80 px-3 py-1.5 text-[11px] font-black text-[#6b2d8f] ring-1 ring-[#35144e]/15 transition hover:bg-white"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
