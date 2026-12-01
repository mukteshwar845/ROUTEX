import React, { useMemo, useState } from "react";
import hljs from "highlight.js";
import { Check, Copy, Download, Maximize2, X } from "lucide-react";

interface CodeBlockProps {
  language?: string;
  code: string;
}

const EXTENSION_MAP: Record<string, string> = {
  python: "py",
  py: "py",
  javascript: "js",
  js: "js",
  typescript: "ts",
  ts: "ts",
  tsx: "tsx",
  jsx: "jsx",
  java: "java",
  c: "c",
  cpp: "cpp",
  "c++": "cpp",
  html: "html",
  css: "css",
  sql: "sql",
  json: "json",
  bash: "sh",
  sh: "sh",
  shell: "sh",
};

export const CodeBlock: React.FC<CodeBlockProps> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const normalizedLang = (language || "text").toLowerCase();

  const highlightedLines = useMemo(() => {
    const cleanCode = code.replace(/\n$/, "");
    let html = "";
    try {
      if (normalizedLang && hljs.getLanguage(normalizedLang)) {
        html = hljs.highlight(cleanCode, { language: normalizedLang }).value;
      } else {
        html = hljs.highlightAuto(cleanCode).value;
      }
    } catch {
      html = cleanCode
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    }
    return html.split("\n");
  }, [code, normalizedLang]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const ext = EXTENSION_MAP[normalizedLang] || "txt";
    const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `routex-snippet.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderCodeTable = (maxHeightClass: string) => (
    <div className={`overflow-x-auto overflow-y-auto ${maxHeightClass} bg-[#141414] p-3 font-mono text-[13px] leading-6`}>
      <table className="w-full border-collapse">
        <tbody>
          {highlightedLines.map((lineHtml, idx) => (
            <tr key={idx} className="hover:bg-white/[0.03]">
              <td className="select-none pr-4 text-right text-xs text-neutral-500 w-10 align-top">
                {idx + 1}
              </td>
              <td
                className="whitespace-pre text-neutral-100 align-top"
                dangerouslySetInnerHTML={{ __html: lineHtml || " " }}
              />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <div className="my-3 overflow-hidden rounded-xl border border-border-subtle bg-[#141414]">
        <div className="flex items-center justify-between border-b border-border-subtle bg-[#1d1d1d] px-3.5 py-2 text-xs text-text-secondary">
          <span className="font-mono uppercase tracking-wider text-neutral-300">
            {normalizedLang || "code"}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-white/10 hover:text-white transition"
              title="Copy code"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-white/10 hover:text-white transition"
              title="Download code"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Download</span>
            </button>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-white/10 hover:text-white transition"
              title="Expand code view"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {renderCodeTable("max-h-[460px]")}
      </div>

      {expanded && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border-subtle bg-[#141414] shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle bg-[#1d1d1d] px-4 py-3">
              <span className="font-mono text-xs uppercase tracking-wider text-neutral-200">
                {normalizedLang} — Expanded View
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs text-neutral-200 hover:bg-white/10"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs text-neutral-200 hover:bg-white/10"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="rounded-md p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                  aria-label="Close expanded code view"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {renderCodeTable("flex-1")}
          </div>
        </div>
      )}
    </>
  );
};

