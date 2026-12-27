import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import { supabase } from '../lib/supabase';
import { runSpecializedSearch, recordSearchFeedback } from '../lib/gemini';
import { smartSearch, buildVocabulary } from '../lib/smartSearch';
import { normalizeClientUrl } from '../lib/url';
import { checkProfileMigration } from '../lib/migrationCheck';
import { enrichWebsiteById, enrichWebsitesBatch, checkLinksHealthBatch } from '../lib/enrichment';
import { useAuth } from '../contexts/AuthContext';
import { useReminders } from '../hooks/useReminders';
import type { Website, Category, SearchMatch, SearchFilters, ParsedSearchIntent } from '../types';
import WebsiteCard from './WebsiteCard';
import SkeletonCard from './SkeletonCard';
import SearchBar from './SearchBar';
import AddWebsiteModal from './AddWebsiteModal';
import WebsiteDetailsModal from './WebsiteDetailsModal';
import CategoryManagement from './CategoryManagement';
import RemindersPanel from './RemindersPanel';
import KnowledgeGraph from './KnowledgeGraph';
import ThemeToggle from './ThemeToggle';
import {
  Brain,
  Link2,
  Search,
  Network,
  Sunset,
  ArrowRight,
  Grid,
  List,
  Plus,
  Download,
  LogOut,
  SlidersHorizontal,
  X,
  Star,
  MoreHorizontal,
  FolderCog,
  Puzzle,
  ChevronDown,
  Check,
  Tag,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';

const formatDomainOnly = (rawUrl: string): string => {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
};

const formatCompactAge = (isoDate: string): string => {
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

const deriveTitleFromUrl = (urlObj: URL): string => {
  const host = urlObj.hostname.replace(/^www\./, '');
  const pathParts = urlObj.pathname.split('/').filter(Boolean);
  if (pathParts.length === 0) return host;
  const tail = pathParts.slice(0, 2).join('/');
  return `${host}/${tail}`;
};

const Dashboard: React.FC = () => {
  const { user, signOut } = useAuth();
  const [websites, setWebsites] = useState<Website[]>([]);
  const [filteredWebsites, setFilteredWebsites] = useState<Website[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [isSearchingAI, setIsSearchingAI] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list' | 'graph'>('grid');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalInitialUrl, setAddModalInitialUrl] = useState('');
  const [isCategoriesModalOpen, setIsCategoriesModalOpen] = useState(false);
  const [isImportGuideOpen, setIsImportGuideOpen] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [isCategoryMenuOpen, setIsCategoryMenuOpen] = useState(false);
  const [categoryFilterQuery, setCategoryFilterQuery] = useState('');
  const [quickUrl, setQuickUrl] = useState('');
  const [isQuickSaving, setIsQuickSaving] = useState(false);
  const [selectedWebsite, setSelectedWebsite] = useState<Website | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [searchSuggestion, setSearchSuggestion] = useState<string | null>(null);
  const [isAIModeEnabled, setIsAIModeEnabled] = useState(false);
  const [searchFilters, setSearchFilters] = useState<SearchFilters>({});
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [searchAlternatives, setSearchAlternatives] = useState<SearchMatch[]>([]);
  const [parsedIntent, setParsedIntent] = useState<ParsedSearchIntent | null>(null);
  const [searchLogId, setSearchLogId] = useState<string | null>(null);
  const [searchMeta, setSearchMeta] = useState<{ retrievalSource: string; latencyMs: number } | null>(null);
  const [profileMigrationExists, setProfileMigrationExists] = useState<boolean | null>(null);
  const [isBackfilling, setIsBackfilling] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState<{ done: number; total: number } | null>(null);
  const [isCheckingLinks, setIsCheckingLinks] = useState(false);
  const backfillAbortRef = useRef(false);
  const [visibleCount, setVisibleCount] = useState(24);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');
  const observerTarget = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const categoryMenuRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const ITEMS_PER_PAGE = 24;

  const vocabulary = useMemo(() => buildVocabulary(websites), [websites]);

  const triggerRefresh = () => {
    setRefreshTrigger(prev => prev + 1);
  };

  const handleCategoryChange = () => {
    fetchCategories();
    fetchWebsites();
  };

  const {
    getPendingReminders,
    pendingRemindersCount
  } = useReminders(websites, user?.id, triggerRefresh);

  useEffect(() => {
    if (user) {
      fetchWebsites();
      checkProfileMigration(user.id).then(setProfileMigrationExists);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, refreshTrigger]);

  useEffect(() => {
    if (!user) return;

    const websitesChannel = supabase.channel('websites-realtime')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'websites',
        filter: `user_id=eq.${user.id}`,
      }, () => {
        fetchWebsites();
      })
      .subscribe();

    const categoriesChannel = supabase.channel('categories-realtime')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'categories',
        filter: `user_id=eq.${user.id}`,
      }, () => {
        fetchCategories();
      })
      .subscribe();

    return () => {
      try {
        supabase.removeChannel(websitesChannel);
        supabase.removeChannel(categoriesChannel);
      } catch {
        // Cleanup error ignored
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Global Cmd+K / Ctrl+K shortcut to focus library search
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (viewMode === 'graph') {
          setViewMode('grid');
        }
        if (selectedCategory === 'Reminders') {
          setSelectedCategory('all');
        }
        setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 20);
      } else if (e.key === 'Escape') {
        if (isToolsMenuOpen) setIsToolsMenuOpen(false);
        if (isCategoryMenuOpen) setIsCategoryMenuOpen(false);
        if (isCategoriesModalOpen) setIsCategoriesModalOpen(false);
        if (isImportGuideOpen) setIsImportGuideOpen(false);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [viewMode, selectedCategory, isToolsMenuOpen, isCategoryMenuOpen, isCategoriesModalOpen, isImportGuideOpen]);

  // Close tools and category dropdowns on outside click
  useEffect(() => {
    if (!isToolsMenuOpen && !isCategoryMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (isToolsMenuOpen && toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsMenuOpen(false);
      }
      if (isCategoryMenuOpen && categoryMenuRef.current && !categoryMenuRef.current.contains(e.target as Node)) {
        setIsCategoryMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isToolsMenuOpen, isCategoryMenuOpen]);

  // Debounced search (runs in instant mode; specialized intent mode waits for Enter/Find)
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    if (isAIModeEnabled) {
      if (!searchQuery.trim()) {
        setActiveSearchQuery('');
        setSearchMatches([]);
        setSearchAlternatives([]);
        setParsedIntent(null);
        setSearchLogId(null);
        setSearchMeta(null);
        filterWebsites('', false, websites);
      }
      return;
    }

    debounceTimerRef.current = setTimeout(() => {
      setActiveSearchQuery(searchQuery);
      filterWebsites(searchQuery, false, websites);
    }, 150);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, isAIModeEnabled, websites]);

  // Filter when active search query, websites, or category changes (skip re-running AI search on passive array refresh)
  useEffect(() => {
    if (isAIModeEnabled && activeSearchQuery.trim()) {
      return;
    }
    if (dataLoaded && websites.length >= 0) {
      filterWebsites(activeSearchQuery, false, websites);
    } else {
      setFilteredWebsites(websites);
    }
    setVisibleCount(ITEMS_PER_PAGE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [websites, selectedCategory, activeSearchQuery, dataLoaded]);

  // Infinite Scroll Observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      entries => {
        if (entries[0].isIntersecting && !isLoadingMore && visibleCount < filteredWebsites.length) {
          setIsLoadingMore(true);

          const messages = [
            'Loading more saved resources...',
            'Fetching next page from archive...',
            'Expanding library stream...',
          ];
          setLoadingMessage(messages[Math.floor(Math.random() * messages.length)]);

          setTimeout(() => {
            setVisibleCount(prev => prev + ITEMS_PER_PAGE);
            setIsLoadingMore(false);
          }, 400);
        }
      },
      { threshold: 0.1 }
    );

    const currentTarget = observerTarget.current;
    if (currentTarget) {
      observer.observe(currentTarget);
    }

    return () => {
      if (currentTarget) {
        observer.unobserve(currentTarget);
      }
    };
  }, [filteredWebsites.length, visibleCount, isLoadingMore, loading]);

  const fetchWebsites = async () => {
    setFetchError(null);
    try {
      const { data, error } = await supabase
        .from('websites')
        .select('*')
        .eq('user_id', user?.id)
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) throw error;

      setWebsites(data || []);
      await fetchCategories(data || []);
      setDataLoaded(true);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to fetch websites';
      setFetchError(msg);
      toast.error('Failed to fetch websites');
      console.error('Error:', error);
      setDataLoaded(true);
    } finally {
      setLoading(false);
    }
  };

  const fetchCategories = async (currentWebsites?: Website[]) => {
    if (!user) return;
    const siteList = currentWebsites || websites;

    try {
      const { data: categoriesData, error } = await supabase
        .from('categories')
        .select('*')
        .eq('user_id', user.id)
        .order('name');

      if (error) throw error;

      const categoriesWithCounts = (categoriesData || []).map((cat: { id: string; name: string }) => {
        const count = siteList.filter(w => w.category === cat.name).length;
        return {
          id: cat.id,
          name: cat.name,
          count
        };
      });

      setCategories(categoriesWithCounts);
    } catch (error) {
      console.error('Error fetching categories:', error);
    }
  };

  const filterWebsites = async (
    query?: string,
    forceAI?: boolean,
    websitesList?: Website[],
    overrideFilters?: SearchFilters
  ) => {
    const searchQueryToUse = query !== undefined ? query : activeSearchQuery;
    const useAI = forceAI !== undefined ? forceAI : isAIModeEnabled;
    const filtersToUse = overrideFilters !== undefined ? overrideFilters : searchFilters;
    let filtered = websitesList || websites;

    if (selectedCategory !== 'all') {
      if (selectedCategory === 'Reminders') {
        filtered = getPendingReminders();
      } else if (selectedCategory === 'Favorites') {
        filtered = filtered.filter(website => website.is_pinned);
      } else {
        filtered = filtered.filter(website => website.category === selectedCategory);
      }
    }

    if (searchQueryToUse.trim()) {
      if (useAI) {
        setIsSearchingAI(true);
        setSearchSuggestion(null);
        try {
          const response = await runSpecializedSearch({
            query: searchQueryToUse,
            mode: 'specialized',
            category: selectedCategory,
            filters: filtersToUse,
            websites: filtered,
            limit: 10,
          });
          setSearchMatches(response.matches);
          setSearchAlternatives(response.alternatives);
          setParsedIntent(response.parsedIntent);
          setSearchLogId(response.searchLogId);
          setSearchMeta({ retrievalSource: response.retrievalSource, latencyMs: response.latencyMs });
          filtered = response.matches.map((m) => m.website);
        } catch (error: unknown) {
          console.error('Specialized search failed:', error);
          const errorMessage = error instanceof Error ? error.message : 'Intent search failed';
          toast.error(`Intent search failed: ${errorMessage}. Showing local keyword matches.`);
          setSearchMatches([]);
          setSearchAlternatives([]);
          setParsedIntent(null);
          setSearchLogId(null);
          setSearchMeta(null);
          const result = smartSearch(searchQueryToUse, filtered, vocabulary);
          filtered = result.websites;
          setSearchSuggestion(result.suggestion);
        } finally {
          setIsSearchingAI(false);
        }
      } else {
        setSearchMatches([]);
        setSearchAlternatives([]);
        setParsedIntent(null);
        setSearchLogId(null);
        setSearchMeta(null);
        const result = smartSearch(searchQueryToUse, filtered, vocabulary);
        filtered = result.websites;
        setSearchSuggestion(result.suggestion);
      }
    } else {
      setSearchSuggestion(null);
      setSearchMatches([]);
      setSearchAlternatives([]);
      setParsedIntent(null);
      setSearchLogId(null);
      setSearchMeta(null);
    }

    setFilteredWebsites(filtered);
  };

  const triggerBackgroundEnrich = async (websiteId?: string) => {
    if (!websiteId || profileMigrationExists === false) return;
    try {
      const res = await enrichWebsiteById(websiteId, false);
      if (res?.website) {
        setWebsites((prev) => prev.map((w) => (w.id === res.id ? { ...w, ...res.website } : w)));
      }
    } catch {
      // Non-blocking background enrichment
    }
  };

  const handleBackfillProfiles = async () => {
    if (isBackfilling) {
      backfillAbortRef.current = true;
      return;
    }

    const targets = websites.filter(
      (w) => !w.enrichment_status || w.enrichment_status === 'pending' || w.enrichment_status === 'failed'
    );
    if (targets.length === 0) {
      toast.success('All saved websites already have functional profiles');
      return;
    }

    backfillAbortRef.current = false;
    setIsBackfilling(true);
    setBackfillProgress({ done: 0, total: targets.length });

    let processed = 0;
    try {
      for (let i = 0; i < targets.length; i += 5) {
        if (backfillAbortRef.current) {
          toast('Profiling paused');
          break;
        }
        const batchIds = targets.slice(i, i + 5).map((w) => w.id);
        const res = await enrichWebsitesBatch(batchIds, false);
        if (res.migrationRequired) {
          setProfileMigrationExists(false);
          toast.error('Apply the functional profile SQL migration in Supabase first');
          break;
        }
        processed += res.results.length || batchIds.length;
        setBackfillProgress({ done: Math.min(processed, targets.length), total: targets.length });
      }
      if (!backfillAbortRef.current) {
        toast.success(`Profiled ${processed} websites for specialized search`);
      }
      await fetchWebsites();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Profiling interrupted');
    } finally {
      setIsBackfilling(false);
      setBackfillProgress(null);
    }
  };

  const handleCheckLinksHealth = async () => {
    if (isCheckingLinks || websites.length === 0) return;
    setIsToolsMenuOpen(false);
    setIsCheckingLinks(true);
    try {
      const sorted = [...websites]
        .sort((a, b) => {
          const aTime = a.last_checked_at ? new Date(a.last_checked_at).getTime() : 0;
          const bTime = b.last_checked_at ? new Date(b.last_checked_at).getTime() : 0;
          return aTime - bTime;
        })
        .slice(0, 10);

      const results = await checkLinksHealthBatch(sorted.map((w) => w.id));
      const broken = results.filter((r) => typeof r.httpStatus === 'number' && r.httpStatus >= 400).length;
      toast.success(
        broken > 0
          ? `Checked ${results.length} links (${broken} returned HTTP 4xx/5xx)`
          : `Checked ${results.length} links: all reachable`
      );
      await fetchWebsites();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Link health check failed');
    } finally {
      setIsCheckingLinks(false);
    }
  };

  const handleQuickCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !quickUrl.trim() || isQuickSaving) return;

    const norm = normalizeClientUrl(quickUrl);
    if (!norm.valid) {
      toast.error(norm.error || 'Enter a valid URL (for example, https://coolify.io)');
      return;
    }

    const duplicate = websites.find((w) => {
      if (w.canonical_url && w.canonical_url === norm.canonicalUrl) return true;
      const wNorm = normalizeClientUrl(w.url);
      return wNorm.valid && wNorm.canonicalUrl === norm.canonicalUrl;
    });
    if (duplicate) {
      toast(`Already saved as "${duplicate.title}"`);
      setSelectedWebsite(duplicate);
      setQuickUrl('');
      return;
    }

    setIsQuickSaving(true);
    try {
      const urlObj = new URL(norm.url);
      const derivedTitle = deriveTitleFromUrl(urlObj);
      const baseRecord = {
        url: norm.url,
        title: derivedTitle,
        category: 'Recently Added',
        description: null,
        user_id: user.id,
        favicon: `https://www.google.com/s2/favicons?domain=${norm.domain}&sz=32`,
      };

      const extendedRecord = {
        ...baseRecord,
        canonical_url: norm.canonicalUrl,
        domain: norm.domain,
        enrichment_status: 'pending',
      };

      let insertRes = await supabase.from('websites').insert(extendedRecord).select().single();
      if (insertRes.error && insertRes.error.message?.includes('does not exist')) {
        insertRes = await supabase.from('websites').insert(baseRecord).select().single();
      }

      if (insertRes.error) throw insertRes.error;

      setQuickUrl('');
      toast.success(`Saved ${derivedTitle}. Profiling site...`);
      await fetchWebsites();
      if (insertRes.data?.id) {
        void triggerBackgroundEnrich(insertRes.data.id);
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to save URL';
      toast.error(errorMessage);
    } finally {
      setIsQuickSaving(false);
    }
  };

  const handleOpenAddWithQuickUrl = () => {
    setAddModalInitialUrl(quickUrl.trim());
    setIsAddModalOpen(true);
  };

  const handleFocusSearch = () => {
    if (viewMode === 'graph') {
      setViewMode('grid');
    }
    if (selectedCategory === 'Reminders') {
      setSelectedCategory('all');
    }
    setTimeout(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 20);
  };

  const handleExportJson = () => {
    if (websites.length === 0) {
      toast.error('No websites to export');
      return;
    }
    const exportData = {
      exportedAt: new Date().toISOString(),
      totalWebsites: websites.length,
      websites: websites.map(w => ({
        title: w.title,
        url: w.url,
        category: w.category,
        description: w.description || '',
        createdAt: w.created_at
      }))
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `memorai-export-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${websites.length} websites`);
    setIsToolsMenuOpen(false);
  };

  const shouldSeparatePinned = selectedCategory !== 'Favorites' && selectedCategory !== 'Reminders' && viewMode !== 'graph';
  const hasActiveSearch = activeSearchQuery.trim().length > 0;
  const isShowingSpecializedResults = hasActiveSearch && isAIModeEnabled && searchMatches.length + searchAlternatives.length > 0;

  const pinnedWebsites = shouldSeparatePinned && !hasActiveSearch ? filteredWebsites.filter(w => w.is_pinned) : [];
  const otherWebsites = shouldSeparatePinned && !hasActiveSearch ? filteredWebsites.filter(w => !w.is_pinned) : filteredWebsites;

  const searchResultIds = new Set(filteredWebsites.map(w => w.id));
  const nonMatchingWebsites = hasActiveSearch && !isAIModeEnabled && viewMode !== 'graph'
    ? websites.filter(w => !searchResultIds.has(w.id) && (selectedCategory === 'all' || w.category === selectedCategory))
    : [];

  const pendingProfileCount = useMemo(
    () =>
      websites.filter(
        (w) => !w.enrichment_status || w.enrichment_status === 'pending' || w.enrichment_status === 'failed'
      ).length,
    [websites]
  );

  const handleTogglePin = async (website: Website) => {
    try {
      const newPinnedStatus = !website.is_pinned;

      setWebsites(prev => prev.map(w =>
        w.id === website.id ? { ...w, is_pinned: newPinnedStatus } : w
      ).sort((a, b) => {
        if (a.is_pinned === b.is_pinned) {
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        }
        return a.is_pinned ? -1 : 1;
      }));

      const { error } = await supabase
        .from('websites')
        .update({ is_pinned: newPinnedStatus })
        .eq('id', website.id)
        .eq('user_id', user?.id);

      if (error) {
        fetchWebsites();
        throw error;
      }

      toast.success(newPinnedStatus ? 'Website starred' : 'Website unstarred');
    } catch (error) {
      console.error('Error toggling star:', error);
      toast.error('Failed to update star status');
    }
  };

  const handleSearch = useCallback(() => {
    const query = searchQuery.trim();
    if (!query) {
      setActiveSearchQuery('');
      filterWebsites('', isAIModeEnabled, websites);
      return;
    }
    setActiveSearchQuery(query);
    filterWebsites(query, isAIModeEnabled, websites);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, isAIModeEnabled, websites, searchFilters, selectedCategory]);

  const handleFiltersChange = (nextFilters: SearchFilters) => {
    setSearchFilters(nextFilters);
    if (isAIModeEnabled && searchQuery.trim()) {
      setActiveSearchQuery(searchQuery.trim());
      filterWebsites(searchQuery.trim(), true, websites, nextFilters);
    }
  };

  const handleSearchResultClick = (websiteId: string) => {
    if (searchLogId) {
      void recordSearchFeedback({ searchLogId, clickedWebsiteId: websiteId });
    }
  };

  const handleSearchFeedback = (websiteId: string, score: 1 | -1) => {
    if (searchLogId) {
      void recordSearchFeedback({
        searchLogId,
        clickedWebsiteId: websiteId,
        feedbackScore: score,
      });
    }
  };

  const recentlyAddedCount = websites.filter(website => website.category === 'Recently Added').length;
  const starredCount = websites.filter(website => website.is_pinned).length;
  const pendingReminders = getPendingReminders();
  const topRecallCards = pendingReminders.slice(0, 3);

  const visibleCustomCategories = categories.filter(c => c.name !== 'Recently Added');
  const isCustomCategorySelected =
    selectedCategory !== 'all' &&
    selectedCategory !== 'Favorites' &&
    selectedCategory !== 'Recently Added' &&
    selectedCategory !== 'Reminders';
  const selectedCustomCategoryObj = visibleCustomCategories.find(c => c.name === selectedCategory);
  const filteredCategoryOptions = visibleCustomCategories.filter(c =>
    c.name.toLowerCase().includes(categoryFilterQuery.trim().toLowerCase())
  );

  const handleDeleteWebsite = async (id: string) => {
    try {
      const { error } = await supabase
        .from('websites')
        .delete()
        .eq('id', id)
        .eq('user_id', user?.id);

      if (error) throw error;

      toast.success('Website deleted');
      fetchWebsites();
      handleCategoryChange();
    } catch (error: unknown) {
      toast.error('Failed to delete website');
      console.error('Error:', error);
    }
  };

  const handleViewWebsite = (website: Website) => {
    setSelectedWebsite(website);
  };

  const handleCloseDetailsModal = () => {
    setSelectedWebsite(null);
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      toast.success('Successfully signed out');
    } catch (err) {
      console.error('Sign out exception:', err);
      toast.error('Failed to sign out');
    }
  };

  const handleReminderOpenWebsite = async (website: Website) => {
    try {
      window.open(website.url, '_blank');
      const { error } = await supabase
        .from('websites')
        .update({ last_reminded_at: new Date().toISOString() })
        .eq('id', website.id)
        .eq('user_id', user?.id);

      if (error) throw error;
      triggerRefresh();
    } catch (error: unknown) {
      console.error('Error handling reminder open:', error);
      toast.error('Failed to update reminder');
    }
  };

  const handleReminderCheckLater = async (website: Website) => {
    try {
      const { error } = await supabase
        .from('websites')
        .update({ last_reminded_at: new Date().toISOString() })
        .eq('id', website.id)
        .eq('user_id', user?.id);

      if (error) throw error;
      triggerRefresh();
      toast.success('Snoozed for 7 days');
    } catch (error: unknown) {
      console.error('Error handling snooze:', error);
      toast.error('Failed to snooze reminder');
    }
  };

  const handleReminderDismiss = async (website: Website) => {
    try {
      const { error } = await supabase
        .from('websites')
        .update({
          reminder_dismissed: true,
          last_reminded_at: new Date().toISOString()
        })
        .eq('id', website.id)
        .eq('user_id', user?.id);

      if (error) throw error;
      triggerRefresh();
      toast.success('Reminder dismissed permanently');
    } catch (error: unknown) {
      console.error('Error handling dismiss reminder:', error);
      toast.error('Failed to dismiss reminder');
    }
  };

  const pillButtonClass = (isActive: boolean) =>
    `inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-gutter-md py-gutter-xs rounded-full font-label text-label-md transition-colors duration-state-change ease-state-change whitespace-nowrap ${
      isActive
        ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
        : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:border-light-outline dark:hover:border-dark-outline'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      {/* Top Utility & Quick-Capture Bar */}
      <header className="w-full border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-gutter-md sm:px-gutter-lg py-gutter-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-gutter-md">
          {/* Brand + Live Saved Count + Mobile Utility Trigger */}
          <div className="flex items-center justify-between gap-gutter-md shrink-0">
            <div className="flex items-center gap-gutter-md">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setSearchQuery('');
                  setActiveSearchQuery('');
                  setViewMode('grid');
                }}
                className="flex items-center gap-gutter-sm hover:opacity-85 transition-opacity duration-state-change min-h-[44px] sm:min-h-[36px]"
              >
                <div className="w-8 h-8 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center shrink-0">
                  <Brain className="w-4 h-4" aria-hidden="true" />
                </div>
                <span className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                  Memorai
                </span>
              </button>
              <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {websites.length} saved
              </span>
            </div>

            {/* Compact mobile controls shown beside brand on < lg */}
            <div className="flex lg:hidden items-center gap-gutter-xs">
              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'graph' ? 'grid' : 'graph')}
                aria-pressed={viewMode === 'graph'}
                aria-label="Toggle knowledge graph"
                className={`inline-flex items-center justify-center w-11 h-11 rounded-md border transition-colors duration-state-change ${
                  viewMode === 'graph'
                    ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary border-transparent'
                    : 'bg-light-surface-container dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface'
                }`}
              >
                <Network className="w-4 h-4" aria-hidden="true" />
              </button>
              <ThemeToggle />
              <button
                type="button"
                onClick={handleSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex items-center justify-center w-11 h-11 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Quick-Capture URL Input */}
          <form
            onSubmit={handleQuickCapture}
            className="flex-1 lg:max-w-xl min-h-[44px] flex items-center gap-gutter-xs sm:gap-gutter-sm px-gutter-md py-1 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant focus-within:border-light-primary dark:focus-within:border-dark-primary focus-within:ring-1 focus-within:ring-light-primary dark:focus-within:ring-dark-primary transition-colors duration-state-change"
          >
            <Link2 className="h-[18px] w-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" aria-hidden="true" />
            <input
              type="text"
              inputMode="url"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              aria-label="Quick capture URL"
              placeholder="Paste a URL to archive immediately..."
              className="flex-1 min-w-0 bg-transparent border-0 p-1 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:outline-none focus-visible:outline-none"
            />
            <button
              type="button"
              onClick={handleOpenAddWithQuickUrl}
              title="Add with custom category, title, and notes"
              aria-label="Add website with details"
              className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-label text-label-sm transition-colors duration-state-change shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Details</span>
            </button>
            <button
              type="submit"
              disabled={!quickUrl.trim() || isQuickSaving}
              className="min-h-[36px] px-gutter-md py-1 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90 transition-opacity duration-state-change disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
            >
              {isQuickSaving ? 'Saving...' : 'Save'}
            </button>
          </form>

          {/* Desktop Right Utilities: Search, Graph, Theme, Tools/SignOut */}
          <div className="hidden lg:flex items-center gap-gutter-sm shrink-0">
            <button
              type="button"
              onClick={handleFocusSearch}
              className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Search</span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                ⌘K
              </span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'graph' ? 'grid' : 'graph')}
              aria-pressed={viewMode === 'graph'}
              className={`inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-1.5 rounded-md border font-label text-label-md transition-colors duration-state-change ${
                viewMode === 'graph'
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary border-transparent'
                  : 'bg-light-surface-container dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-light-outline dark:hover:border-dark-outline'
              }`}
            >
              <Network className="h-4 w-4" aria-hidden="true" />
              <span>Graph</span>
            </button>

            <ThemeToggle />

            {/* Tools & Account Menu */}
            <div className="relative" ref={toolsMenuRef}>
              <button
                type="button"
                onClick={() => setIsToolsMenuOpen(!isToolsMenuOpen)}
                aria-expanded={isToolsMenuOpen}
                aria-haspopup="menu"
                aria-label="Workspace tools and account"
                title="Workspace tools and account"
                className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
              >
                <MoreHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>

              {isToolsMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-60 rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-1.5 z-40"
                >
                  {user?.email && (
                    <div className="px-gutter-sm py-2 border-b border-light-outline-variant dark:border-dark-outline-variant mb-1">
                      <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Signed in as
                      </p>
                      <p className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface truncate">
                        {user.email}
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsAddModalOpen(true);
                      setAddModalInitialUrl('');
                    }}
                    className="w-full text-left px-gutter-sm py-2 rounded-md font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high flex items-center gap-gutter-sm"
                  >
                    <Plus className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                    <span>Add Website (Full Form)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsCategoriesModalOpen(true);
                    }}
                    className="w-full text-left px-gutter-sm py-2 rounded-md font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high flex items-center gap-gutter-sm"
                  >
                    <FolderCog className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                    <span>Manage Categories</span>
                  </button>

                  {profileMigrationExists && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          void handleBackfillProfiles();
                        }}
                        className="w-full text-left px-gutter-sm py-2 rounded-md font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high flex items-center justify-between gap-gutter-sm"
                      >
                        <span className="flex items-center gap-gutter-sm">
                          <RefreshCw className={`h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant ${isBackfilling ? 'animate-spin' : ''}`} aria-hidden="true" />
                          <span>{isBackfilling ? 'Pause Profiling' : 'Profile Unanalyzed Sites'}</span>
                        </span>
                        {pendingProfileCount > 0 && (
                          <span className="font-mono text-mono-sm text-light-tertiary dark:text-dark-tertiary tabular-nums">
                            {pendingProfileCount}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        disabled={isCheckingLinks}
                        onClick={() => void handleCheckLinksHealth()}
                        className="w-full text-left px-gutter-sm py-2 rounded-md font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high flex items-center gap-gutter-sm disabled:opacity-45"
                      >
                        <ShieldCheck className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                        <span>{isCheckingLinks ? 'Checking Links...' : 'Check Link Health'}</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleExportJson}
                    className="w-full text-left px-gutter-sm py-2 rounded-md font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high flex items-center gap-gutter-sm"
                  >
                    <Download className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                    <span>Export to JSON</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsImportGuideOpen(true);
                    }}
                    className="w-full text-left px-gutter-sm py-2 rounded-md font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high flex items-center gap-gutter-sm"
                  >
                    <Puzzle className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                    <span>Browser Extension Import</span>
                  </button>

                  <div className="my-1 border-t border-light-outline-variant dark:border-dark-outline-variant" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleSignOut}
                    className="w-full text-left px-gutter-sm py-2 rounded-md font-label text-label-md text-light-error dark:text-dark-error hover:bg-light-error-container/50 dark:hover:bg-dark-error-container/40 flex items-center gap-gutter-sm"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-xl">
        {/* Error State Banner (R-27) */}
        {fetchError && (
          <div
            role="alert"
            className="rounded-lg bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm"
          >
            <p className="font-body text-body-md">
              Unable to load your saved archive: {fetchError}
            </p>
            <button
              type="button"
              onClick={fetchWebsites}
              className="min-h-[36px] px-gutter-md py-1 rounded-md bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:opacity-90"
            >
              Retry
            </button>
          </div>
        )}

        {/* Full Reminders View */}
        {selectedCategory === 'Reminders' && viewMode !== 'graph' ? (
          <RemindersPanel
            websites={filteredWebsites}
            onOpenWebsite={handleReminderOpenWebsite}
            onCheckLater={handleReminderCheckLater}
            onDismissReminder={handleReminderDismiss}
            onViewDetails={handleViewWebsite}
            onBackToLibrary={() => setSelectedCategory('all')}
          />
        ) : viewMode === 'graph' ? (
          /* Knowledge Graph View */
          <section aria-label="Knowledge graph" className="flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-gutter-md">
              <div>
                <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                  Knowledge Graph
                </h1>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 tabular-nums">
                  {filteredWebsites.length} website{filteredWebsites.length !== 1 ? 's' : ''} connected across {categories.length} categor{categories.length === 1 ? 'y' : 'ies'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
              >
                Back to Digest
              </button>
            </div>
            <div className="h-[600px] w-full">
              <KnowledgeGraph
                websites={filteredWebsites}
                onNodeClick={(website) => handleViewWebsite(website)}
              />
            </div>
          </section>
        ) : (
          <>
            {/* Section 1: Today's Recall (3 Bite-Sized Cards) */}
            {selectedCategory === 'all' && !hasActiveSearch && (
              <section aria-label="Today's recall" className="flex flex-col gap-gutter-md">
                <div className="flex flex-wrap items-center justify-between gap-gutter-md">
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <Sunset className="h-5 w-5 text-light-tertiary dark:text-dark-tertiary shrink-0" aria-hidden="true" />
                    <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                      Today&apos;s Recall
                    </h1>
                    <span className="px-gutter-sm py-gutter-xs rounded-full bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container font-mono text-mono-sm tabular-nums">
                      {pendingRemindersCount > 0
                        ? `${topRecallCards.length} of ${pendingRemindersCount} due`
                        : '0 due'}
                    </span>
                  </div>

                  {pendingRemindersCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('Reminders')}
                      className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[32px] px-2 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change tabular-nums"
                    >
                      <span>View all {pendingRemindersCount}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {loading && !dataLoaded ? (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
                    {[0, 1, 2].map((idx) => (
                      <SkeletonCard key={idx} viewMode="grid" />
                    ))}
                  </div>
                ) : topRecallCards.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
                    {topRecallCards.map((website) => (
                      <article
                        key={website.id}
                        className="h-full rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
                      >
                        <div className="flex flex-col gap-gutter-sm">
                          <div className="flex items-center justify-between gap-gutter-sm">
                            <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                              {formatDomainOnly(website.url)}
                            </span>
                            <span className="px-gutter-sm py-gutter-xs rounded-full bg-light-tertiary-container dark:bg-dark-tertiary-container text-light-on-tertiary-container dark:text-dark-on-tertiary-container font-label text-label-sm shrink-0 tabular-nums">
                              Saved {formatCompactAge(website.created_at)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleViewWebsite(website)}
                            className="text-left font-title text-title-md text-light-on-surface dark:text-dark-on-surface text-balance hover:underline line-clamp-2"
                          >
                            {website.title}
                          </button>
                          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty line-clamp-2">
                            {website.description || `Saved in ${website.category}. Revisit to keep or organize.`}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant dark:border-dark-outline-variant">
                          <button
                            type="button"
                            onClick={() => handleReminderCheckLater(website)}
                            className="min-h-[44px] sm:min-h-[32px] px-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change"
                          >
                            Snooze 7d
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReminderOpenWebsite(website)}
                            className="inline-flex items-center justify-center gap-gutter-xs min-h-[44px] sm:min-h-[32px] px-gutter-md py-gutter-xs rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 transition-opacity duration-state-change"
                          >
                            <span>Open &amp; Mark Read</span>
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      All caught up: no saved resources waiting for recall right now. Bookmarks appear here 3 days after saving.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('Reminders')}
                      className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:underline"
                    >
                      Open Recall Queue
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Section 2: Library Stream with Aligned Toolbar + Search + Grid/List */}
            <section aria-label="Library stream" className="flex flex-col gap-gutter-md">
              {/* Single-row aligned filter & action toolbar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
                {/* Left: Smart Views + Categories Dropdown */}
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className={pillButtonClass(selectedCategory === 'all')}
                  >
                    <span>All</span>
                    <span className="font-mono text-mono-sm opacity-80 tabular-nums">{websites.length}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedCategory('Favorites')}
                    className={pillButtonClass(selectedCategory === 'Favorites')}
                  >
                    <span>Starred</span>
                    <span className="font-mono text-mono-sm opacity-80 tabular-nums">{starredCount}</span>
                  </button>

                  {(recentlyAddedCount > 0 || selectedCategory === 'Recently Added') && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('Recently Added')}
                      className={pillButtonClass(selectedCategory === 'Recently Added')}
                    >
                      <span>Recently Added</span>
                      <span className="font-mono text-mono-sm opacity-80 tabular-nums">{recentlyAddedCount}</span>
                    </button>
                  )}

                  {/* Aligned Categories Popover */}
                  <div className="relative" ref={categoryMenuRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCategoryMenuOpen(!isCategoryMenuOpen);
                        setCategoryFilterQuery('');
                      }}
                      aria-expanded={isCategoryMenuOpen}
                      aria-haspopup="listbox"
                      className={pillButtonClass(isCustomCategorySelected)}
                    >
                      <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="max-w-[160px] truncate capitalize">
                        {isCustomCategorySelected ? selectedCategory : 'Categories'}
                      </span>
                      <span className="font-mono text-mono-sm opacity-80 tabular-nums">
                        {isCustomCategorySelected
                          ? (selectedCustomCategoryObj?.count ?? filteredWebsites.length)
                          : visibleCustomCategories.length}
                      </span>
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-state-change ${isCategoryMenuOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>

                    {isCategoryMenuOpen && (
                      <div
                        className="absolute left-0 mt-2 w-72 sm:w-80 rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-sm z-40"
                        role="dialog"
                        aria-label="Filter by category"
                      >
                        {visibleCustomCategories.length > 6 && (
                          <div className="mb-gutter-xs">
                            <input
                              type="search"
                              value={categoryFilterQuery}
                              onChange={(e) => setCategoryFilterQuery(e.target.value)}
                              placeholder="Filter categories..."
                              aria-label="Filter categories"
                              autoFocus
                              className="w-full min-h-[36px] px-gutter-sm py-1 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary"
                            />
                          </div>
                        )}

                        <div className="max-h-64 overflow-y-auto space-y-0.5 pr-0.5" role="listbox">
                          {filteredCategoryOptions.length === 0 ? (
                            <p className="px-gutter-sm py-gutter-md text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                              No matching categories
                            </p>
                          ) : (
                            filteredCategoryOptions.map((category) => {
                              const isSelected = selectedCategory === category.name;
                              return (
                                <button
                                  type="button"
                                  key={category.id}
                                  role="option"
                                  aria-selected={isSelected}
                                  onClick={() => {
                                    setSelectedCategory(isSelected ? 'all' : category.name);
                                    setIsCategoryMenuOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-2 rounded-md text-left transition-colors duration-state-change ${
                                    isSelected
                                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                                      : 'text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                                  }`}
                                >
                                  <span className="flex items-center gap-gutter-xs min-w-0 flex-1 font-label text-label-md capitalize">
                                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                                    <span className="truncate">{category.name}</span>
                                  </span>
                                  <span
                                    className={`font-mono text-mono-sm px-2 py-0.5 rounded-full tabular-nums shrink-0 ${
                                      isSelected
                                        ? 'bg-light-on-primary/15 dark:bg-dark-on-primary/15'
                                        : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                                    }`}
                                  >
                                    {category.count}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>

                        <div className="mt-gutter-xs pt-gutter-xs border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-gutter-xs">
                          {isCustomCategorySelected && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCategory('all');
                                setIsCategoryMenuOpen(false);
                              }}
                              className="px-gutter-sm py-1.5 rounded-md font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                            >
                              Reset to All
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setIsCategoryMenuOpen(false);
                              setIsCategoriesModalOpen(true);
                            }}
                            className="ml-auto inline-flex items-center gap-1 px-gutter-sm py-1.5 rounded-md font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
                          >
                            <FolderCog className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Manage Categories</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Search + Add Website + Grid/List */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-start gap-gutter-sm lg:shrink-0">
                  <div className="w-full sm:w-80 lg:w-96">
                    <SearchBar
                      ref={searchInputRef}
                      value={searchQuery}
                      onChange={setSearchQuery}
                      onSearch={handleSearch}
                      isSearchingAI={isSearchingAI}
                      placeholder="Filter or describe what you need..."
                      suggestion={searchSuggestion}
                      onSuggestionClick={(suggestion) => {
                        setSearchQuery(suggestion);
                        setActiveSearchQuery(suggestion);
                        filterWebsites(suggestion, false, websites);
                      }}
                      isAIModeEnabled={isAIModeEnabled}
                      onAIModeToggle={() => {
                        const next = !isAIModeEnabled;
                        setIsAIModeEnabled(next);
                        if (next && searchQuery.trim()) {
                          setActiveSearchQuery(searchQuery.trim());
                          void filterWebsites(searchQuery.trim(), true, websites);
                        }
                      }}
                      filters={searchFilters}
                      onFiltersChange={handleFiltersChange}
                      parsedIntent={parsedIntent}
                    />
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-gutter-sm shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAddModalInitialUrl('');
                        setIsAddModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[40px] px-gutter-md py-1 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add</span>
                    </button>

                    <div
                      role="group"
                      aria-label="View layout"
                      className="inline-flex items-center p-0.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant"
                    >
                      <button
                        type="button"
                        onClick={() => setViewMode('grid')}
                        aria-pressed={viewMode === 'grid'}
                        aria-label="Grid view"
                        title="Grid view"
                        className={`inline-flex items-center justify-center w-10 h-10 sm:w-9 sm:h-9 rounded-sm transition-colors duration-state-change ${
                          viewMode === 'grid'
                            ? 'bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                        }`}
                      >
                        <Grid className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('list')}
                        aria-pressed={viewMode === 'list'}
                        aria-label="List view"
                        title="List view"
                        className={`inline-flex items-center justify-center w-10 h-10 sm:w-9 sm:h-9 rounded-sm transition-colors duration-state-change ${
                          viewMode === 'list'
                            ? 'bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                        }`}
                      >
                        <List className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Stream Meta Row & Profiling Action */}
              {profileMigrationExists === false && !hasActiveSearch && (
                <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Database upgrade pending: run <code className="font-mono text-mono-sm">supabase/migrations/20261228000000_baseline_and_functional_profiles.sql</code> in Supabase SQL Editor to enable pgvector hybrid search and functional profiling.
                  </p>
                </div>
              )}

              {profileMigrationExists && pendingProfileCount > 0 && !hasActiveSearch && (
                <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                    {isBackfilling && backfillProgress
                      ? `Profiling library for intent search: ${backfillProgress.done} of ${backfillProgress.total} analyzed`
                      : `${pendingProfileCount} saved website${pendingProfileCount === 1 ? '' : 's'} not profiled yet for functional search.`}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleBackfillProfiles()}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-gutter-md py-1 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 transition-opacity duration-state-change"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isBackfilling ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{isBackfilling ? 'Pause' : `Profile ${pendingProfileCount}`}</span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                    {filteredWebsites.length} website{filteredWebsites.length !== 1 ? 's' : ''}
                    {selectedCategory !== 'all' ? ` in ${selectedCategory === 'Favorites' ? 'Starred' : selectedCategory}` : ''}
                    {searchMeta && hasActiveSearch && isAIModeEnabled ? ` · ${searchMeta.latencyMs}ms` : ''}
                    {!dataLoaded ? ' (loading...)' : ''}
                  </p>
                  {selectedCategory !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('all')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                <div className="flex lg:hidden items-center gap-gutter-xs">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-md border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Export</span>
                  </button>
                </div>
              </div>

              {/* Websites Grid / List */}
              {loading && !dataLoaded ? (
                <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md' : 'space-y-gutter-sm'}>
                  {[...Array(6)].map((_, i) => (
                    <SkeletonCard key={i} viewMode={viewMode} />
                  ))}
                </div>
              ) : filteredWebsites.length === 0 && !isShowingSpecializedResults ? (
                <div className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl text-center">
                  <Grid className="h-8 w-8 mx-auto mb-gutter-md text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                  <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mb-1">
                    {activeSearchQuery
                      ? 'No matching websites in your archive'
                      : selectedCategory === 'Favorites'
                        ? 'No starred websites yet'
                        : selectedCategory !== 'all'
                          ? `No websites in "${selectedCategory}"`
                          : 'Your archive is empty'}
                  </h2>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-gutter-lg max-w-md mx-auto">
                    {activeSearchQuery
                      ? (isAIModeEnabled
                          ? 'None of your saved websites match those requirements. Try broadening constraints or running Instant Filter.'
                          : 'Try different keywords, or switch to Intent search to describe what the site does.')
                      : selectedCategory === 'Favorites'
                        ? 'Star important bookmarks from your library to pin them here.'
                        : selectedCategory !== 'all'
                          ? 'Save a link to this category or switch back to all websites.'
                          : 'Paste any URL into the quick-capture bar above or use the form below to save your first resource.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-gutter-sm">
                    {activeSearchQuery && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setActiveSearchQuery('');
                          }}
                          className="min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90"
                        >
                          Clear Search
                        </button>
                        {!isAIModeEnabled ? (
                          <button
                            type="button"
                            onClick={() => {
                              setIsAIModeEnabled(true);
                              void filterWebsites(activeSearchQuery, true, websites);
                            }}
                            className="min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline"
                          >
                            Try Intent Search
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setIsAIModeEnabled(false);
                              void filterWebsites(activeSearchQuery, false, websites);
                            }}
                            className="min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline"
                          >
                            Try Keyword Filter
                          </button>
                        )}
                      </>
                    )}
                    {!activeSearchQuery && selectedCategory !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setSelectedCategory('all')}
                        className="min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90"
                      >
                        Show All Websites
                      </button>
                    )}
                    {!activeSearchQuery && selectedCategory !== 'Favorites' && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddModalInitialUrl('');
                          setIsAddModalOpen(true);
                        }}
                        className="min-h-[44px] px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-light-outline dark:hover:border-dark-outline"
                      >
                        Save Website
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-gutter-xl animate-fade-in">
                  {/* Specialized Intent Search Results */}
                  {hasActiveSearch && isAIModeEnabled && searchMatches.length > 0 && (
                    <div className="space-y-gutter-sm">
                      <h2 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Best Matches ({searchMatches.length})
                      </h2>
                      <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch' : 'space-y-gutter-sm'}>
                        {searchMatches.slice(0, visibleCount).map((match) => (
                          <WebsiteCard
                            key={match.id}
                            website={match.website}
                            viewMode={viewMode}
                            onDelete={handleDeleteWebsite}
                            onView={handleViewWebsite}
                            onTogglePin={handleTogglePin}
                            matchInfo={match}
                            onResultClick={handleSearchResultClick}
                            onFeedback={handleSearchFeedback}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Closest Alternatives from Intent Search */}
                  {hasActiveSearch && isAIModeEnabled && searchAlternatives.length > 0 && (
                    <div className="pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant space-y-gutter-sm">
                      <h2 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Closest Alternatives in Your Archive ({searchAlternatives.length})
                      </h2>
                      <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch' : 'space-y-gutter-sm'}>
                        {searchAlternatives.map((alt) => (
                          <WebsiteCard
                            key={alt.id}
                            website={alt.website}
                            viewMode={viewMode}
                            onDelete={handleDeleteWebsite}
                            onView={handleViewWebsite}
                            onTogglePin={handleTogglePin}
                            matchInfo={alt}
                            onResultClick={handleSearchResultClick}
                            onFeedback={handleSearchFeedback}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Instant Filter Search Results */}
                  {hasActiveSearch && !isAIModeEnabled && filteredWebsites.length > 0 && (
                    <div className="space-y-gutter-sm">
                      <h2 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Search Results ({filteredWebsites.length})
                      </h2>
                      <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch' : 'space-y-gutter-sm'}>
                        {filteredWebsites.slice(0, visibleCount).map((website) => (
                          <WebsiteCard
                            key={website.id}
                            website={website}
                            viewMode={viewMode}
                            onDelete={handleDeleteWebsite}
                            onView={handleViewWebsite}
                            onTogglePin={handleTogglePin}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Other Non-Matching Websites during Search */}
                  {hasActiveSearch && nonMatchingWebsites.length > 0 && (
                    <div className="pt-gutter-lg border-t border-light-outline-variant dark:border-dark-outline-variant space-y-gutter-sm">
                      <h2 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Other Websites ({nonMatchingWebsites.length})
                      </h2>
                      <div className={`${viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch' : 'space-y-gutter-sm'} opacity-60`}>
                        {nonMatchingWebsites.slice(0, 9).map((website) => (
                          <WebsiteCard
                            key={website.id}
                            website={website}
                            viewMode={viewMode}
                            onDelete={handleDeleteWebsite}
                            onView={handleViewWebsite}
                            onTogglePin={handleTogglePin}
                          />
                        ))}
                      </div>
                      {nonMatchingWebsites.length > 9 && (
                        <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center pt-gutter-xs tabular-nums">
                          + {nonMatchingWebsites.length - 9} more outside search
                        </p>
                      )}
                    </div>
                  )}

                  {/* Pinned Section */}
                  {!hasActiveSearch && pinnedWebsites.length > 0 && (
                    <div className="space-y-gutter-sm">
                      <h2 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-gutter-xs">
                        <Star className="h-3.5 w-3.5 text-light-tertiary dark:text-dark-tertiary fill-current" aria-hidden="true" />
                        <span>Starred</span>
                      </h2>
                      <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch' : 'space-y-gutter-sm'}>
                        {pinnedWebsites.map((website) => (
                          <WebsiteCard
                            key={website.id}
                            website={website}
                            viewMode={viewMode}
                            onDelete={handleDeleteWebsite}
                            onView={handleViewWebsite}
                            onTogglePin={handleTogglePin}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Main Library Grid / List */}
                  {!hasActiveSearch && otherWebsites.length > 0 && (
                    <div className="space-y-gutter-sm">
                      {pinnedWebsites.length > 0 && (
                        <h2 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {selectedCategory === 'all' ? 'All Saved Resources' : selectedCategory === 'Favorites' ? 'Starred' : selectedCategory}
                        </h2>
                      )}
                      <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch' : 'space-y-gutter-sm'}>
                        {otherWebsites.slice(0, visibleCount).map((website) => (
                          <WebsiteCard
                            key={website.id}
                            website={website}
                            viewMode={viewMode}
                            onDelete={handleDeleteWebsite}
                            onView={handleViewWebsite}
                            onTogglePin={handleTogglePin}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Infinite Scroll Trigger & Loader */}
              {filteredWebsites.length > 0 && !loading && (
                <div
                  ref={observerTarget}
                  className="h-20 flex flex-col gap-2 items-center justify-center p-gutter-md"
                  style={{ opacity: visibleCount < filteredWebsites.length ? 1 : 0 }}
                >
                  {visibleCount < filteredWebsites.length && (
                    <>
                      <div className="animate-spin rounded-full h-5 w-5 border-2 border-light-outline-variant dark:border-dark-outline-variant border-t-light-primary dark:border-t-dark-primary" />
                      <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {loadingMessage || 'Loading more...'}
                      </span>
                    </>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Restrained Footer */}
      <footer className="border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-gutter-md sm:px-gutter-lg py-gutter-md">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-gutter-sm font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <div className="flex items-center gap-gutter-sm">
            <span>Memorai</span>
            <span aria-hidden="true">·</span>
            <span>Built by Ameya Bhagat</span>
          </div>
          <div className="flex items-center gap-gutter-md">
            <button
              type="button"
              onClick={() => setIsImportGuideOpen(true)}
              className="hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change"
            >
              Browser Extension Import
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change"
            >
              Export JSON
            </button>
          </div>
        </div>
      </footer>

      {/* Add Website Modal */}
      <AddWebsiteModal
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false);
          setAddModalInitialUrl('');
        }}
        onSuccess={(createdWebsite) => {
          void fetchWebsites();
          if (createdWebsite?.id) {
            void triggerBackgroundEnrich(createdWebsite.id);
          }
        }}
        categories={categories.map(c => c.name)}
        initialUrl={addModalInitialUrl}
        existingWebsites={websites}
      />

      {/* Website Details Modal */}
      {selectedWebsite && (
        <WebsiteDetailsModal
          website={selectedWebsite}
          isOpen={!!selectedWebsite}
          onClose={handleCloseDetailsModal}
          onUpdate={fetchWebsites}
          categories={categories.map(c => c.name)}
          allWebsites={websites}
          onViewRelated={(relatedWebsite) => setSelectedWebsite(relatedWebsite)}
        />
      )}

      {/* Manage Categories Modal */}
      {isCategoriesModalOpen && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-gutter-md z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCategoriesModalOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-categories-title"
        >
          <div className="w-full max-w-md rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant animate-fade-in">
            <div className="flex items-center justify-between px-gutter-lg py-gutter-md border-b border-light-outline-variant dark:border-dark-outline-variant">
              <h2 id="manage-categories-title" className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                Manage Categories
              </h2>
              <button
                type="button"
                onClick={() => setIsCategoriesModalOpen(false)}
                aria-label="Close modal"
                className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-gutter-lg">
              <CategoryManagement categories={categories} onCategoryChange={handleCategoryChange} />
            </div>
          </div>
        </div>
      )}

      {/* Browser Extension Import Guide Modal */}
      {isImportGuideOpen && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-gutter-md z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsImportGuideOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-guide-title"
        >
          <div className="w-full max-w-md rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant animate-fade-in">
            <div className="flex items-center justify-between px-gutter-lg py-gutter-md border-b border-light-outline-variant dark:border-dark-outline-variant">
              <h2 id="import-guide-title" className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                Import Browser Bookmarks
              </h2>
              <button
                type="button"
                onClick={() => setIsImportGuideOpen(false)}
                aria-label="Close modal"
                className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-gutter-lg space-y-gutter-md">
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Open the Memorai Chrome extension and select <span className="font-medium text-light-on-surface dark:text-dark-on-surface">Import Bookmarks</span> to bring your current browser bookmarks into your archive under the <span className="font-medium text-light-on-surface dark:text-dark-on-surface">Imported Bookmarks</span> category.
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsImportGuideOpen(false)}
                  className="min-h-[44px] sm:min-h-[36px] px-gutter-md py-1.5 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
