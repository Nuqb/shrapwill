import { list, obj, readList, readString, str } from './schema';
import type { Capability } from './types';

export const conversationCapabilities: Capability[] = [
  {
    name: 'ask_user',
    domain: 'conversation',
    description:
      'Asks the user a question and waits for the answer, when a request is ambiguous or needs a choice only they can make (such as which clip, a file path, or a style). Offer short options when there are clear choices.',
    schema: obj(
      {
        question: str('One short question.'),
        options: list('Up to 4 short answers to offer.', { type: 'string' }),
      },
      ['question'],
    ),
    risk: 'safe',
    chatOnly: 'Outside AI apps ask the user in their own chat, so they do not need this tool.',
    run: async (ctx, input) => {
      const options = input.options === undefined ? [] : readList<string>(input, 'options');
      const answer = await ctx.ask({
        question: readString(input, 'question'),
        options: options.filter((o) => typeof o === 'string').slice(0, 4),
      });
      return `The user answered: ${answer}`;
    },
  },
];
