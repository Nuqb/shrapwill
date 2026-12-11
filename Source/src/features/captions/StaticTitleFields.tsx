import type { ReactNode } from 'react';
import { useEditor } from '../../app/EditorContext';
import { fpsOf, type Properties, type StaticTitle } from '../../types';
import { AnimationPanel } from '../inspector/AnimationPanel';
import { TitleVideoTab } from '../inspector/title/TitleInspector';
import { TitleLayout } from '../inspector/title/TitleLayout';
import type { TitleAlign, TitleGridAnchor } from '../inspector/title/TitleFields';
import { withFormat } from '../inspector/title/titleFormat';
import { TitlePaintAndPath } from '../inspector/title/TitleStyleSections';
import { TitleTypography } from '../inspector/title/TitleText';
import { titlePicture, titleProperties } from './titlePicture';

export const staticTitleTabs = ['Titles', 'Video', 'Animation'];

type Props = {
  /** One of `staticTitleTabs`. */
  tab: string;
  value: StaticTitle;
  disabled?: boolean;
  /** Shows a change while it is being made. */
  setValue: (value: StaticTitle) => void;
  /** Keeps a finished change. */
  commit: (value: StaticTitle) => void;
  /** Shown above the typography on the Titles tab. */
  children?: ReactNode;
};

/**
 * The title panel for a saved text style: the same Titles, Video and Animation settings a
 * title clip has. Text track defaults and voice profiles both use it.
 */
export function StaticTitleFields({
  tab,
  value,
  disabled = false,
  setValue,
  commit,
  children,
}: Props) {
  const { p } = useEditor();
  const form = {
    title: value.title,
    disabled,
    onChange: (title: StaticTitle['title']) => setValue({ ...value, title }),
    onCommit: (title: StaticTitle['title']) => commit({ ...value, title }),
    align: (align: TitleAlign, verticalAnchor: TitleGridAnchor) =>
      commit({
        ...value,
        x: 0,
        y: 0,
        title: withFormat(value.title, { align, verticalAnchor, vertical: null }),
      }),
  };
  const withPicture = (props: Properties) => ({
    ...value,
    x: props.x,
    y: props.y,
    picture: titlePicture(props, fpsOf(p.fps)),
  });
  const commitPicture = (props: Properties) => commit(withPicture(props));
  const pictureForm = {
    value: titleProperties(value),
    disabled,
    onChange: (props: Properties) => setValue(withPicture(props)),
    onCommit: commitPicture,
  };
  if (tab === 'Video') return <TitleVideoTab picture={pictureForm} />;
  if (tab === 'Animation') {
    return (
      <AnimationPanel
        title
        duration={Math.max(1, Math.round(value.seconds * fpsOf(p.fps)))}
        fps={p.fps}
        form={pictureForm}
        applyTitle={async (props) => commitPicture(props)}
      />
    );
  }
  return (
    <>
      <div className="text-track-settings title-text-panel">
        {children}
        <TitleTypography form={form} />
      </div>
      <TitleLayout form={form} />
      <TitlePaintAndPath form={form} />
    </>
  );
}
