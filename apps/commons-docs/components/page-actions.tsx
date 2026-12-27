'use client';

import { useState } from 'react';
import { Check, Copy, FileText, SquarePen } from 'lucide-react';

const SOURCE = 'https://github.com/Arttribute/agent-commons/edit/main/apps/commons-docs/content/docs';
const ACTION =
  'inline-flex items-center gap-1.5 rounded-md border border-fd-border bg-fd-card px-2 py-1 font-space text-[11px] font-medium text-fd-muted-foreground transition-colors hover:border-fd-foreground/20 hover:text-fd-foreground';

/**
 * Every page can be handed to an assistant or opened in an editor. Both are one
 * click, and neither should draw the eye away from the first paragraph.
 */
export function PageActions({ markdown, url, file }: { markdown: string; url: string; file: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="not-prose mb-9 flex flex-wrap items-center gap-1.5">
      <button onClick={copy} className={ACTION} type="button">
        {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
        {copied ? 'Copied' : 'Copy page'}
      </button>
      <a href={url} className={ACTION}>
        <FileText className="size-3" />
        View as Markdown
      </a>
      <a href={`${SOURCE}/${file}`} target="_blank" rel="noopener noreferrer" className={ACTION}>
        <SquarePen className="size-3" />
        Edit
      </a>
    </div>
  );
}
