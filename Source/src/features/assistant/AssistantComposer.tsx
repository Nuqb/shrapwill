import { useEffect, type RefObject } from 'react';
import { SendHorizontal, Square } from 'lucide-react';
import { useAssistantControls } from './AssistantContext';

/** The tallest the message box grows before it scrolls, in pixels. */
const MAX_HEIGHT = 180;

/** The message box. Enter sends; Shift + Enter starts a new line. While the agent works,
 * the send button becomes Stop and the next message can be written. */
export function AssistantComposer({
  disabled,
  draft,
  setDraft,
  box,
}: {
  disabled: boolean;
  draft: string;
  setDraft: (text: string) => void;
  box: RefObject<HTMLTextAreaElement | null>;
}) {
  const { send, stop, running } = useAssistantControls();
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }, [draft, box]);
  useEffect(() => {
    if (!disabled) box.current?.focus();
  }, [disabled, box]);
  const ready = !disabled && !running && !!draft.trim();
  const submit = () => {
    if (!ready) return;
    void send(draft.trim());
    setDraft('');
  };
  return (
    <form
      className="assistant-composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="assistant-composer-box">
        <textarea
          ref={box}
          aria-label="Message Henry"
          placeholder={disabled ? 'Turn on Henry in Settings' : 'Describe an edit…'}
          rows={1}
          value={draft}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            submit();
          }}
        />
        {running ? (
          <button
            type="button"
            className="assistant-stop"
            title="Stop"
            aria-label="Stop"
            onClick={stop}
          >
            <Square size={10} fill="currentColor" /> Stop
          </button>
        ) : (
          <button
            type="submit"
            className="assistant-send"
            title="Send (Enter)"
            aria-label="Send"
            disabled={!ready}
          >
            <SendHorizontal size={15} />
          </button>
        )}
      </div>
      {!disabled && (
        <small className="assistant-hint">
          {running
            ? 'Henry is working. You can write your next message.'
            : 'Enter to send · Shift + Enter for a new line'}
        </small>
      )}
    </form>
  );
}
