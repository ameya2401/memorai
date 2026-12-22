import React, { useState } from 'react';
import { Folder, FolderOpen, Hash, Settings, Clock, Bell, Star, ChevronDown } from 'lucide-react';
import type { Category } from '../types';
import CategoryManagement from './CategoryManagement';

interface CategorySidebarProps {
  categories: Category[];
  selectedCategory: string;
  onCategorySelect: (category: string) => void;
  totalWebsites: number;
  onCategoryChange: () => void;
  recentlyAddedCount: number;
  pendingRemindersCount: number;
}

const CategorySidebar: React.FC<CategorySidebarProps> = ({
  categories,
  selectedCategory,
  onCategorySelect,
  totalWebsites,
  onCategoryChange,
  recentlyAddedCount,
  pendingRemindersCount,
}) => {
  const [showManagement, setShowManagement] = useState(false);

  const itemClass = (isActive: boolean) =>
    `w-full text-left px-gutter-sm py-2 rounded-md transition-colors duration-state-change flex items-center justify-between font-label text-label-md ${
      isActive
        ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
    }`;

  return (
    <div className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md">
      <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface mb-gutter-md flex items-center gap-gutter-sm">
        <Folder className="h-4 w-4" aria-hidden="true" />
        Categories
      </h2>

      <div className="space-y-1">
        <button type="button" onClick={() => onCategorySelect('all')} className={itemClass(selectedCategory === 'all')}>
          <div className="flex items-center gap-gutter-sm">
            {selectedCategory === 'all' ? <FolderOpen className="h-4 w-4" /> : <Folder className="h-4 w-4" />}
            <span>All Websites</span>
          </div>
          <span className="font-mono text-mono-sm tabular-nums">{totalWebsites}</span>
        </button>

        <button type="button" onClick={() => onCategorySelect('Recently Added')} className={itemClass(selectedCategory === 'Recently Added')}>
          <div className="flex items-center gap-gutter-sm">
            <Clock className="h-4 w-4" />
            <span>Recently Added</span>
          </div>
          <span className="font-mono text-mono-sm tabular-nums">{recentlyAddedCount}</span>
        </button>

        <button type="button" onClick={() => onCategorySelect('Favorites')} className={itemClass(selectedCategory === 'Favorites')}>
          <div className="flex items-center gap-gutter-sm">
            <Star className="h-4 w-4" />
            <span>Starred</span>
          </div>
        </button>

        <button type="button" onClick={() => onCategorySelect('Reminders')} className={itemClass(selectedCategory === 'Reminders')}>
          <div className="flex items-center gap-gutter-sm">
            <Bell className="h-4 w-4" />
            <span>Reminders</span>
          </div>
          <span className="font-mono text-mono-sm tabular-nums">{pendingRemindersCount}</span>
        </button>

        {categories.map((category) => (
          <button
            type="button"
            key={category.id}
            onClick={() => onCategorySelect(category.name)}
            className={itemClass(selectedCategory === category.name)}
          >
            <div className="flex items-center gap-gutter-sm min-w-0">
              {selectedCategory === category.name ? <FolderOpen className="h-4 w-4 shrink-0" /> : <Hash className="h-4 w-4 shrink-0" />}
              <span className="capitalize truncate">{category.name}</span>
            </div>
            <span className="font-mono text-mono-sm tabular-nums">{category.count}</span>
          </button>
        ))}
      </div>

      <div className="mt-gutter-md pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant">
        <button
          type="button"
          onClick={() => setShowManagement(!showManagement)}
          className="w-full flex items-center justify-between px-gutter-sm py-2 rounded-md font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
        >
          <div className="flex items-center gap-gutter-sm">
            <Settings className="h-4 w-4" aria-hidden="true" />
            <span>Manage Categories</span>
          </div>
          <ChevronDown className={`h-4 w-4 transition-transform duration-state-change ${showManagement ? 'rotate-180' : ''}`} />
        </button>

        {showManagement && (
          <div className="mt-gutter-sm">
            <CategoryManagement categories={categories} onCategoryChange={onCategoryChange} />
          </div>
        )}
      </div>
    </div>
  );
};

export default CategorySidebar;
