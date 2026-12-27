import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { openAttachment } from "../lib/attachmentViewer";
import { base } from "../lib/base";
import { GFM_OPTIONS } from "../lib/notePreview";

// Notes quote outside sources, so raw HTML is shown as text, images are never
// fetched, and links may only go to the web or to Kin's own notes, people and files.
const ALLOWED_URL =
  /^(https?:\/\/\S+|\/inbox\?note=[1-9]\d*|\/people\/[\p{L}\p{M}\p{N}-]+|\/uploads\/[\w-]+(\.[a-z0-9]+)?)$/iu;

function allowedUrl(url: string): string | undefined {
  if (!url.startsWith("/")) return ALLOWED_URL.test(url) ? url : undefined;
  try {
    // The parser percent-encodes slugs such as /people/анна.
    const path = decodeURI(url);
    return ALLOWED_URL.test(path) ? path : undefined;
  } catch {
    return undefined;
  }
}

const Heading: Components["h1"] = ({ children }) => (
  <h4 className="font-semibold text-ink">{children}</h4>
);

const components: Components = {
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  a: ({ href, children }) =>
    href ? (
      <a
        href={href.startsWith("/") ? base + href : href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          // A click with a modifier key still opens a tab, as for any link.
          if (!href.startsWith("/uploads/") || e.metaKey || e.ctrlKey) return;
          e.preventDefault();
          openAttachment({
            name: e.currentTarget.textContent || "Attachment",
            url: base + href,
            downloadUrl: base + href,
          });
        }}
        className="text-leaf underline decoration-leaf/40 underline-offset-2 hover:text-leaf-dark hover:decoration-leaf-dark"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ alt }) => <span>{alt}</span>,
  ul: ({ children }) => <ul className="list-disc pl-5">{children}</ul>,
  ol: ({ start, children }) => (
    <ol start={start} className="list-decimal pl-5">
      {children}
    </ol>
  ),
  blockquote: ({ children }) => (
    <blockquote className="space-y-[0.75em] border-l-2 border-line-strong pl-3 italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="border-line" />,
  code: ({ children }) => (
    <code className="rounded bg-hover px-1">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="overflow-x-auto rounded bg-hover p-2 [&>code]:p-0">
      {children}
    </pre>
  ),
  // Wide tables scroll by themselves, so words are not broken to fit.
  table: ({ children }) => (
    <div className="overflow-x-auto [overflow-wrap:normal]">
      <table className="border-collapse text-left">{children}</table>
    </div>
  ),
  th: ({ style, children }) => (
    <th
      style={style}
      className="border-b border-line-strong py-1 pr-4 align-bottom font-semibold text-ink last:pr-0"
    >
      {children}
    </th>
  ),
  td: ({ style, children }) => (
    <td
      style={style}
      className="min-w-24 border-b border-line-soft py-1 pr-4 align-top last:pr-0"
    >
      {children}
    </td>
  ),
};

export function NoteBody({ text }: { text: string }) {
  return (
    <div className="space-y-[0.75em] [overflow-wrap:anywhere]">
      <Markdown
        remarkPlugins={[[remarkGfm, GFM_OPTIONS], remarkBreaks]}
        urlTransform={allowedUrl}
        components={components}
      >
        {text}
      </Markdown>
    </div>
  );
}
