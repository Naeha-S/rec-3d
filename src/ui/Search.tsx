import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Flag, MapPin, Search as SearchIcon, X } from 'lucide-react';
import type { Building, RouteResult, SearchHit } from '../types';
import { searchCampus } from '../logic/search';

interface SearchProps {
  buildings: Building[];
  routeOpen: boolean;
  onToggleRouteOpen: (open: boolean) => void;
  routeFromId: string;
  routeToId: string;
  onChangeRouteFrom: (id: string) => void;
  onChangeRouteTo: (id: string) => void;
  onClearRoute: () => void;
  route: RouteResult | null;
  onPickSearchHit: (hit: SearchHit) => void;
}

const shell =
  'pointer-events-auto w-full max-w-[calc(100vw-1.25rem)] sm:w-80 flex flex-col gap-2';
const card =
  'rounded-[1.35rem] border-2 border-[#35144e] bg-[#fffaf0]/97 shadow-[0_4px_0_#35144e,0_14px_30px_rgba(34,16,51,0.28)] backdrop-blur overflow-hidden';
const selectCls =
  'min-w-0 flex-1 rounded-xl border-2 border-[#35144e]/15 bg-white px-2.5 py-2 text-xs font-bold text-[#35144e] focus:border-[#ffc94d] focus:outline-none';

export function Search({
  buildings,
  routeOpen,
  onToggleRouteOpen,
  routeFromId,
  routeToId,
  onChangeRouteFrom,
  onChangeRouteTo,
  onClearRoute,
  route,
  onPickSearchHit,
}: SearchProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [highlightedRoom, setHighlightedRoom] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const hits = useMemo(() => searchCampus(buildings, query, 8), [buildings, query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const commitHit = (hit: SearchHit) => {
    setHighlightedRoom(hit.matchedRoom ?? null);
    setOpen(false);
    inputRef.current?.blur();
    onPickSearchHit(hit);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      if (hits.length > 0) setActiveIndex((prev) => (prev + 1) % hits.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (hits.length > 0) setActiveIndex((prev) => (prev - 1 + hits.length) % hits.length);
    } else if (e.key === 'Enter') {
      if (hits.length > 0) {
        e.preventDefault();
        commitHit(hits[activeIndex] ?? hits[0]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div className={shell}>
      <div className={card}>
        <div className="flex items-center gap-2.5 px-4 py-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#662793] to-[#411c68] text-[#ffd34b]">
            <SearchIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <input
            id="campus-search-input"
            ref={inputRef}
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search buildings, labs, HoDs…"
            aria-label="Search campus buildings, HoD cabins, labs, and hostels"
            aria-expanded={open && query.trim().length > 0}
            aria-controls="campus-search-results"
            role="combobox"
            aria-autocomplete="list"
            className="min-w-0 flex-1 bg-transparent text-sm font-bold text-[#35144e] placeholder:text-[#b49ab5] focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setHighlightedRoom(null);
                inputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#f3e8ff] text-[#6b2d8f] transition hover:bg-[#ffd9d2]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className="hidden shrink-0 items-center rounded-lg border border-[#35144e]/20 border-b-2 bg-white px-2 py-1 font-mono text-[10px] font-black text-[#6b2d8f] sm:inline-flex">
              Ctrl K
            </kbd>
          )}
        </div>

        {highlightedRoom && !open && (
          <div className="flex items-center justify-between border-t-2 border-dashed border-[#35144e]/12 bg-[#f3e8ff]/70 px-4 py-2 text-xs font-bold text-[#35144e]">
            <span className="truncate">{highlightedRoom}</span>
            <button
              type="button"
              onClick={() => setHighlightedRoom(null)}
              aria-label="Dismiss matched room banner"
              className="ml-2 shrink-0 rounded-full bg-white px-2.5 py-1 text-[10px] font-black text-[#6b2d8f] ring-1 ring-[#35144e]/15 transition hover:bg-[#ffe3d9]"
            >
              Clear
            </button>
          </div>
        )}

        {open && query.trim().length > 0 && (
          <ul
            id="campus-search-results"
            role="listbox"
            className="chrome-anim-up max-h-64 overflow-y-auto border-t-2 border-[#35144e]/10 p-1.5"
          >
            {hits.length === 0 ? (
              <li className="px-3 py-3 text-xs font-bold text-[#96789f]">
                No match for &ldquo;{query}&rdquo; — try a block, lab or hostel name.
              </li>
            ) : (
              hits.map((hit, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={`${hit.building.id}-${hit.matchedRoom ?? 'b'}`}
                    role="option"
                    aria-selected={isActive}
                  >
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => commitHit(hit)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-all ${
                        isActive
                          ? 'bg-gradient-to-r from-[#662793] to-[#411c68] text-white shadow-[0_2px_0_#2a0f45]'
                          : 'text-[#35144e] hover:bg-[#f3e8ff]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        {hit.kind === 'room' ? (
                          <>
                            <div className="truncate text-[13px] font-black">{hit.matchedRoom}</div>
                            <div className={`truncate text-[11px] font-bold ${isActive ? 'text-white/65' : 'text-[#96789f]'}`}>
                              {hit.building.name}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="truncate text-[13px] font-black">{hit.building.name}</div>
                            <div className={`truncate text-[11px] font-bold capitalize ${isActive ? 'text-white/65' : 'text-[#96789f]'}`}>
                              {hit.building.cat} · {hit.building.levels}F
                            </div>
                          </>
                        )}
                      </div>
                      <CornerDownLeft
                        className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-[#ffc94d]' : 'text-[#c3a6cf]'}`}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        )}
      </div>

      {(routeOpen || route) && (
        <div className={`${card} chrome-anim-up p-4 text-xs`}>
          <div className="mb-3 flex items-center justify-between">
            <span className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-[#6b2d8f]">
              <Flag className="h-3.5 w-3.5 text-[#e95e41]" aria-hidden="true" /> Walking directions
            </span>
            <button
              type="button"
              onClick={() => {
                onClearRoute();
                onToggleRouteOpen(false);
              }}
              aria-label="Close walking route planner"
              className="grid h-7 w-7 place-items-center rounded-full bg-[#f3e8ff] text-[#6b2d8f] transition hover:bg-[#ffd9d2]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2">
            <label className="flex items-center gap-2">
              <span className="flex w-14 shrink-0 items-center gap-1 font-black text-[#96789f]">
                <MapPin className="h-3.5 w-3.5 text-[#2fae9c]" aria-hidden="true" /> From
              </span>
              <select
                aria-label="Walking route origin"
                value={routeFromId}
                onChange={(e) => onChangeRouteFrom(e.target.value)}
                className={selectCls}
              >
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2">
              <span className="flex w-14 shrink-0 items-center gap-1 font-black text-[#96789f]">
                <Flag className="h-3.5 w-3.5 text-[#e95e41]" aria-hidden="true" /> To
              </span>
              <select
                aria-label="Walking route destination"
                value={routeToId}
                onChange={(e) => onChangeRouteTo(e.target.value)}
                className={selectCls}
              >
                <option value="">Select destination…</option>
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              disabled={!routeToId}
              onClick={() => {
                if (routeToId) onChangeRouteTo(routeToId);
              }}
              className="mt-1.5 w-full rounded-xl border-2 border-[#35144e] bg-gradient-to-r from-[#662793] to-[#411c68] px-3 py-2.5 text-xs font-black uppercase tracking-wider text-[#ffd34b] shadow-[0_3px_0_#2a0f45] transition hover:-translate-y-px active:translate-y-0.5 active:shadow-none disabled:cursor-not-allowed disabled:opacity-40"
            >
              Create path
            </button>
          </div>

          {route && (
            <div
              id="route-result-status"
              aria-live="polite"
              className="mt-3 rounded-xl bg-[#dff3ec] px-3 py-2.5"
            >
              {route.ok ? (
                <div className="flex items-center justify-between font-black tabular-nums text-[#1e6b57]">
                  <span>{route.distanceM} m · ~{route.minutes} min walk</span>
                  <span className="text-[10px] font-bold text-[#2fae9c]">1.35 m/s pace</span>
                </div>
              ) : (
                <div role="status" className="font-bold text-[#9a5a12]">
                  {route.reason ?? 'No walking route available.'}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
