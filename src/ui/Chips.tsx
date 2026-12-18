import { GraduationCap, Landmark, BedDouble, Coffee, Trophy, LayoutGrid } from 'lucide-react';
import type { BuildingCategory } from '../types';

interface ChipsProps {
  activeCategory: BuildingCategory | 'all';
  onSelectCategory: (cat: BuildingCategory | 'all') => void;
  onQuickJump?: (buildingId: string, routeFromGate?: boolean) => void;
}

const CATEGORY_CHIPS: { id: BuildingCategory | 'all'; label: string; Icon: typeof LayoutGrid }[] = [
  { id: 'all', label: 'All', Icon: LayoutGrid },
  { id: 'academic', label: 'Academic', Icon: GraduationCap },
  { id: 'admin', label: 'Admin', Icon: Landmark },
  { id: 'hostel', label: 'Hostels', Icon: BedDouble },
  { id: 'service', label: 'Cafes', Icon: Coffee },
  { id: 'sports', label: 'Sports', Icon: Trophy },
];

export function Chips({ activeCategory, onSelectCategory }: ChipsProps) {
  return (
    <div
      role="group"
      aria-label="Filter buildings by category"
      className="no-scrollbar pointer-events-auto flex w-full sm:w-auto items-center gap-1 overflow-x-auto rounded-full border-2 border-[#35144e] bg-[#fffaf0]/95 p-1 shadow-[0_4px_0_#35144e,0_10px_24px_rgba(34,16,51,0.25)] backdrop-blur"
    >
      {CATEGORY_CHIPS.map((chip) => {
        const active = activeCategory === chip.id;
        const Icon = chip.Icon;
        return (
          <button
            key={chip.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelectCategory(chip.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-black transition-all ${
              active
                ? 'bg-gradient-to-r from-[#662793] to-[#411c68] text-[#ffd34b] shadow-[0_2px_0_#2a0f45]'
                : 'text-[#5b4468] hover:bg-[#f3e8ff] hover:text-[#35144e]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {chip.label}
          </button>
        );
      })}
    </div>
  );
}
