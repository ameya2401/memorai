import React, { useMemo, useRef, useState, useEffect } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import { Website } from '../types';
import { useTheme } from '../contexts/ThemeContext';
import { findRelatedWebsitesDetailed } from '../lib/recommender';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';

interface KnowledgeGraphProps {
  websites: Website[];
  onNodeClick: (website: Website) => void;
}

interface GraphNode {
  id: string;
  name: string;
  val: number;
  color: string;
  type: 'category' | 'website';
  data?: Website;
  x?: number;
  y?: number;
}

interface GraphLink {
  source: string;
  target: string;
  label?: string;
}

const KnowledgeGraph: React.FC<KnowledgeGraphProps> = ({ websites, onNodeClick }) => {
  const { isDarkMode } = useTheme();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fgRef = useRef<any>(null);
  const [containerDimensions, setContainerDimensions] = useState({ width: 800, height: 600 });
  const containerRef = useRef<HTMLDivElement>(null);
  const [isReady, setIsReady] = useState(false);
  const [graphMode, setGraphMode] = useState<'functional' | 'category'>('functional');

  const stringToColor = (str: string) => {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    const h = Math.abs(hash % 360);
    const s = 60;
    const l = isDarkMode ? 58 : 44;
    return `hsl(${h}, ${s}%, ${l}%)`;
  };

  const graphData = useMemo(() => {
    const nodes: GraphNode[] = [];
    const links: GraphLink[] = [];

    if (graphMode === 'category') {
      const categories = new Set<string>();
      websites.forEach((w) => {
        const cat = w.category || 'Uncategorized';
        categories.add(cat);
        nodes.push({
          id: w.id,
          name: w.title,
          val: 5,
          color: isDarkMode ? '#E4E4E7' : '#27272A',
          type: 'website',
          data: w,
        });
      });

      categories.forEach((cat) => {
        nodes.push({
          id: `cat-${cat}`,
          name: cat,
          val: 14,
          color: stringToColor(cat),
          type: 'category',
        });
      });

      websites.forEach((w) => {
        const cat = w.category || 'Uncategorized';
        links.push({
          source: `cat-${cat}`,
          target: w.id,
        });
      });

      return { nodes, links };
    }

    // Functional mode: connect websites directly by shared alternatives, tech stack, and purpose similarity
    const degreeCount = new Map<string, number>();
    const edgeSet = new Set<string>();
    const limitedSites = websites.slice(0, 180);

    for (const site of limitedSites) {
      const related = findRelatedWebsitesDetailed(site, limitedSites, 3);
      for (const rel of related) {
        const pairKey = [site.id, rel.website.id].sort().join('::');
        if (edgeSet.has(pairKey)) continue;
        edgeSet.add(pairKey);
        links.push({
          source: site.id,
          target: rel.website.id,
          label: rel.reasons[0] || '',
        });
        degreeCount.set(site.id, (degreeCount.get(site.id) || 0) + 1);
        degreeCount.set(rel.website.id, (degreeCount.get(rel.website.id) || 0) + 1);
      }
    }

    for (const site of limitedSites) {
      const degree = degreeCount.get(site.id) || 0;
      nodes.push({
        id: site.id,
        name: site.title,
        val: Math.min(12, 4 + degree * 1.3),
        color: site.resource_type
          ? stringToColor(site.resource_type)
          : (isDarkMode ? '#F59E0B' : '#B45309'),
        type: 'website',
        data: site,
      });
    }

    return { nodes, links };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [websites, isDarkMode, graphMode]);

  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        setContainerDimensions({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    };

    window.addEventListener('resize', updateDimensions);
    updateDimensions();

    const timer = setTimeout(() => setIsReady(true), 100);

    return () => {
      window.removeEventListener('resize', updateDimensions);
      clearTimeout(timer);
    };
  }, []);

  if (websites.length === 0) {
    return (
      <div className="flex items-center justify-center w-full h-full min-h-[500px] rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
        <div className="text-center px-gutter-md">
          <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface mb-1">
            No websites to visualize
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Save websites or adjust your filter to explore the knowledge graph.
          </p>
        </div>
      </div>
    );
  }

  const handleZoomIn = () => {
    fgRef.current?.zoom(fgRef.current.zoom() * 1.2, 400);
  };

  const handleZoomOut = () => {
    fgRef.current?.zoom(fgRef.current.zoom() / 1.2, 400);
  };

  const handleCenter = () => {
    fgRef.current?.zoomToFit(400);
  };

  return (
    <div
      className="relative w-full h-full min-h-[500px] rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container dark:bg-dark-surface-container overflow-hidden"
      ref={containerRef}
    >
      {isReady && containerDimensions.width > 0 && (
        <ForceGraph2D
          ref={fgRef}
          width={containerDimensions.width}
          height={containerDimensions.height}
          graphData={graphData}
          nodeLabel={(node: GraphNode) => {
            if (node.type === 'website' && node.data?.primary_purpose) {
              return `${node.name}: ${node.data.primary_purpose}`;
            }
            return node.name;
          }}
          linkLabel={(link: GraphLink) => link.label || ''}
          backgroundColor={isDarkMode ? '#16161A' : '#FFFFFF'}
          linkColor={() => (isDarkMode ? 'rgba(255,255,255,0.16)' : 'rgba(9,9,11,0.14)')}
          nodeCanvasObject={(node, ctx, globalScale) => {
            const label = node.name;
            const fontSize = node.type === 'category' ? 14 / globalScale : 10 / globalScale;
            const radius = node.val;
            const x = node.x || 0;
            const y = node.y || 0;

            ctx.beginPath();
            ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
            ctx.fillStyle = node.color;
            ctx.fill();

            if (node.type === 'category' || globalScale > 1.35) {
              ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.22)' : 'rgba(9,9,11,0.14)';
              ctx.lineWidth = 1 / globalScale;
              ctx.stroke();

              ctx.font = `600 ${fontSize}px "Space Grotesk", sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillStyle = isDarkMode ? '#F4F4F5' : '#09090B';
              ctx.fillText(label.slice(0, 32), x, y + radius + fontSize);
            }
          }}
          nodePointerAreaPaint={(node, color, ctx) => {
            const x = node.x || 0;
            const y = node.y || 0;
            const radius = node.val;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
            ctx.fill();
          }}
          onNodeClick={(node: GraphNode) => {
            if (node.type === 'website' && node.data) {
              onNodeClick(node.data);
            } else if (node.type === 'category' && typeof node.x === 'number' && typeof node.y === 'number') {
              fgRef.current?.centerAt(node.x, node.y, 1000);
              fgRef.current?.zoom(3, 1000);
            }
          }}
          cooldownTicks={100}
          onEngineStop={() => fgRef.current?.zoomToFit(400)}
          linkDirectionalParticles={isDarkMode ? 1 : 0}
          linkDirectionalParticleWidth={2}
          linkDirectionalParticleSpeed={0.005}
        />
      )}

      <div className="absolute top-gutter-md right-gutter-md flex items-center gap-1 p-1 rounded-md bg-light-surface-container-low/95 dark:bg-dark-surface-container-low/95 border border-light-outline-variant dark:border-dark-outline-variant">
        <button
          type="button"
          onClick={() => setGraphMode('functional')}
          aria-pressed={graphMode === 'functional'}
          className={`px-2.5 py-1 rounded-sm font-label text-label-sm transition-colors duration-state-change ${
            graphMode === 'functional'
              ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
          }`}
        >
          Functional Links
        </button>
        <button
          type="button"
          onClick={() => setGraphMode('category')}
          aria-pressed={graphMode === 'category'}
          className={`px-2.5 py-1 rounded-sm font-label text-label-sm transition-colors duration-state-change ${
            graphMode === 'category'
              ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
          }`}
        >
          Categories
        </button>
      </div>

      <div className="absolute bottom-gutter-md right-gutter-md flex flex-col gap-gutter-sm">
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Zoom in graph"
          className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
        >
          <ZoomIn className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Zoom out graph"
          className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
        >
          <ZoomOut className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={handleCenter}
          aria-label="Fit graph to view"
          className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change"
        >
          <Maximize2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="absolute top-gutter-md left-gutter-md px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-low/95 dark:bg-dark-surface-container-low/95 border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant pointer-events-none tabular-nums">
        {graphData.nodes.length} nodes · {graphData.links.length} links
      </div>
    </div>
  );
};

export default KnowledgeGraph;
