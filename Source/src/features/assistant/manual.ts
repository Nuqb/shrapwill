// The agent's manual: the Markdown topics in docs/assistant, bundled at build time.
const files = import.meta.glob<string>('../../../docs/assistant/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});

export type ManualTopic = { id: string; title: string; text: string };

export const manualTopics: ManualTopic[] = Object.entries(files)
  .map(([path, text]) => ({
    id: path.split('/').pop()!.replace(/\.md$/, ''),
    title: /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? path,
    text,
  }))
  .sort((a, b) => a.id.localeCompare(b.id));

export function manualTopic(id: string) {
  return manualTopics.find((topic) => topic.id === id.replace(/\.md$/, ''));
}

/** One line per topic, for the system prompt. */
export const manualIndex = () =>
  manualTopics.map((topic) => `- ${topic.id}: ${topic.title}`).join('\n');
