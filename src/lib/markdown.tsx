"use client";

import React from "react";
import { cn } from "@/lib/utils";

// Sanitized-by-construction markdown renderer: text is never injected as raw HTML,
// React escapes every string node. Links are restricted to http(s).

const INLINE_RE =
  /(\*\*|__)([\s\S]+?)\1|\*([\s\S]+?)\*|`([^`]+)`|~~([\s\S]+?)~~|!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)/g;

function renderInline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = new RegExp(INLINE_RE.source, "g");
  let last = 0;
  let i = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${keyBase}-${i++}`;
    if (m[2] !== undefined) {
      out.push(
        <strong key={k} className="font-semibold">
          {renderInline(m[2], k)}
        </strong>
      );
    } else if (m[3] !== undefined) {
      out.push(<em key={k}>{renderInline(m[3], k)}</em>);
    } else if (m[4] !== undefined) {
      out.push(
        <code key={k} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">
          {m[4]}
        </code>
      );
    } else if (m[5] !== undefined) {
      out.push(<del key={k}>{renderInline(m[5], k)}</del>);
    } else if (m[7] !== undefined) {
      const url = m[8];
      if (/^https?:\/\//i.test(url)) {
        out.push(<img key={k} src={url} alt={m[7]} className="my-2 max-w-full rounded-xl" loading="lazy" />);
      } else out.push(m[0]);
    } else if (m[9] !== undefined) {
      const url = m[10];
      if (/^https?:\/\//i.test(url)) {
        out.push(
          <a key={k} href={url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline underline-offset-2 hover:opacity-80">
            {renderInline(m[9], k)}
          </a>
        );
      } else out.push(m[0]);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Heading({ level, children }: { level: number; children: React.ReactNode }) {
  const cls =
    level === 1
      ? "text-2xl font-bold"
      : level === 2
        ? "text-xl font-bold"
        : level === 3
          ? "text-lg font-semibold"
          : "text-base font-semibold";
  return <p className={cn(cls, "text-ink")}>{children}</p>;
}

function Table({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr>
            {head.map((c, i) => (
              <th key={i} className="border border-line bg-slate-50 px-3 py-1.5 text-left font-semibold">
                {renderInline(c, `th-${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, ri) => (
            <tr key={ri}>
              {r.map((c, ci) => (
                <td key={ci} className="border border-line px-3 py-1.5 align-top">
                  {renderInline(c, `td-${ri}-${ci}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LIST_ITEM_RE = /^\s*[-*+]\s+/;
const OL_ITEM_RE = /^\s*\d+[.)]\s+/;
const SEPARATOR_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}

function parseBlocks(text: string, keyBase: string): React.ReactNode[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  let bi = 0;
  const key = () => `${keyBase}-b${bi++}`;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // fenced code
    if (/^```/.test(line.trim())) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        buf.push(lines[i]);
        i++;
      }
      i++; // closing fence
      out.push(
        <pre key={key()} className="overflow-x-auto rounded-xl bg-slate-900 p-4 text-[13px] leading-relaxed text-slate-100">
          <code>{buf.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // heading
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push(<Heading key={key()} level={h[1].length}>{renderInline(h[2], key())}</Heading>);
      i++;
      continue;
    }

    // hr
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push(<hr key={key()} className="border-line" />);
      i++;
      continue;
    }

    // blockquote
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      out.push(
        <blockquote key={key()} className="rounded-r-lg border-l-4 border-accent/50 bg-accentsoft px-4 py-2 text-slate-700">
          {parseBlocks(buf.join("\n"), key())}
        </blockquote>
      );
      continue;
    }

    // table
    if (line.trim().startsWith("|") && i + 1 < lines.length && SEPARATOR_RE.test(lines[i + 1])) {
      const rows: string[][] = [splitRow(line)];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      out.push(<Table key={key()} rows={rows} />);
      continue;
    }

    // unordered list
    if (LIST_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && LIST_ITEM_RE.test(lines[i])) {
        items.push(lines[i].replace(LIST_ITEM_RE, ""));
        i++;
      }
      out.push(
        <ul key={key()} className="list-disc space-y-1 pl-6">
          {items.map((it, ii) => (
            <li key={ii}>{renderInline(it, `${key()}-${ii}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // ordered list
    if (OL_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && OL_ITEM_RE.test(lines[i])) {
        items.push(lines[i].replace(OL_ITEM_RE, ""));
        i++;
      }
      out.push(
        <ol key={key()} className="list-decimal space-y-1 pl-6">
          {items.map((it, ii) => (
            <li key={ii}>{renderInline(it, `${key()}-${ii}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // paragraph
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i].trim()) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !LIST_ITEM_RE.test(lines[i]) &&
      !OL_ITEM_RE.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    out.push(
      <p key={key()} className="whitespace-pre-wrap">
        {buf.map((l, li) => (
          <React.Fragment key={li}>
            {li > 0 && <br />}
            {renderInline(l, `${key()}-${li}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }
  return out;
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  return <div className={cn("space-y-3 text-[15px] leading-relaxed text-slate-800", className)}>{parseBlocks(text, "md")}</div>;
}
