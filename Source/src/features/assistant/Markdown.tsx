import { Fragment } from 'react';
import { parseMarkdown, type Block, type Inline } from './replyFormat';

function Runs({ runs }: { runs: Inline[] }) {
  return runs.map((run, index) => {
    if (run.kind === 'bold') return <strong key={index}>{run.text}</strong>;
    if (run.kind === 'italic') return <em key={index}>{run.text}</em>;
    if (run.kind === 'code') return <code key={index}>{run.text}</code>;
    return <Fragment key={index}>{run.text}</Fragment>;
  });
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case 'heading':
      return (
        <p className="assistant-md-heading">
          <Runs runs={block.text} />
        </p>
      );
    case 'code':
      return <pre className="assistant-md-code">{block.text}</pre>;
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';
      return (
        <List>
          {block.items.map((item, index) => (
            <li key={index}>
              <Runs runs={item} />
            </li>
          ))}
        </List>
      );
    }
    case 'paragraph':
      return (
        <p>
          {block.lines.map((line, index) => (
            <Fragment key={index}>
              {index > 0 && <br />}
              <Runs runs={line} />
            </Fragment>
          ))}
        </p>
      );
  }
}

/** An agent reply with its formatting shown. */
export function Markdown({ text }: { text: string }) {
  return parseMarkdown(text).map((block, index) => <BlockView key={index} block={block} />);
}
