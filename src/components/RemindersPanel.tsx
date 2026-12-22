import React from 'react';
import { formatDistanceToNow } from 'date-fns';
import { ExternalLink, Clock, Globe, BellOff, Eye, ArrowLeft } from 'lucide-react';
import type { Website } from '../types';

interface RemindersPanelProps {
  websites: Website[];
  onOpenWebsite: (website: Website) => void;
  onCheckLater: (website: Website) => void;
  onDismissReminder: (website: Website) => void;
  onViewDetails: (website: Website) => void;
  onBackToLibrary?: () => void;
}

const RemindersPanel: React.FC<RemindersPanelProps> = ({
  websites,
  onOpenWebsite,
  onCheckLater,
  onDismissReminder,
  onViewDetails,
  onBackToLibrary,
}) => {
  const getFaviconUrl = (url: string) => {
    try {
      const domain = new URL(url).hostname;
      return `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    } catch {
      return null;
    }
  };

  const getDomain = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  };

  if (websites.length === 0) {
    return (
      <div className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl text-center">
        <div className="w-14 h-14 rounded-md bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container flex items-center justify-center mx-auto mb-gutter-md">
          <Clock className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mb-1">
          All caught up
        </h2>
        <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-gutter-lg">
          No pending reminders at the moment. Saved links resurface here after 3 days.
        </p>
        {onBackToLibrary && (
          <button
            type="button"
            onClick={onBackToLibrary}
            className="inline-flex items-center gap-gutter-xs min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90 transition-opacity duration-state-change"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Digest</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-gutter-md">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <div className="flex items-center gap-gutter-sm">
            <h2 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              All Recall Reminders
            </h2>
            <span className="px-gutter-sm py-gutter-xs rounded-full bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container font-mono text-mono-sm tabular-nums">
              {websites.length} due
            </span>
          </div>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            {websites.length} saved resource{websites.length !== 1 ? 's' : ''} ready for review
          </p>
        </div>

        {onBackToLibrary && (
          <button
            type="button"
            onClick={onBackToLibrary}
            className="inline-flex items-center gap-gutter-xs min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Digest</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
        {websites.map((website) => {
          const faviconSrc = website.favicon || getFaviconUrl(website.url);
          return (
            <article
              key={website.id}
              className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
            >
              <div className="space-y-gutter-sm">
                <div className="flex items-start justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <div className="w-9 h-9 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high flex items-center justify-center shrink-0">
                      {faviconSrc ? (
                        <img
                          src={faviconSrc}
                          alt=""
                          className="w-5 h-5 rounded-sm"
                          onError={(e) => {
                            const target = e.target as HTMLImageElement;
                            target.style.display = 'none';
                          }}
                        />
                      ) : (
                        <Globe className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="block font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                        {getDomain(website.url)}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 mt-1 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm">
                        {website.category}
                      </span>
                    </div>
                  </div>
                  <span className="px-gutter-sm py-gutter-xs rounded-full bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container font-label text-label-sm shrink-0 tabular-nums">
                    {formatDistanceToNow(new Date(website.created_at), { addSuffix: true })}
                  </span>
                </div>

                <h3 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface text-balance">
                  {website.title}
                </h3>

                {website.description && (
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2 text-pretty">
                    {website.description}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant dark:border-dark-outline-variant">
                <button
                  type="button"
                  onClick={() => onOpenWebsite(website)}
                  className="flex-1 min-w-[140px] min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 transition-opacity duration-state-change flex items-center justify-center gap-gutter-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open &amp; Mark Read</span>
                </button>

                <button
                  type="button"
                  onClick={() => onCheckLater(website)}
                  className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change flex items-center justify-center gap-gutter-xs"
                >
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Snooze 7d</span>
                </button>

                <button
                  type="button"
                  onClick={() => onViewDetails(website)}
                  className="min-h-[44px] sm:min-h-[36px] px-gutter-sm py-1.5 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface font-label text-label-sm flex items-center justify-center gap-gutter-xs"
                  title="Inspect details"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Details</span>
                </button>

                <button
                  type="button"
                  onClick={() => onDismissReminder(website)}
                  className="min-h-[44px] sm:min-h-[36px] px-gutter-sm py-1.5 rounded-md text-light-error dark:text-dark-error hover:bg-light-error-container/50 dark:hover:bg-dark-error-container/40 font-label text-label-sm flex items-center justify-center gap-gutter-xs"
                  title="Dismiss reminder permanently"
                >
                  <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dismiss</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

export default RemindersPanel;
