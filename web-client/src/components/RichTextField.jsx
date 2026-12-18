import React, { useMemo, useRef, useState } from 'react';

const RAW_HTML_RE = /<\s*\/?\s*[a-zA-Z!][a-zA-Z0-9:-]*[^>]*>|<!--/;
const DANGEROUS_SCHEME_RE = /\b(javascript|vbscript|data)\s*:|\bon[a-z]{2,20}\s*=/i;

export function hasUnsafeRichText(text) {
  if (!text) return false;
  return RAW_HTML_RE.test(text) || DANGEROUS_SCHEME_RE.test(text);
}

// Render inline Markdown aman sebagai elemen React murni (tanpa dangerouslySetInnerHTML).
function renderInline(line, keyPrefix) {
  const tokens = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^)\s]+\))/g;
  let last = 0;
  let match;
  let i = 0;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > last) tokens.push(line.slice(last, match.index));
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(<strong key={`${keyPrefix}-b-${i}`}>{raw.slice(2, -2)}</strong>);
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(<em key={`${keyPrefix}-i-${i}`}>{raw.slice(1, -1)}</em>);
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(<code key={`${keyPrefix}-c-${i}`}>{raw.slice(1, -1)}</code>);
    } else if (raw.startsWith('[')) {
      const sep = raw.indexOf('](');
      const label = raw.slice(1, sep);
      const href = raw.slice(sep + 2, -1);
      if (/^https:\/\/[^\s]+$/i.test(href)) {
        tokens.push(
          <a key={`${keyPrefix}-a-${i}`} href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>,
        );
      } else {
        tokens.push(raw);
      }
    }
    last = match.index + raw.length;
    i += 1;
  }
  if (last < line.length) tokens.push(line.slice(last));
  return tokens;
}

export function SafeMarkdownPreview({ text }) {
  const blocks = useMemo(() => {
    const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let listItems = [];
    const flushList = (idx) => {
      if (listItems.length > 0) {
        out.push(<ul key={`ul-${idx}`}>{listItems}</ul>);
        listItems = [];
      }
    };
    lines.forEach((rawLine, idx) => {
      const line = rawLine.trimEnd();
      if (!line.trim()) {
        flushList(idx);
        return;
      }
      if (line.startsWith('### ')) {
        flushList(idx);
        out.push(<h5 key={`h5-${idx}`}>{renderInline(line.slice(4), `h5-${idx}`)}</h5>);
      } else if (line.startsWith('## ')) {
        flushList(idx);
        out.push(<h4 key={`h4-${idx}`}>{renderInline(line.slice(3), `h4-${idx}`)}</h4>);
      } else if (line.startsWith('# ')) {
        flushList(idx);
        out.push(<h3 key={`h3-${idx}`}>{renderInline(line.slice(2), `h3-${idx}`)}</h3>);
      } else if (line.startsWith('- ') || line.startsWith('* ')) {
        listItems.push(<li key={`li-${idx}`}>{renderInline(line.slice(2), `li-${idx}`)}</li>);
      } else if (line.startsWith('> ')) {
        flushList(idx);
        out.push(<blockquote key={`bq-${idx}`}>{renderInline(line.slice(2), `bq-${idx}`)}</blockquote>);
      } else {
        flushList(idx);
        out.push(<p key={`p-${idx}`}>{renderInline(line, `p-${idx}`)}</p>);
      }
    });
    flushList(lines.length);
    return out;
  }, [text]);

  if (!text?.trim()) {
    return <p className="richtext-empty">Belum ada isi untuk dipratinjau.</p>;
  }
  return <div className="richtext-preview">{blocks}</div>;
}

export function RichTextField({ id, value = '', onChange, config = {}, common = {} }) {
  const [preview, setPreview] = useState(false);
  const textareaRef = useRef(null);
  const unsafe = hasUnsafeRichText(value);

  function wrap(before, after, fallback) {
    const el = textareaRef.current;
    const current = value || '';
    if (!el) {
      onChange((current ? current + '\n' : '') + before + fallback + after);
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const selected = current.slice(start, end) || fallback;
    const next = current.slice(0, start) + before + selected + after + current.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }

  return (
    <div className="richtext-editor">
      <div className="richtext-toolbar" role="toolbar" aria-label="Format Markdown aman">
        <button type="button" className="secondary" onClick={() => wrap('**', '**', 'teks tebal')}><strong>B</strong></button>
        <button type="button" className="secondary" onClick={() => wrap('*', '*', 'teks miring')}><em>I</em></button>
        <button type="button" className="secondary" onClick={() => wrap('## ', '', 'Subjudul')}>H2</button>
        <button type="button" className="secondary" onClick={() => wrap('- ', '', 'Poin daftar')}>• Daftar</button>
        <button type="button" className="secondary" onClick={() => wrap('> ', '', 'Kutipan')}>“ Kutipan</button>
        <button type="button" className="secondary" onClick={() => wrap('[', '](https://depok.go.id)', 'Tautan HTTPS')}>Tautan</button>
        <button
          type="button"
          className={'secondary richtext-preview-toggle' + (preview ? ' is-active' : '')}
          aria-pressed={preview}
          onClick={() => setPreview((v) => !v)}
        >
          {preview ? 'Sunting' : 'Pratinjau'}
        </button>
      </div>
      {preview ? (
        <SafeMarkdownPreview text={value} />
      ) : (
        <textarea
          ref={textareaRef}
          {...common}
          id={id}
          rows={5}
          placeholder={config.placeholder || 'Tulis dengan format Markdown aman (**tebal**, *miring*, - daftar, [tautan](https://...)). HTML mentah ditolak.'}
          maxLength={config.max_length || 15000}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {unsafe && (
        <p role="alert" className="error">
          HTML mentah atau skrip terdeteksi. Gunakan sintaks Markdown aman (server akan menolak tag HTML dan tautan non-HTTPS).
        </p>
      )}
    </div>
  );
}
