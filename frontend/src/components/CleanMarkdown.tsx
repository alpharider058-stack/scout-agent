import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface CleanMarkdownProps {
  content: string;
}

/**
 * Normalizes messy raw LLM text before rendering while preserving real GFM tables,
 * headings, bold emphasis, lists, and links.
 */
function normalizeOutput(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    // Remove stray decorative bullet/emoji prefixes only when safe
    .replace(/^[ \t]*[•·▪▸►→]+[ \t]+/gm, '- ')
    // Collapse 3+ blank lines
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Strips markdown punctuation for short status/process lines inside the drawer. */
export function stripRawSymbols(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[|*_~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function CleanMarkdown({ content }: CleanMarkdownProps) {
  const normalized = normalizeOutput(content);

  return (
    <div className="scout-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className="scout-table-wrap apple-scroll">
              <table>{children}</table>
            </div>
          ),
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
