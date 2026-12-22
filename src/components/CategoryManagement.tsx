import React, { useState, useEffect } from 'react';
import { Plus, Trash2, X, AlertTriangle } from 'lucide-react';
import type { Category } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

interface CategoryManagementProps {
  categories: Category[];
  onCategoryChange: () => void;
}

interface DeleteConfirmationProps {
  category: Category;
  onConfirm: () => void;
  onCancel: () => void;
  isDeleting: boolean;
}

const DeleteConfirmation: React.FC<DeleteConfirmationProps> = ({
  category,
  onConfirm,
  onCancel,
  isDeleting
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-[60] p-gutter-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-category-title"
    >
      <div className="rounded-lg p-gutter-lg max-w-md w-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex items-center gap-gutter-sm mb-gutter-md">
          <div className="p-2 rounded-md bg-light-error-container dark:bg-dark-error-container">
            <AlertTriangle className="h-4 w-4 text-light-on-error-container dark:text-dark-on-error-container" aria-hidden="true" />
          </div>
          <h3 id="delete-category-title" className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
            Delete Category
          </h3>
        </div>

        <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-gutter-md">
          Are you sure you want to delete the category "{category.name}"?
          {category.count > 0 && (
            <span className="block mt-2 font-medium text-light-error dark:text-dark-error">
              Warning: This category is used by {category.count} website{category.count !== 1 ? 's' : ''}.
              You cannot delete a category that is in use.
            </span>
          )}
        </p>

        <div className="flex justify-end gap-gutter-sm">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change disabled:opacity-45"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting || category.count > 0}
            className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error font-label text-label-md hover:opacity-90 transition-opacity duration-state-change disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {isDeleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
};

const CategoryManagement: React.FC<CategoryManagementProps> = ({
  categories,
  onCategoryChange
}) => {
  const { user } = useAuth();
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!isAddingCategory) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddingCategory(false);
        setNewCategoryName('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddingCategory]);

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim() || !user) return;

    const trimmedName = newCategoryName.trim();

    if (trimmedName.toLowerCase() === 'recently added') {
      toast.error('"Recently Added" is a system category and cannot be created manually');
      return;
    }

    setIsCreating(true);
    try {
      const { data: existingCategory } = await supabase
        .from('categories')
        .select('id')
        .eq('user_id', user.id)
        .eq('name', trimmedName)
        .single();

      if (existingCategory) {
        toast.error('Category already exists');
        return;
      }

      const { error } = await supabase
        .from('categories')
        .insert({
          name: trimmedName,
          user_id: user.id
        });

      if (error) throw error;

      toast.success('Category created successfully');
      setNewCategoryName('');
      setIsAddingCategory(false);
      onCategoryChange();
    } catch (error: unknown) {
      console.error('Failed to create category:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to create category';
      toast.error(errorMessage);
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteCategory = async (category: Category) => {
    if (!user) return;

    setIsDeleting(true);
    try {
      const { data: websitesUsingCategory, error: usageError } = await supabase
        .from('websites')
        .select('id')
        .eq('user_id', user.id)
        .eq('category', category.name)
        .limit(1);

      if (usageError) throw usageError;

      if (websitesUsingCategory && websitesUsingCategory.length > 0) {
        toast.error(`Cannot delete "${category.name}": it is being used by websites`);
        return;
      }

      const { error: deleteError } = await supabase
        .from('categories')
        .delete()
        .eq('id', category.id)
        .eq('user_id', user.id);

      if (deleteError) throw deleteError;

      toast.success('Category deleted successfully');
      setCategoryToDelete(null);
      onCategoryChange();
    } catch (error: unknown) {
      console.error('Failed to delete category:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to delete category';
      toast.error(errorMessage);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCreateCategory();
    }
  };

  return (
    <>
      <div className="space-y-gutter-sm">
        <button
          type="button"
          onClick={() => setIsAddingCategory(true)}
          className="w-full min-h-[44px] flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm border border-dashed border-light-outline dark:border-dark-outline rounded-md font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary transition-colors duration-state-change"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Category
        </button>

        {isAddingCategory && (
          <div
            className="fixed inset-0 bg-black/70 flex items-center justify-center z-[60] p-gutter-md"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-category-modal-title"
          >
            <div className="rounded-lg p-gutter-lg max-w-md w-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              <div className="flex items-center justify-between mb-gutter-md">
                <h3 id="add-category-modal-title" className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                  Add New Category
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingCategory(false);
                    setNewCategoryName('');
                  }}
                  aria-label="Close modal"
                  className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={handleKeyPress}
                placeholder="Enter category name..."
                aria-label="Category name"
                className="w-full min-h-[44px] px-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary mb-gutter-md"
                autoFocus
                disabled={isCreating}
              />

              <div className="flex justify-end gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingCategory(false);
                    setNewCategoryName('');
                  }}
                  disabled={isCreating}
                  className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change disabled:opacity-45"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCreateCategory}
                  disabled={!newCategoryName.trim() || isCreating}
                  className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90 transition-opacity duration-state-change disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {isCreating ? 'Creating...' : 'Create Category'}
                </button>
              </div>
            </div>
          </div>
        )}

        {categories.length > 0 && (
          <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
            {categories.map((category) => {
              if (category.name === 'Recently Added') {
                return null;
              }

              return (
                <div
                  key={category.id}
                  className="flex items-center justify-between px-gutter-md py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-transparent hover:border-light-outline-variant dark:hover:border-dark-outline-variant group transition-colors duration-state-change"
                >
                  <div className="flex items-center gap-gutter-sm min-w-0 flex-1">
                    <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface capitalize truncate">
                      {category.name}
                    </span>
                    <span className="font-mono text-mono-sm px-2 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container tabular-nums">
                      {category.count}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCategoryToDelete(category)}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-error-container/50 dark:hover:bg-dark-error-container/40 transition-colors duration-state-change"
                    title={category.count > 0 ? 'Cannot delete category in use' : 'Delete category'}
                    aria-label={`Delete category ${category.name}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {categories.length === 0 && !isAddingCategory && (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center py-gutter-md">
            No custom categories yet
          </p>
        )}
      </div>

      {categoryToDelete && (
        <DeleteConfirmation
          category={categoryToDelete}
          onConfirm={() => handleDeleteCategory(categoryToDelete)}
          onCancel={() => setCategoryToDelete(null)}
          isDeleting={isDeleting}
        />
      )}
    </>
  );
};

export default CategoryManagement;
