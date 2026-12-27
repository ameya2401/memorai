import React, { useState, useEffect } from 'react';
import { X, ExternalLink, Globe, Edit2, Save, Calendar, Bell, BellOff, Link2, RefreshCw } from 'lucide-react';
import { formatDistanceToNow, format, differenceInDays } from 'date-fns';
import { supabase } from '../lib/supabase';
import { checkReminderMigration } from '../lib/reminderMigration';
import { enrichWebsiteById } from '../lib/enrichment';
import { findRelatedWebsitesDetailed } from '../lib/recommender';
import { useAuth } from '../contexts/AuthContext';
import toast from 'react-hot-toast';
import type { Website } from '../types';

interface WebsiteDetailsModalProps {
  website: Website;
  isOpen: boolean;
  onClose: () => void;
  onUpdate: () => void;
  categories: string[];
  allWebsites?: Website[];
  onViewRelated?: (website: Website) => void;
}

const formatLabel = (val?: string | null) => {
  if (!val || val === 'unknown') return null;
  return val.replace(/_/g, ' ');
};

const WebsiteDetailsModal: React.FC<WebsiteDetailsModalProps> = ({
  website,
  isOpen,
  onClose,
  onUpdate,
  categories,
  allWebsites = [],
  onViewRelated,
}) => {
  const { user } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isProfiling, setIsProfiling] = useState(false);
  const [reminderMigrationExists, setReminderMigrationExists] = useState(true);

  const [currentWebsite, setCurrentWebsite] = useState(website);

  const [editData, setEditData] = useState({
    title: website.title,
    category: website.category,
    description: website.description || '',
    newCategory: '',
    primary_purpose: website.primary_purpose || '',
    alternatives_to: (website.alternatives_to || []).join(', '),
  });

  useEffect(() => {
    setCurrentWebsite(website);
    setEditData({
      title: website.title,
      category: website.category,
      description: website.description || '',
      newCategory: '',
      primary_purpose: website.primary_purpose || '',
      alternatives_to: (website.alternatives_to || []).join(', '),
    });
    setIsEditing(false);
  }, [website]);

  useEffect(() => {
    if (user) {
      checkReminderMigration(user.id).then(setReminderMigrationExists);
    }
  }, [user]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const getFaviconUrl = (url: string) => {
    try {
      const domain = new URL(url).hostname;
      return `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    } catch {
      return null;
    }
  };

  const handleAnalyzeProfile = async () => {
    if (!user || isProfiling) return;
    setIsProfiling(true);
    try {
      const result = await enrichWebsiteById(currentWebsite.id, true);
      if (result?.website) {
        setCurrentWebsite(result.website);
        setEditData((prev) => ({
          ...prev,
          title: result.website!.title,
          primary_purpose: result.website!.primary_purpose || '',
          alternatives_to: (result.website!.alternatives_to || []).join(', '),
        }));
        toast.success('Website profile updated');
        onUpdate();
      } else if (result?.error) {
        toast.error(result.error);
      } else {
        toast.error('Database migration required before profiling');
      }
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to profile website');
    } finally {
      setIsProfiling(false);
    }
  };

  const handleSave = async () => {
    if (!user) return;

    setIsSaving(true);
    try {
      const finalCategory = editData.category === '__create_new__' ? editData.newCategory.trim() : editData.category;

      if (!finalCategory) {
        toast.error('Category name is required');
        setIsSaving(false);
        return;
      }

      if (editData.category === '__create_new__') {
        const { error: categoryError } = await supabase
          .from('categories')
          .insert({
            name: finalCategory,
            user_id: user.id,
          })
          .select()
          .single();

        if (categoryError && categoryError.code !== '23505') {
          console.error('Error creating category:', categoryError);
        }
      }

      const parsedAlternatives = editData.alternatives_to
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      const baseUpdates = {
        title: editData.title.trim(),
        category: finalCategory,
        description: editData.description.trim() || null,
        updated_at: new Date().toISOString(),
      };

      const extendedUpdates = {
        ...baseUpdates,
        primary_purpose: editData.primary_purpose.trim() || null,
        alternatives_to: parsedAlternatives,
      };

      let updateRes = await supabase
        .from('websites')
        .update(extendedUpdates)
        .eq('id', currentWebsite.id)
        .eq('user_id', user.id);

      if (updateRes.error && updateRes.error.message?.includes('does not exist')) {
        updateRes = await supabase
          .from('websites')
          .update(baseUpdates)
          .eq('id', currentWebsite.id)
          .eq('user_id', user.id);
      }

      if (updateRes.error) throw updateRes.error;

      toast.success('Website updated successfully');

      setCurrentWebsite((prev) => ({
        ...prev,
        title: editData.title.trim(),
        category: finalCategory,
        description: editData.description.trim() || null,
        primary_purpose: editData.primary_purpose.trim() || null,
        alternatives_to: parsedAlternatives,
        updated_at: new Date().toISOString(),
      }));

      setIsEditing(false);
      onUpdate();
    } catch (error: unknown) {
      toast.error('Failed to update website');
      console.error('Error:', error);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setEditData({
      title: currentWebsite.title,
      category: currentWebsite.category,
      description: currentWebsite.description || '',
      newCategory: '',
      primary_purpose: currentWebsite.primary_purpose || '',
      alternatives_to: (currentWebsite.alternatives_to || []).join(', '),
    });
    setIsEditing(false);
  };

  const handleToggleReminders = async () => {
    if (!user) return;

    if (!reminderMigrationExists) {
      toast.error('Reminder feature requires database migration. Please see MIGRATION_INSTRUCTIONS.md');
      return;
    }

    try {
      const newReminderStatus = !currentWebsite.reminder_dismissed;
      const newLastRemindedAt = newReminderStatus ? null : new Date().toISOString();

      setCurrentWebsite((prev) => ({
        ...prev,
        reminder_dismissed: newReminderStatus,
        last_reminded_at: newLastRemindedAt,
      }));

      const { error } = await supabase
        .from('websites')
        .update({
          reminder_dismissed: newReminderStatus,
          last_reminded_at: newLastRemindedAt,
        })
        .eq('id', currentWebsite.id)
        .eq('user_id', user.id)
        .select();

      if (error) {
        setCurrentWebsite((prev) => ({
          ...prev,
          reminder_dismissed: !newReminderStatus,
          last_reminded_at: !newReminderStatus ? null : new Date().toISOString(),
        }));
        toast.error('Failed to update reminder settings');
        throw error;
      }

      toast.success(
        newReminderStatus
          ? 'Reminders disabled for this website'
          : 'Reminders enabled for this website'
      );
      onUpdate();
    } catch (error: unknown) {
      console.error('Error toggling reminders:', error);
    }
  };

  if (!isOpen) return null;

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const faviconSrc = currentWebsite.favicon || getFaviconUrl(currentWebsite.url);
  const resourceTypeLabel = formatLabel(currentWebsite.resource_type);
  const pricingLabel = formatLabel(currentWebsite.pricing_model);
  const hostingLabel = formatLabel(currentWebsite.hosting_type);
  const hasProfileDetails = Boolean(
    currentWebsite.primary_purpose ||
    (currentWebsite.use_cases && currentWebsite.use_cases.length > 0) ||
    (currentWebsite.capabilities && currentWebsite.capabilities.length > 0) ||
    (currentWebsite.alternatives_to && currentWebsite.alternatives_to.length > 0)
  );

  return (
    <div
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-gutter-md"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="website-details-title"
    >
      <div className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant max-w-2xl w-full max-h-[90vh] overflow-y-auto animate-fade-in">
        <div className="flex items-center justify-between px-gutter-lg py-gutter-md border-b border-light-outline-variant dark:border-dark-outline-variant">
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
            <h2 id="website-details-title" className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
              Website Details
            </h2>
          </div>

          <div className="flex items-center gap-gutter-sm shrink-0">
            {!isEditing && (
              <>
                <button
                  type="button"
                  onClick={handleAnalyzeProfile}
                  disabled={isProfiling}
                  className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change flex items-center gap-gutter-xs disabled:opacity-45"
                  title="Analyze website purpose and extract search profile"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isProfiling ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{isProfiling ? 'Profiling...' : hasProfileDetails ? 'Refresh Profile' : 'Profile Site'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change flex items-center gap-gutter-xs"
                  title="Edit website"
                >
                  <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-gutter-lg space-y-gutter-md">
          <div>
            <label htmlFor="detail-title" className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
              Title
            </label>
            {isEditing ? (
              <input
                id="detail-title"
                type="text"
                value={editData.title}
                onChange={(e) => setEditData((prev) => ({ ...prev, title: e.target.value }))}
                className="w-full min-h-[44px] px-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
                placeholder="Website title"
              />
            ) : (
              <p className="font-title text-headline-md text-light-on-surface dark:text-dark-on-surface text-balance">
                {currentWebsite.title}
              </p>
            )}
          </div>

          <div>
            <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
              URL
            </span>
            <div className="flex items-center gap-gutter-sm">
              <a
                href={currentWebsite.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 break-all font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface underline underline-offset-4 transition-colors duration-state-change"
              >
                {currentWebsite.url}
              </a>
              <a
                href={currentWebsite.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change shrink-0"
                title="Open in new tab"
                aria-label="Open in new tab"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>

          <div>
            <label htmlFor="detail-category" className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
              Category
            </label>
            {isEditing ? (
              <div>
                <select
                  id="detail-category"
                  value={editData.category}
                  onChange={(e) => setEditData((prev) => ({ ...prev, category: e.target.value, newCategory: '' }))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
                >
                  <option value="Uncategorized">Uncategorized</option>
                  <option value="Recently Added">Recently Added</option>
                  {categories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                  <option value="__create_new__">+ Create New Category</option>
                </select>
                {editData.category === '__create_new__' && (
                  <input
                    type="text"
                    value={editData.newCategory}
                    onChange={(e) => setEditData((prev) => ({ ...prev, newCategory: e.target.value }))}
                    placeholder="Enter new category name..."
                    aria-label="New category name"
                    className="w-full min-h-[44px] mt-2 px-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
                    autoFocus
                  />
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm">
                  {currentWebsite.category}
                </span>
                {resourceTypeLabel && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize">
                    {resourceTypeLabel}
                  </span>
                )}
                {pricingLabel && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize">
                    {pricingLabel}
                  </span>
                )}
                {hostingLabel && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize">
                    {hostingLabel}
                  </span>
                )}
                {typeof currentWebsite.http_status === 'number' && (
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-sm font-mono text-mono-sm ${
                      currentWebsite.http_status >= 400
                        ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                        : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    HTTP {currentWebsite.http_status}
                  </span>
                )}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="detail-description" className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
              Your Notes
            </label>
            {isEditing ? (
              <textarea
                id="detail-description"
                value={editData.description}
                onChange={(e) => setEditData((prev) => ({ ...prev, description: e.target.value }))}
                rows={3}
                className="w-full px-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
                placeholder="Add personal notes about why you saved this..."
              />
            ) : (
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                {currentWebsite.description || (
                  <span className="italic opacity-80">No personal notes added</span>
                )}
              </p>
            )}
          </div>

          {/* Functional Profile Section */}
          <div className="p-gutter-md rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant space-y-gutter-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Functional Profile (What This Website Does)
              </h3>
              {currentWebsite.enrichment_status && (
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {currentWebsite.enrichment_status}
                </span>
              )}
            </div>

            {isEditing ? (
              <div className="space-y-gutter-sm">
                <div>
                  <label htmlFor="detail-purpose" className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                    Primary Purpose
                  </label>
                  <textarea
                    id="detail-purpose"
                    value={editData.primary_purpose}
                    onChange={(e) => setEditData((prev) => ({ ...prev, primary_purpose: e.target.value }))}
                    rows={2}
                    placeholder="Objective description of what this site does..."
                    className="w-full px-3 py-2 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                </div>
                <div>
                  <label htmlFor="detail-alternatives" className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                    Alternative To (comma-separated)
                  </label>
                  <input
                    id="detail-alternatives"
                    type="text"
                    value={editData.alternatives_to}
                    onChange={(e) => setEditData((prev) => ({ ...prev, alternatives_to: e.target.value }))}
                    placeholder="vercel, heroku, netlify"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                </div>
              </div>
            ) : hasProfileDetails ? (
              <div className="space-y-gutter-sm">
                {currentWebsite.primary_purpose && (
                  <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface text-pretty">
                    {currentWebsite.primary_purpose}
                  </p>
                )}

                {currentWebsite.use_cases && currentWebsite.use_cases.length > 0 && (
                  <div>
                    <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                      Use cases
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {currentWebsite.use_cases.map((u) => (
                        <span
                          key={u}
                          className="px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                        >
                          {u}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {currentWebsite.alternatives_to && currentWebsite.alternatives_to.length > 0 && (
                  <div>
                    <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                      Alternative to
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {currentWebsite.alternatives_to.map((alt) => (
                        <span
                          key={alt}
                          className="px-2 py-0.5 rounded-sm bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container font-mono text-mono-sm"
                        >
                          {alt}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {currentWebsite.tech_stack && currentWebsite.tech_stack.length > 0 && (
                  <div>
                    <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                      Stack &amp; Ecosystem
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {currentWebsite.tech_stack.map((tech) => (
                        <span
                          key={tech}
                          className="px-2 py-0.5 rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Not profiled yet. Click Profile Site above to extract what this website does for specialized search.
              </p>
            )}
          </div>

          <div className="border-t border-light-outline-variant dark:border-dark-outline-variant pt-gutter-md space-y-gutter-md">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              <div className="flex items-center gap-gutter-xs">
                <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Added {formatDistanceToNow(new Date(currentWebsite.created_at), { addSuffix: true })}
                </span>
              </div>
              <div className="sm:text-right">
                {format(new Date(currentWebsite.created_at), 'MMM d, yyyy \'at\' h:mm a')}
              </div>
            </div>

            {reminderMigrationExists && (
              <div className="pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant">
                <div className="flex items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm">
                    {currentWebsite.reminder_dismissed ? (
                      <BellOff className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" aria-hidden="true" />
                    ) : (
                      <Bell className="h-4 w-4 text-light-tertiary dark:text-dark-tertiary shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      {currentWebsite.reminder_dismissed ? 'Reminders Disabled' : 'Reminders Enabled'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleReminders}
                    className={`min-h-[36px] px-gutter-md py-1 rounded-full font-label text-label-sm transition-colors duration-state-change ${
                      currentWebsite.reminder_dismissed
                        ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container hover:border hover:border-light-outline'
                        : 'bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container hover:opacity-90'
                    }`}
                  >
                    {currentWebsite.reminder_dismissed ? 'Enable Reminders' : 'Disable Reminders'}
                  </button>
                </div>
                {!currentWebsite.reminder_dismissed && (
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1.5 tabular-nums">
                    {differenceInDays(new Date(), new Date(currentWebsite.created_at)) >= 3
                      ? 'This website is eligible for Today\'s Recall reminders.'
                      : `Reminders will start in ${3 - differenceInDays(new Date(), new Date(currentWebsite.created_at))} day(s).`}
                  </p>
                )}
              </div>
            )}
          </div>

          {isEditing && (
            <div className="flex items-center justify-end gap-gutter-sm pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant">
              <button
                type="button"
                onClick={handleCancel}
                disabled={isSaving}
                className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving || !editData.title.trim() || (editData.category === '__create_new__' && !editData.newCategory.trim())}
                className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90 transition-opacity duration-state-change disabled:opacity-45 flex items-center gap-gutter-xs"
              >
                {isSaving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Changes</span>
                  </>
                )}
              </button>
            </div>
          )}

          {!isEditing && allWebsites.length > 1 && (() => {
            const relatedResults = findRelatedWebsitesDetailed(currentWebsite, allWebsites, 4);
            if (relatedResults.length === 0) return null;

            return (
              <div className="pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant">
                <div className="flex items-center gap-gutter-xs mb-gutter-sm">
                  <Link2 className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                  <h3 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                    Related in archive
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                  {relatedResults.map(({ website: relatedSite, reasons }) => (
                    <button
                      type="button"
                      key={relatedSite.id}
                      onClick={() => onViewRelated?.(relatedSite)}
                      className="text-left p-gutter-md rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
                    >
                      <div className="flex items-start gap-gutter-sm">
                        <div className="shrink-0 mt-0.5">
                          {relatedSite.favicon ? (
                            <img src={relatedSite.favicon} alt="" className="w-4 h-4 rounded-sm" />
                          ) : (
                            <Globe className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
                            {relatedSite.title}
                          </p>
                          <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate mt-0.5">
                            {reasons[0] || relatedSite.category}
                          </p>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};

export default WebsiteDetailsModal;
