import type { MessageEntity } from 'grammy/types';

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

function tags(e: MessageEntity): [string, string] | null {
  switch (e.type) {
    case 'bold':
      return ['<b>', '</b>'];
    case 'italic':
      return ['<i>', '</i>'];
    case 'underline':
      return ['<u>', '</u>'];
    case 'strikethrough':
      return ['<s>', '</s>'];
    case 'spoiler':
      return ['<tg-spoiler>', '</tg-spoiler>'];
    case 'code':
      return ['<code>', '</code>'];
    case 'pre':
      return e.language ? [`<pre><code class="language-${escapeAttr(e.language)}">`, '</code></pre>'] : ['<pre>', '</pre>'];
    case 'text_link':
      return [`<a href="${escapeAttr(e.url)}">`, '</a>'];
    case 'blockquote':
      return ['<blockquote>', '</blockquote>'];
    case 'expandable_blockquote':
      return ['<blockquote expandable>', '</blockquote>'];
    // custom_emoji (bots may not send it), mentions, hashtags, urls … render as plain text
    default:
      return null;
  }
}

/**
 * Telegram message text + entities → Telegram HTML, so an admin's bold/italic/links survive
 * when the bot re-sends the text. Offsets are UTF-16 code units, the same as JS string indexes.
 */
export function entitiesToHtml(text: string, entities: MessageEntity[] = []): string {
  type Ev = { at: number; open: boolean; tag: string; len: number; order: number };
  const evs: Ev[] = [];
  entities.forEach((e, order) => {
    const t = tags(e);
    if (!t || e.length <= 0) return;
    evs.push({ at: e.offset, open: true, tag: t[0], len: e.length, order });
    evs.push({ at: e.offset + e.length, open: false, tag: t[1], len: e.length, order });
  });
  // Closings before openings at the same index; longer entities open first and close last.
  evs.sort((a, b) => {
    if (a.at !== b.at) return a.at - b.at;
    if (a.open !== b.open) return a.open ? 1 : -1;
    if (a.open) return b.len - a.len || a.order - b.order;
    return a.len - b.len || b.order - a.order;
  });
  let out = '';
  let pos = 0;
  for (const ev of evs) {
    out += escapeHtml(text.slice(pos, ev.at));
    out += ev.tag;
    pos = ev.at;
  }
  return out + escapeHtml(text.slice(pos));
}

/** Telegram HTML → the text a reader sees (used for lengths, titles and search). */
export function htmlToPlain(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

/** Visible length as Telegram counts it (UTF-16 units). Caption limit is 1024, message limit 4096. */
export function plainLength(html: string): number {
  return htmlToPlain(html).length;
}

export const CAPTION_LIMIT = 1024;
export const MESSAGE_LIMIT = 4096;
