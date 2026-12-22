import React from 'react';

interface SkeletonCardProps {
  viewMode: 'grid' | 'list' | 'graph';
}

const SkeletonCard: React.FC<SkeletonCardProps> = ({ viewMode }) => {
  const shimmerClass = 'animate-pulse bg-light-surface-container-high dark:bg-dark-surface-container-high';

  if (viewMode === 'list') {
    return (
      <div className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md">
        <div className="flex items-center gap-gutter-sm">
          <div className={`w-9 h-9 rounded-md shrink-0 ${shimmerClass}`} />
          <div className="flex-1 min-w-0 space-y-2">
            <div className={`h-4 w-2/3 rounded-sm ${shimmerClass}`} />
            <div className={`h-3 w-1/3 rounded-sm ${shimmerClass}`} />
          </div>
          <div className={`h-6 w-20 rounded-full shrink-0 ${shimmerClass}`} />
          <div className={`h-3 w-14 rounded-sm shrink-0 ${shimmerClass}`} />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-gutter-md">
      <div className="flex items-start gap-gutter-sm">
        <div className={`w-9 h-9 rounded-md shrink-0 ${shimmerClass}`} />
        <div className="min-w-0 flex-1 space-y-2">
          <div className={`h-4 w-3/4 rounded-sm ${shimmerClass}`} />
          <div className={`h-3 w-1/2 rounded-sm ${shimmerClass}`} />
        </div>
      </div>
      <div className="flex items-center justify-between pt-1">
        <div className={`h-5 w-20 rounded-full ${shimmerClass}`} />
        <div className={`h-3 w-12 rounded-sm ${shimmerClass}`} />
      </div>
    </div>
  );
};

export default SkeletonCard;
