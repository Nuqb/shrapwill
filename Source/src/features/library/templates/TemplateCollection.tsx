import { FavoriteCard, useFavoriteFilter } from '../Favorites';
import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useEditor } from '../../../app/EditorContext';
import {
  loadTemplateLibrary,
  type TemplateEntry,
  type TemplateLibrary,
} from '../../../services/desktop/templates';
import type { LibraryCategory } from '../../../services/desktop/libraryTypes';
import { useLibraryDrag } from '../../libraryDrag/LibraryDragProvider';
import { CategoryNavigation } from '../CategoryNavigation';
import { visibleItems } from '../local/catalog';
import { useIncrementalCount, useLocalLibrary } from '../local/useLocalLibrary';

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${Math.round(seconds % 60)
    .toString()
    .padStart(2, '0')}`;

/** The template's cells drawn as numbered outlines. */
function LayoutDiagram({ diagram }: { diagram: NonNullable<TemplateEntry['diagram']> }) {
  const [w, h] = diagram.aspect;
  const width = 160;
  const height = (width * h) / w;
  return (
    <svg className="template-diagram" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {diagram.cells.map((cell) => {
        const points = cell.points.map(([x, y]) => [x * width, y * height]);
        const xs = points.map((p) => p[0]);
        const ys = points.map((p) => p[1]);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        return (
          <g key={cell.index}>
            <polygon points={points.map((p) => p.join(',')).join(' ')} />
            <text x={cx} y={cy}>
              {cell.index}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function TemplateCard({ template }: { template: TemplateEntry }) {
  const { insertTemplate, previewTemplate } = useEditor();
  const drag = useLibraryDrag();
  return (
    <div
      className="preset-card template-preset"
      title={template.name}
      onClick={() => void previewTemplate(template.id, template.name)}
      onDoubleClick={() => void insertTemplate(template.id)}
      onClickCapture={drag.captureClick}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if ((e.target as Element).closest('.add-media')) return;
        drag.start(e, {
          type: 'template',
          id: template.id,
          name: template.name,
          kind: 'video',
          duration: template.duration,
        });
      }}
    >
      <div className="preset-art template-art">
        {template.diagram && <LayoutDiagram diagram={template.diagram} />}
        <span className="template-badge duration">{clock(template.duration)}</span>
      </div>
      <button
        className="add-media"
        aria-label={`Add ${template.name} to timeline`}
        title="Add to timeline"
        onClick={(e) => {
          e.stopPropagation();
          void insertTemplate(template.id);
        }}
      >
        <Plus size={13} />
      </button>
      <strong>{template.name}</strong>
    </div>
  );
}

function TemplateResults({ library }: { library: TemplateLibrary }) {
  const { search } = useEditor();
  const [category, setCategory] = useState<LibraryCategory | null>(null);
  const matchesFavorite = useFavoriteFilter('templates');
  const visible = useMemo(
    () =>
      visibleItems(library.templates, library.categories, category, search).filter((item) =>
        matchesFavorite(item.id),
      ),
    [library, category, search, matchesFavorite],
  );
  const { count, sentinel } = useIncrementalCount(visible.length, `${category?.id}:${search}`, 60);
  return (
    <div className="preset-collection sidebar-categories template-collection">
      <CategoryNavigation
        label="Templates"
        categories={library.categories}
        selected={category?.id || 'all'}
        onSelect={setCategory}
      />
      <div className="preset-results">
        <p className="preset-count" aria-live="polite">
          {visible.length} of {library.templates.length} templates
        </p>
        {visible.length ? (
          <div className="preset-grid template-grid">
            {visible.slice(0, count).map((template) => (
              <FavoriteCard
                scope="templates"
                key={template.id}
                id={template.id}
                name={template.name}
              >
                <TemplateCard template={template} />
              </FavoriteCard>
            ))}
            {count < visible.length && <div ref={sentinel} className="sticker-more" />}
          </div>
        ) : (
          <p className="preset-empty">
            {search.trim()
              ? 'No templates match this search in this category.'
              : 'No templates are available in this category.'}
          </p>
        )}
      </div>
    </div>
  );
}

export function TemplateCollection() {
  const state = useLocalLibrary('templates', loadTemplateLibrary);
  if (state.status === 'ready') return <TemplateResults library={state.library} />;
  return (
    <p className="preset-empty sticker-status">
      {state.status === 'loading'
        ? 'Loading templates…'
        : state.status === 'error'
          ? `The template library could not be read. ${state.message}`
          : 'Templates are available in the desktop app.'}
    </p>
  );
}
