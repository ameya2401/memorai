import React, { useState } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import { ExternalLink, Trash2, Globe, Copy, Star, ThumbsUp, ThumbsDown, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import type { SearchMatch, Website } from '../types';

interface WebsiteCardProps {
  website: Website;
  viewMode: 'grid' | 'list' | 'graph';
  onDelete: (id: string) => void;
  onView: (website: Website) => void;
  onTogglePin: (website: Website) => void;
  matchInfo?: SearchMatch;
  onResultClick?: (websiteId: string) => void;
  onFeedback?: (websiteId: string, score: 1 | -1) => void;
}

const formatDisplayDomain = (rawUrl: string): string => {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '');
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length > 0 && (host === 'github.com' || host === 'docs.google.com')) {
      return `${host}/${segments[0]}`;
    }
    return host;
  } catch {
    return rawUrl;
  }
};

const formatCompactRelativeTime = (isoDate: string): string => {
  try {
    const raw = formatDistanceToNowStrict(new Date(isoDate));
    return raw
      .replace(/ seconds?/, 's')
      .replace(/ minutes?/, 'm')
      .replace(/ hours?/, 'h')
      .replace(/ days?/, 'd')
      .replace(/ months?/, 'mo')
      .replace(/ years?/, 'y') + ' ago';
  } catch {
    return '';
  }
};

const FIT_TIER_LABELS: Record<string, { label: string; className: string }> = {
  exact_match: {
    label: 'Exact Match',
    className: 'bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container',
  },
  strong_alternative: {
    label: 'Strong Match',
    className: 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary',
  },
  partial_fit: {
    label: 'Closest Fit',
    className: 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container',
  },
};

const PRICING_BADGES: Record<string, string> = {
  open_source: 'Open Source',
  free: 'Free',
  freemium: 'Freemium',
  paid: 'Paid',
  one_time: 'One-time',
};

const GitHubMark: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
  </svg>
);

const WebsiteCard: React.FC<WebsiteCardProps> = ({
  website,
  viewMode,
  onDelete,
  onView,
  onTogglePin,
  matchInfo,
  onResultClick,
  onFeedback,
}) => {
  const [faviconFailed, setFaviconFailed] = useState(false);
  const [givenFeedback, setGivenFeedback] = useState<1 | -1 | null>(null);

  const handleDelete = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (confirm('Are you sure you want to delete this website?')) {
      onDelete(website.id);
    }
  };

  const handleView = () => {
    onResultClick?.(website.id);
    onView(website);
  };

  const handleLinkClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onResultClick?.(website.id);
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(website.url);
      toast.success('URL copied to clipboard');
    } catch {
      toast.error('Failed to copy URL');
    }
  };

  const handleTogglePin = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onTogglePin(website);
  };

  const handleFeedbackClick = (e: React.MouseEvent, score: 1 | -1) => {
    e.preventDefault();
    e.stopPropagation();
    setGivenFeedback(score);
    onFeedback?.(website.id, score);
    toast.success(score === 1 ? 'Marked as helpful match' : 'Feedback saved');
  };

  const getFaviconUrl = (url: string) => {
    try {
      const domain = new URL(url).hostname;
      return `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    } catch {
      return null;
    }
  };

  const displayDomain = formatDisplayDomain(website.url);
  const relativeTime = formatCompactRelativeTime(website.created_at);
  const isGithub = displayDomain.startsWith('github.com');
  const faviconUrl = !faviconFailed ? (website.favicon || getFaviconUrl(website.url)) : null;
  const summaryText = website.description || website.primary_purpose || '';
  const pricingLabel = website.pricing_model ? PRICING_BADGES[website.pricing_model] : null;
  const isBrokenLink = typeof website.http_status === 'number' && website.http_status >= 400;
  const isProfiling = website.enrichment_status === 'processing';
  const fitBadge = matchInfo ? FIT_TIER_LABELS[matchInfo.fitTier] || FIT_TIER_LABELS.strong_alternative : null;

  const renderBrandMark = () => {
    if (isGithub) {
      return <GitHubMark className="w-5 h-5" />;
    }
    if (faviconUrl) {
      return (
        <img
          src={faviconUrl}
          alt=""
          className="w-5 h-5 rounded-sm object-contain"
          onError={() => setFaviconFailed(true)}
        />
      );
    }
    return <Globe className="h-[18px] w-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />;
  };

  if (viewMode === 'list') {
    return (
      <article
        onClick={handleView}
        className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-outline dark:hover:border-dark-outline hover:bg-light-surface-container-high/50 dark:hover:bg-dark-surface-container-high/40 transition-colors duration-state-change ease-state-change p-gutter-md cursor-pointer group"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-sm">
          <div className="flex items-start md:items-center gap-gutter-sm flex-1 min-w-0">
            <div className="w-9 h-9 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high flex items-center justify-center shrink-0 text-light-on-surface dark:text-dark-on-surface">
              {renderBrandMark()}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleView();
                  }}
                  className="text-left font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate hover:underline"
                >
                  {website.title}
                </button>
                {fitBadge && (
                  <span className={`px-2 py-0.5 rounded-full font-label text-label-sm shrink-0 ${fitBadge.className}`}>
                    {fitBadge.label}
                  </span>
                )}
              </div>
              <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {displayDomain}
              </p>
              {matchInfo?.whyItMatches ? (
                <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface mt-1 line-clamp-1">
                  {matchInfo.whyItMatches}
                </p>
              ) : summaryText ? (
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 line-clamp-1">
                  {summaryText}
                </p>
              ) : null}
              {matchInfo?.caveat && (
                <p className="font-body text-body-sm text-light-tertiary dark:text-dark-tertiary mt-0.5">
                  Note: {matchInfo.caveat}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between md:justify-end gap-gutter-sm shrink-0">
            <div className="flex items-center gap-gutter-sm">
              {pricingLabel && (
                <span className="px-2 py-0.5 rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-mono-sm">
                  {pricingLabel}
                </span>
              )}
              <span className="px-gutter-sm py-gutter-xs rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm">
                {website.category}
              </span>
              {website.is_pinned && (
                <Star className="w-4 h-4 text-light-tertiary dark:text-dark-tertiary fill-current" aria-label="Starred" />
              )}
              <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums whitespace-nowrap">
                {relativeTime}
              </span>
            </div>

            <div className="flex items-center gap-1">
              {matchInfo && onFeedback && (
                <>
                  <button
                    type="button"
                    onClick={(e) => handleFeedbackClick(e, 1)}
                    aria-label="Relevant result"
                    title="Relevant match"
                    className={`inline-flex items-center justify-center w-9 h-9 rounded-md transition-colors duration-state-change ${
                      givenFeedback === 1
                        ? 'text-light-tertiary dark:text-dark-tertiary bg-light-tertiary-container/40 dark:bg-dark-tertiary-container/40'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleFeedbackClick(e, -1)}
                    aria-label="Not relevant"
                    title="Not what I meant"
                    className={`inline-flex items-center justify-center w-9 h-9 rounded-md transition-colors duration-state-change ${
                      givenFeedback === -1
                        ? 'text-light-error dark:text-dark-error bg-light-error-container/40 dark:bg-dark-error-container/40'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                    }`}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
                title="Copy URL"
                aria-label={`Copy URL for ${website.title}`}
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
              </button>
              <a
                href={website.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleLinkClick}
                className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
                title="Open website"
                aria-label={`Open ${website.title} in new tab`}
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={handleTogglePin}
                className={`inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md transition-colors duration-state-change hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high ${
                  website.is_pinned
                    ? 'text-light-tertiary dark:text-dark-tertiary'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-tertiary dark:hover:text-dark-tertiary'
                }`}
                title={website.is_pinned ? 'Unstar website' : 'Star website'}
                aria-label={website.is_pinned ? `Unstar ${website.title}` : `Star ${website.title}`}
              >
                <Star className={`h-4 w-4 ${website.is_pinned ? 'fill-current' : ''}`} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-error-container/50 dark:hover:bg-dark-error-container/40 transition-colors duration-state-change"
                title="Delete website"
                aria-label={`Delete ${website.title}`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      onClick={handleView}
      className="h-full rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-gutter-md hover:border-light-outline dark:hover:border-dark-outline hover:bg-light-surface-container-high/40 dark:hover:bg-dark-surface-container-high/40 transition-colors duration-state-change ease-state-change cursor-pointer group"
    >
      <div className="space-y-gutter-sm">
        <div className="flex items-start gap-gutter-sm">
          <div className="w-9 h-9 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high flex items-center justify-center shrink-0 text-light-on-surface dark:text-dark-on-surface">
            {renderBrandMark()}
          </div>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleView();
              }}
              className="text-left w-full font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate hover:underline"
              title={website.title}
            >
              {website.title}
            </button>
            <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {displayDomain}
            </p>
          </div>

          <div className="flex items-center gap-0.5 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-state-change">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
              title="Copy URL"
              aria-label={`Copy URL for ${website.title}`}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <a
              href={website.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleLinkClick}
              className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
              title="Open website"
              aria-label={`Open ${website.title} in new tab`}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={handleDelete}
              className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-error-container/50 dark:hover:bg-dark-error-container/40"
              title="Delete website"
              aria-label={`Delete ${website.title}`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {matchInfo ? (
          <div className="p-gutter-sm rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className={`px-2 py-0.5 rounded-full font-label text-label-sm ${fitBadge?.className || ''}`}>
                {fitBadge?.label}
              </span>
              {onFeedback && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => handleFeedbackClick(e, 1)}
                    aria-label="Relevant result"
                    title="Relevant match"
                    className={`inline-flex items-center justify-center w-7 h-7 rounded-sm transition-colors duration-state-change ${
                      givenFeedback === 1
                        ? 'text-light-tertiary dark:text-dark-tertiary'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleFeedbackClick(e, -1)}
                    aria-label="Not relevant"
                    title="Not what I meant"
                    className={`inline-flex items-center justify-center w-7 h-7 rounded-sm transition-colors duration-state-change ${
                      givenFeedback === -1
                        ? 'text-light-error dark:text-dark-error'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                    }`}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
            {matchInfo.whyItMatches && (
              <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface text-pretty line-clamp-2">
                {matchInfo.whyItMatches}
              </p>
            )}
            {matchInfo.caveat && (
              <p className="font-body text-body-sm text-light-tertiary dark:text-dark-tertiary text-pretty">
                Note: {matchInfo.caveat}
              </p>
            )}
          </div>
        ) : summaryText ? (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2 text-pretty">
            {summaryText}
          </p>
        ) : null}

        {isBrokenLink && (
          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-mono text-mono-sm">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            <span>HTTP {website.http_status}</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-gutter-sm py-gutter-xs rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm truncate">
            {website.category}
          </span>
          {pricingLabel && (
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-mono-sm shrink-0">
              {pricingLabel}
            </span>
          )}
          {isProfiling && (
            <span className="font-mono text-mono-sm text-light-tertiary dark:text-dark-tertiary shrink-0">
              Profiling...
            </span>
          )}
        </div>

        <div className="flex items-center gap-gutter-xs shrink-0">
          <button
            type="button"
            onClick={handleTogglePin}
            className={`inline-flex items-center justify-center w-8 h-8 rounded-sm transition-colors duration-state-change ${
              website.is_pinned
                ? 'text-light-tertiary dark:text-dark-tertiary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 hover:text-light-tertiary dark:hover:text-dark-tertiary'
            }`}
            title={website.is_pinned ? 'Unstar website' : 'Star website'}
            aria-label={website.is_pinned ? `Unstar ${website.title}` : `Star ${website.title}`}
          >
            <Star className={`h-4 w-4 ${website.is_pinned ? 'fill-current' : ''}`} aria-hidden="true" />
          </button>
          <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            {relativeTime}
          </span>
        </div>
      </div>
    </article>
  );
};

export default WebsiteCard;
