import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { normalizeClientUrl } from '../lib/url';
import { useAuth } from '../contexts/AuthContext';
import { X, Plus, Globe, Tag, FileText, Link as LinkIcon } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Website } from '../types';

interface AddWebsiteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (createdWebsite?: Website) => void;
  categories: string[];
  initialUrl?: string;
  existingWebsites?: Website[];
}

const AddWebsiteModal: React.FC<AddWebsiteModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  categories,
  initialUrl = '',
  existingWebsites = [],
}) => {
  const { user } = useAuth();
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (initialUrl) {
        setUrl(initialUrl);
      }
      if (categories.length > 0) {
        setCategory(categories[0]);
      } else {
        setCategory('Recently Added');
      }
    }
  }, [isOpen, categories, initialUrl]);

  const handleClose = () => {
    setUrl('');
    setTitle('');
    setCategory('');
    setNewCategory('');
    setDescription('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const norm = normalizeClientUrl(url);
    if (!norm.valid) {
      toast.error(norm.error || 'Enter a valid URL');
      return;
    }

    const duplicate = existingWebsites.find((w) => {
      if (w.canonical_url && w.canonical_url === norm.canonicalUrl) return true;
      const wNorm = normalizeClientUrl(w.url);
      return wNorm.valid && wNorm.canonicalUrl === norm.canonicalUrl;
    });
    if (duplicate) {
      toast(`Already saved as "${duplicate.title}"`);
      return;
    }

    setLoading(true);

    try {
      let finalCategory = category;

      if (category === '__create_new__') {
        const trimmedNewCategory = newCategory.trim();
        if (!trimmedNewCategory) {
          toast.error('Please enter a category name');
          setLoading(false);
          return;
        }
        finalCategory = trimmedNewCategory;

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

      const basePayload = {
        url: norm.url,
        title: title.trim() || norm.domain,
        category: finalCategory,
        description: description.trim() || null,
        user_id: user.id,
        favicon: `https://www.google.com/s2/favicons?domain=${norm.domain}&sz=32`,
      };

      const extendedPayload = {
        ...basePayload,
        canonical_url: norm.canonicalUrl,
        domain: norm.domain,
        enrichment_status: 'pending',
      };

      let insertRes = await supabase.from('websites').insert(extendedPayload).select().single();
      if (insertRes.error && insertRes.error.message?.includes('does not exist')) {
        insertRes = await supabase.from('websites').insert(basePayload).select().single();
      }

      if (insertRes.error) throw insertRes.error;

      toast.success('Website saved');
      const created = insertRes.data as Website | undefined;
      handleClose();
      onSuccess(created);
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to save website';
      toast.error(errorMessage);
      console.error('Error:', error);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      handleClose();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/70 flex items-center justify-center p-gutter-md z-50"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-website-modal-title"
    >
      <div className="w-full max-w-md rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant animate-fade-in">
        <div className="flex items-center justify-between px-gutter-lg py-gutter-md border-b border-light-outline-variant dark:border-dark-outline-variant">
          <h2 id="add-website-modal-title" className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface flex items-center gap-gutter-sm">
            <Plus className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
            Save Website
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-gutter-lg space-y-gutter-md">
          <div>
            <label htmlFor="add-url" className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface mb-1.5">
              URL *
            </label>
            <div className="relative">
              <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
              <input
                id="add-url"
                type="text"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
                placeholder="https://example.com"
                className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
              />
            </div>
          </div>

          <div>
            <label htmlFor="add-title" className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface mb-1.5">
              Title
            </label>
            <div className="relative">
              <Globe className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
              <input
                id="add-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Auto-filled on profile if blank"
                className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
              />
            </div>
          </div>

          <div>
            <label htmlFor="add-category" className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface mb-1.5">
              Category
            </label>
            <div className="relative">
              <Tag className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
              <select
                id="add-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  if (e.target.value !== '__create_new__') {
                    setNewCategory('');
                  }
                }}
                className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
              >
                <option value="Uncategorized">Uncategorized</option>
                <option value="Recently Added">Recently Added</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="__create_new__">+ Create New Category</option>
              </select>
            </div>
            {category === '__create_new__' && (
              <div className="mt-2">
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="Enter new category name..."
                  aria-label="New category name"
                  className="w-full min-h-[44px] px-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
                  autoFocus
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="add-description" className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface mb-1.5">
              Your Notes
            </label>
            <div className="relative">
              <FileText className="absolute left-3 top-3 h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
              <textarea
                id="add-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional personal note about why you saved this..."
                rows={3}
                className="w-full pl-10 pr-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary resize-none transition-colors duration-state-change"
              />
            </div>
          </div>

          <div className="flex gap-gutter-sm pt-gutter-sm">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-lg hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !url.trim() || (category === '__create_new__' && !newCategory.trim())}
              className="flex-1 min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {loading ? 'Saving...' : 'Save Website'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AddWebsiteModal;
