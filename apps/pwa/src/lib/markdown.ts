import DOMPurify from 'dompurify';
import { Marked } from 'marked';

const parser = new Marked({
  gfm: true,
  renderer: {
    // Never import remote assets or interpret raw HTML from push senders.
    html: () => '',
    image: () => '[图片已隐藏]',
  },
});

export function renderMarkdown(source: string) {
  try {
    const html = parser.parse(source, { async: false });
    const fragment = DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [
        'p',
        'br',
        'hr',
        'strong',
        'em',
        'del',
        'blockquote',
        'pre',
        'code',
        'ul',
        'ol',
        'li',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'a',
        'table',
        'thead',
        'tbody',
        'tr',
        'th',
        'td',
      ],
      ALLOWED_ATTR: ['href'],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
      ALLOWED_URI_REGEXP: /^https?:\/\//i,
    });
    if (!fragment) return null;
    for (const link of fragment.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    return fragment;
  } catch {
    return null;
  }
}
