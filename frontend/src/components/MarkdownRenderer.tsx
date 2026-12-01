import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { CodeBlock } from "@/components/CodeBlock";

interface MarkdownRendererProps {
  content: string;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  return (
    <div className="prose prose-invert max-w-none text-[15px] leading-7 text-text-primary break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-([^\s]+)/.exec(className || "");
            const raw = String(children ?? "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return <CodeBlock language={match?.[1]} code={raw} />;
            }
            return (
              <code
                className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[13px] text-cyan-300"
                {...props}
              >
                {children}
              </code>
            );
          },
          h1: ({ children }) => <h1 className="mt-5 mb-3 text-xl font-semibold text-text-primary">{children}</h1>,
          h2: ({ children }) => <h2 className="mt-5 mb-2.5 text-lg font-semibold text-text-primary">{children}</h2>,
          h3: ({ children }) => <h3 className="mt-4 mb-2 text-base font-semibold text-text-primary">{children}</h3>,
          p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="mb-3 list-disc space-y-1 pl-6">{children}</ul>,
          ol: ({ children }) => <ol className="mb-3 list-decimal space-y-1 pl-6">{children}</ol>,
          blockquote: ({ children }) => (
            <blockquote className="my-3 border-l-2 border-violet-500/70 pl-4 italic text-text-secondary">
              {children}
            </blockquote>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-400 underline decoration-cyan-400/40 hover:decoration-cyan-400"
            >
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-xl border border-border-subtle">
              <table className="w-full border-collapse text-left text-sm">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-bg-card text-text-primary">{children}</thead>,
          th: ({ children }) => (
            <th className="border-b border-border-subtle px-3.5 py-2 font-medium">{children}</th>
          ),
          td: ({ children }) => (
            <td className="border-b border-border-subtle/60 px-3.5 py-2 text-text-secondary">{children}</td>
          ),
          hr: () => <hr className="my-4 border-border-subtle" />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

