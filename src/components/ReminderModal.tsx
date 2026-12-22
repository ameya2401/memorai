import React, { useState, useEffect } from 'react';
import { ExternalLink, X, Clock, Globe } from 'lucide-react';
import { formatDistanceToNow, differenceInDays } from 'date-fns';
import type { Website } from '../types';

interface ReminderModalProps {
  website: Website;
  isOpen: boolean;
  onOpenWebsite: () => void;
  onCheckLater: () => void;
  onDismiss: () => void;
}

const ReminderModal: React.FC<ReminderModalProps> = ({
  website,
  isOpen,
  onOpenWebsite,
  onCheckLater,
  onDismiss
}) => {
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isProcessing, onDismiss]);

  if (!isOpen) return null;

  const handleOpenWebsite = async () => {
    setIsProcessing(true);
    await onOpenWebsite();
  };

  const handleCheckLater = async () => {
    setIsProcessing(true);
    await onCheckLater();
  };

  const handleDismiss = async () => {
    setIsProcessing(true);
    await onDismiss();
  };

  const daysAgo = differenceInDays(new Date(), new Date(website.created_at));
  const timeAgo = formatDistanceToNow(new Date(website.created_at), { addSuffix: true });

  const getFaviconUrl = (url: string) => {
    try {
      const domain = new URL(url).hostname;
      return `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    } catch {
      return null;
    }
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget && !isProcessing) {
      handleDismiss();
    }
  };

  const faviconSrc = website.favicon || getFaviconUrl(website.url);

  return (
    <div
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-gutter-md"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reminder-modal-title"
    >
      <div className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant max-w-md w-full">
        <div className="flex items-center justify-between px-gutter-lg py-gutter-md border-b border-light-outline-variant dark:border-dark-outline-variant">
          <div className="flex items-center gap-gutter-sm">
            <Clock className="h-4 w-4 text-light-tertiary dark:text-dark-tertiary" aria-hidden="true" />
            <h2 id="reminder-modal-title" className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
              Recall Reminder
            </h2>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            disabled={isProcessing}
            className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change disabled:opacity-45"
            title="Dismiss reminder permanently"
            aria-label="Dismiss reminder permanently"
          >
            {isProcessing ? (
              <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <X className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="p-gutter-lg space-y-gutter-md">
          <div className="flex items-start gap-gutter-sm">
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

            <div className="flex-1 min-w-0">
              <h3 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface line-clamp-2">
                {website.title}
              </h3>
              <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate mt-0.5">
                {website.url}
              </p>
              {website.description && (
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2 mt-1.5">
                  {website.description}
                </p>
              )}
            </div>
          </div>

          <div className="rounded-md bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container p-gutter-md">
            <p className="font-body text-body-sm tabular-nums">
              <strong className="font-medium">{website.title}</strong> was saved {timeAgo}
              {daysAgo >= 3 && ` (${daysAgo} days ago)`}. Would you like to revisit it?
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-gutter-sm">
            <button
              type="button"
              onClick={handleOpenWebsite}
              disabled={isProcessing}
              className="flex-1 min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90 transition-opacity duration-state-change flex items-center justify-center gap-gutter-xs disabled:opacity-45"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>{isProcessing ? 'Opening...' : 'Open & Mark Read'}</span>
            </button>
            <button
              type="button"
              onClick={handleCheckLater}
              disabled={isProcessing}
              className="flex-1 min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change disabled:opacity-45"
            >
              {isProcessing ? 'Saving...' : 'Snooze 7d'}
            </button>
          </div>

          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center">
            Click close to dismiss reminders for this website.
          </p>
        </div>
      </div>
    </div>
  );
};

export default ReminderModal;
