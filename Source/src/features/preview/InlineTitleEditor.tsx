import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useEditor } from '../../app/EditorContext';
import type { Title } from '../../types';
import { useInlineTitleEdit, type InlineTitleSession } from '../inspector/title/QuickTitleEditor';
import { formatOf, TITLE_TEXT_LIMIT } from '../inspector/title/titleFormat';
import { usePreview } from './context';

const textCase = { upper: 'uppercase', lower: 'lowercase', title: 'capitalize', '': 'none' };

/** Container-relative length for a size in 1080p title pixels. */
const titleLength = (pixels: number, scale: number) => `${(pixels / 1080) * 100 * scale}cqh`;

/** Close to the rendered title, so typing looks like editing the words on the picture. */
function textStyle(title: Title, scale: number): CSSProperties {
  const format = formatOf(title);
  const outline = format.outline.enabled && format.outline.width > 0;
  return {
    fontFamily: format.fontFamily || 'Segoe UI',
    fontWeight: format.bold === false ? 400 : format.bold ? 700 : 600,
    fontStyle: format.italic ? 'italic' : undefined,
    textDecoration: format.underline ? 'underline' : undefined,
    textTransform: textCase[
      format.textCase as keyof typeof textCase
    ] as CSSProperties['textTransform'],
    textAlign: (format.align || 'center') as CSSProperties['textAlign'],
    fontSize: titleLength(title.fontSize, scale),
    letterSpacing: titleLength(format.letterSpacing ?? 0, scale),
    lineHeight: format.lineSpacing ?? 1.2,
    color: title.color,
    WebkitTextStroke: outline
      ? `${titleLength(format.outline.width * 2, scale)} ${format.outline.color}`
      : undefined,
  };
}

/** Typing over a title in the player: Enter or clicking away keeps it, Escape cancels. */
export function InlineTitleEditor() {
  const session = useInlineTitleEdit();
  const { plan } = usePreview();
  if (!session || !plan) return null;
  return <InlineTitleField key={session.clipId} session={session} plan={plan} />;
}

function InlineTitleField({
  session,
  plan,
}: {
  session: InlineTitleSession;
  plan: { width: number; height: number };
}) {
  const { setTitleDraft } = useEditor();
  const field = useRef<HTMLTextAreaElement>(null);
  const finished = useRef(false);
  const [text, setText] = useState(session.title.text);
  const { box, title, clipId } = session;
  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  // The typed words replace the rendered ones until the edit ends.
  useEffect(() => {
    setTitleDraft({ clipId, title: { ...title, text: '' } });
    return () => setTitleDraft(null);
  }, [clipId]);
  const finish = (keep: boolean) => {
    if (finished.current) return;
    finished.current = true;
    if (keep && text !== title.text) session.save(text);
    else session.cancel();
  };
  return (
    <div className="inline-title-layer">
      <div
        className="inline-title-frame"
        style={{
          aspectRatio: plan.width / plan.height,
          width: `min(100cqw, 100cqh * ${plan.width / plan.height})`,
        }}
      >
        <div
          className="inline-title-box"
          style={{
            left: `${50 + (box.x / plan.width) * 100}%`,
            top: `${50 + (box.y / plan.height) * 100}%`,
            minWidth: `${(box.width / plan.width) * 100}%`,
            transform: `translate(-50%, -50%) rotate(${box.angle}rad)`,
          }}
        >
          <textarea
            ref={field}
            aria-label="Title text"
            value={text}
            maxLength={TITLE_TEXT_LIMIT}
            spellCheck={false}
            rows={1}
            style={textStyle(title, box.scale)}
            onChange={(event) => setText(event.target.value)}
            onBlur={() => finish(true)}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Escape') {
                event.preventDefault();
                finish(false);
              } else if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                finish(true);
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
