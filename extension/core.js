(function (root) {
  'use strict';
  const canonical = value => {
    try {
      const u = new URL(value, 'https://www.threads.com');
      if (u.protocol !== 'https:' || !['www.threads.com', 'threads.com', 'www.threads.net', 'threads.net'].includes(u.hostname)) return null;
      const m = u.pathname.match(/^\/@([^/]+)\/post\/([A-Za-z0-9_-]+)\/?$/);
      return m ? {id: m[2], author: decodeURIComponent(m[1]), url: `https://www.threads.com/@${m[1]}/post/${m[2]}`} : null;
    } catch { return null; }
  };
  const allowed = value => {
    try { const u = new URL(value); return u.origin === 'https://www.threads.com' && /^\/saved\/?$/.test(u.pathname); } catch { return false; }
  };
  function merge(old, item) {
    if (!old) return item;
    const textCandidates = [...new Set([...(old.textCandidates || []), ...(item.textCandidates || [])])];
    return {...old, ...item, firstSeenAt: old.firstSeenAt,
      rawText: old.rawText.length > item.rawText.length ? old.rawText : item.rawText,
      textCandidates, flags: [...new Set([...(old.flags || []), ...(item.flags || [])])],
      mediaHints: [...new Set([...(old.mediaHints || []), ...(item.mediaHints || [])])]};
  }
  function compare(passes) {
    const a = new Set(passes[0]?.ids || []), b = new Set(passes[1]?.ids || []);
    const missingFromSecond = [...a].filter(id => !b.has(id));
    const missingFromFirst = [...b].filter(id => !a.has(id));
    const consistent = passes.length === 2 && a.size > 0 && b.size > 0 && passes.every(p => p.reason === 'presumed-bottom') && !missingFromSecond.length && !missingFromFirst.length;
    return {status: consistent ? 'consistent-observations' : 'incomplete', missingFromFirst, missingFromSecond,
      coverageProven: false, warning: '兩輪相符不代表完整率；請核對已知首、中、末篇及抽樣內容。'};
  }
  function parseRow(row, now = new Date().toISOString()) {
    const anchors = [...row.querySelectorAll('a[href]')];
    // A timestamp permalink is stronger evidence than arbitrary links in quoted text.
    const own = anchors.filter(a => !a.closest('blockquote, [data-quoted-post]') && a.closest('article, [role="article"], [data-pressable-container="true"]') === row);
    const timed = own.filter(a => a.querySelector('time'));
    const candidates = (timed.length ? timed : own).map(a => canonical(a.href)).filter(Boolean);
    const unique = [...new Map(candidates.map(p => [p.id, p])).values()];
    if (unique.length !== 1) return {post: null, uncertain: true};
    const post = unique[0];
    const clone = row.cloneNode(true);
    clone.querySelectorAll('blockquote, [data-quoted-post], article, [role="article"], [data-pressable-container="true"]').forEach(n => n.remove());
    const rawText = (clone.innerText || clone.textContent || '').trim();
    const flags = ['dom-text-may-include-ui'];
    if (/顯示更多|查看更多|see more|show more/i.test(rawText)) flags.push('possibly-truncated');
    if (!timed.length) flags.push('no-timestamp-permalink');
    if (!rawText) flags.push('empty-text');
    const time = own.find(a => canonical(a.href)?.id === post.id)?.querySelector('time');
    return {uncertain: false, post: {...post, rawText, textCandidates: rawText ? [rawText] : [],
      dateLabel: time?.textContent?.trim() || null, dateTime: time?.getAttribute('datetime') || null,
      mediaHints: [...new Set([...clone.querySelectorAll('img, video')].map(n => n.tagName.toLowerCase() + (n.getAttribute('alt') ? ': ' + n.getAttribute('alt') : '')))],
      flags, extractionConfidence: 'needs-review', firstSeenAt: now, lastSeenAt: now}};
  }
  function rows(document) {
    const selector = 'article, [role="article"], [data-pressable-container="true"]';
    const scope = document.querySelector('main, [role="main"]') || document;
    return [...scope.querySelectorAll(selector)].filter(row => !row.parentElement?.closest(selector));
  }
  const api = {canonical, allowed, merge, compare, parseRow, rows};
  if (typeof module !== 'undefined') module.exports = api;
  root.ThreadsCore = api;
})(globalThis);
