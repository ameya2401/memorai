import React, { forwardRef } from 'react';
import { Search, Sparkles, X } from 'lucide-react';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onSearch?: () => void;
  isSearchingAI?: boolean;
  placeholder?: string;
  suggestion?: string | null;
  onSuggestionClick?: (suggestion: string) => void;
  isAIModeEnabled?: boolean;
  onAIModeToggle?: () => void;
}

const SearchBar = forwardRef<HTMLInputElement, SearchBarProps>(({
  value,
  onChange,
  onSearch,
  isSearchingAI = false,
  placeholder = 'Filter or ask AI...',
  suggestion,
  onSuggestionClick,
  isAIModeEnabled = false,
  onAIModeToggle,
}, ref) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onSearch?.();
    } else if (e.key === 'Escape' && value) {
      e.preventDefault();
      onChange('');
    }
  };

  const handleSuggestionClick = () => {
    if (suggestion && onSuggestionClick) {
      onSuggestionClick(suggestion);
    }
  };

  return (
    <div className="relative w-full">
      <div
        role="search"
        className={`w-full min-h-[44px] flex items-center gap-gutter-sm px-gutter-md py-1.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border transition-colors duration-state-change ease-state-change focus-within:ring-1 focus-within:ring-light-primary dark:focus-within:ring-dark-primary ${
          isAIModeEnabled
            ? 'border-light-primary dark:border-dark-primary'
            : 'border-light-outline-variant dark:border-dark-outline-variant focus-within:border-light-primary dark:focus-within:border-dark-primary'
        }`}
      >
        <div className="flex items-center justify-center shrink-0 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {isSearchingAI ? (
            <div className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent" />
          ) : (
            <Search className="h-4 w-4" aria-hidden="true" />
          )}
        </div>

        <input
          ref={ref}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          aria-label="Filter library or ask AI"
          placeholder={isAIModeEnabled ? 'Ask by intent (press Enter)...' : placeholder}
          className="flex-1 min-w-0 bg-transparent border-0 p-0 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:outline-none focus-visible:outline-none"
        />

        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            className="inline-flex items-center justify-center w-8 h-8 rounded-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change shrink-0"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}

        {!value && (
          <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            ⌘K
          </span>
        )}

        {isAIModeEnabled && value.trim() && (
          <button
            type="button"
            onClick={() => onSearch?.()}
            disabled={isSearchingAI}
            className="inline-flex items-center px-2.5 py-1 rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:opacity-90 transition-opacity duration-state-change shrink-0 disabled:opacity-45"
          >
            {isSearchingAI ? 'Searching...' : 'Ask'}
          </button>
        )}

        {onAIModeToggle && (
          <button
            type="button"
            onClick={onAIModeToggle}
            aria-pressed={isAIModeEnabled}
            aria-label={isAIModeEnabled ? 'Disable AI semantic search' : 'Enable AI semantic search'}
            title={isAIModeEnabled ? 'AI Semantic Search active (press Enter to query)' : 'Switch to AI Semantic Search'}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-label text-label-sm transition-colors duration-state-change shrink-0 ${
              isAIModeEnabled
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container hover:border-light-outline'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>AI Semantic</span>
          </button>
        )}
      </div>

      {suggestion && value && !isAIModeEnabled && (
        <div
          role="status"
          className="mt-2 px-gutter-md py-gutter-xs rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center gap-gutter-xs font-body text-body-sm"
        >
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Did you mean:
          </span>
          <button
            type="button"
            onClick={handleSuggestionClick}
            className="font-medium text-light-tertiary dark:text-dark-tertiary hover:underline"
          >
            {suggestion}
          </button>
        </div>
      )}
    </div>
  );
});

SearchBar.displayName = 'SearchBar';

export default SearchBar;
