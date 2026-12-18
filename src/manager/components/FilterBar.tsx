import {
  CheckSquare,
  Code2,
  Image as ImageIcon,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { countActiveFilters } from '../../search/filterEngine';
import type {
  DatePreset,
  FilterState,
  LengthFilter,
  PinnedFilter,
  SortDirection,
  SortField,
} from '../../types/chat';

interface GemOption {
  id: string;
  name: string;
  count: number;
}

interface FilterBarProps {
  filter: FilterState;
  gems: GemOption[];
  selectedCount: number;
  onChangeFilter: (patch: Partial<FilterState>) => void;
  onResetFilters: () => void;
}

const SORT_OPTIONS: Array<{ value: string; label: string; field: SortField; dir: SortDirection }> = [
  { value: 'updatedAt:desc', label: 'Newest first', field: 'updatedAt', dir: 'desc' },
  { value: 'updatedAt:asc', label: 'Oldest first', field: 'updatedAt', dir: 'asc' },
  { value: 'title:asc', label: 'Title A–Z', field: 'title', dir: 'asc' },
  { value: 'title:desc', label: 'Title Z–A', field: 'title', dir: 'desc' },
  { value: 'turnCount:desc', label: 'Most turns', field: 'turnCount', dir: 'desc' },
  { value: 'turnCount:asc', label: 'Fewest turns', field: 'turnCount', dir: 'asc' },
  { value: 'wordCount:desc', label: 'Longest chats', field: 'wordCount', dir: 'desc' },
  { value: 'wordCount:asc', label: 'Shortest chats', field: 'wordCount', dir: 'asc' },
];

export function FilterBar({
  filter,
  gems,
  selectedCount,
  onChangeFilter,
  onResetFilters,
}: FilterBarProps) {
  const activeFilterCount = countActiveFilters(filter);
  const currentSortKey = `${filter.sortField}:${filter.sortDirection}`;

  return (
    <section className="filter-bar" aria-label="Chat filters">
      <select
        className="filter-select"
        aria-label="Date range"
        value={filter.datePreset}
        onChange={(e) => onChangeFilter({ datePreset: e.target.value as DatePreset })}
      >
        <option value="all">Any date</option>
        <option value="7d">Last 7 days</option>
        <option value="30d">Last 30 days</option>
        <option value="90d">Last 90 days</option>
        <option value="365d">Last year</option>
        <option value="custom">Custom range…</option>
      </select>

      {filter.datePreset === 'custom' && (
        <>
          <input
            type="date"
            className="filter-date"
            aria-label="From date"
            value={filter.dateFrom}
            onChange={(e) => onChangeFilter({ dateFrom: e.target.value })}
          />
          <span className="bulk-meta">to</span>
          <input
            type="date"
            className="filter-date"
            aria-label="To date"
            value={filter.dateTo}
            onChange={(e) => onChangeFilter({ dateTo: e.target.value })}
          />
        </>
      )}

      <select
        className="filter-select"
        aria-label="Pinned filter"
        value={filter.pinned}
        onChange={(e) => onChangeFilter({ pinned: e.target.value as PinnedFilter })}
      >
        <option value="all">All pin states</option>
        <option value="pinned">Pinned only</option>
        <option value="unpinned">Unpinned only</option>
      </select>

      <select
        className="filter-select"
        aria-label="Conversation length"
        value={filter.length}
        onChange={(e) => onChangeFilter({ length: e.target.value as LengthFilter })}
      >
        <option value="all">Any length</option>
        <option value="single">1 turn (throwaway)</option>
        <option value="short">2–4 turns</option>
        <option value="medium">5–15 turns</option>
        <option value="long">16+ turns</option>
      </select>

      <button
        type="button"
        className={`chip ${filter.hasCode ? 'active' : ''}`}
        aria-pressed={filter.hasCode}
        onClick={() => onChangeFilter({ hasCode: !filter.hasCode })}
      >
        <Code2 size={13} aria-hidden="true" />
        Code
      </button>

      <button
        type="button"
        className={`chip ${filter.hasAttachments ? 'active' : ''}`}
        aria-pressed={filter.hasAttachments}
        onClick={() => onChangeFilter({ hasAttachments: !filter.hasAttachments })}
      >
        <ImageIcon size={13} aria-hidden="true" />
        Images
      </button>

      <button
        type="button"
        className={`chip ${filter.usesGem ? 'active' : ''}`}
        aria-pressed={filter.usesGem}
        onClick={() =>
          onChangeFilter({
            usesGem: !filter.usesGem,
            gemId: filter.usesGem ? '' : filter.gemId,
          })
        }
      >
        <Sparkles size={13} aria-hidden="true" />
        Gem
      </button>

      {gems.length > 0 && (
        <select
          className="filter-select"
          aria-label="Filter by specific Gem"
          value={filter.gemId}
          onChange={(e) =>
            onChangeFilter({
              gemId: e.target.value,
              usesGem: e.target.value ? true : filter.usesGem,
            })
          }
        >
          <option value="">All Gems</option>
          {gems.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} ({g.count})
            </option>
          ))}
        </select>
      )}

      {(selectedCount > 0 || filter.selectedOnly) && (
        <button
          type="button"
          className={`chip ${filter.selectedOnly ? 'active' : ''}`}
          aria-pressed={filter.selectedOnly}
          onClick={() => onChangeFilter({ selectedOnly: !filter.selectedOnly })}
        >
          <CheckSquare size={13} aria-hidden="true" />
          Selected ({selectedCount})
        </button>
      )}

      {activeFilterCount > 0 && (
        <button
          type="button"
          className="btn btn-sm"
          onClick={onResetFilters}
          title="Reset all active filters"
        >
          <RotateCcw size={13} />
          Reset
        </button>
      )}

      <div className="filter-spacer" />

      <select
        className="filter-select"
        aria-label="Sort chats"
        value={currentSortKey}
        onChange={(e) => {
          const found = SORT_OPTIONS.find((o) => o.value === e.target.value);
          if (found) {
            onChangeFilter({ sortField: found.field, sortDirection: found.dir });
          }
        }}
      >
        {SORT_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            Sort: {opt.label}
          </option>
        ))}
      </select>
    </section>
  );
}
