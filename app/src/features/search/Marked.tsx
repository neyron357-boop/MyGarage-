import { splitWords, wordMatches, type Term } from '../../domain/search';

/** The text with the words the query found highlighted (the jobs' search, the invoices' — v1.77). */
export function Marked({ text, terms }: { text: string; terms: Term[] }) {
  return (
    <>
      {splitWords(text).map((part, i) =>
        i % 2 === 1 && wordMatches(part, terms) ? (
          <mark key={i} className="search-mark">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}
