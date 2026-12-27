// wowpia 블로그 빌드 — posts/*.md → blog/*.html + blog/index.html
//
// 사용:
//   node scripts/build-blog.mjs
//
// 입력:  posts/{slug}.md  (frontmatter: title, date, description, tags, lang)
// 출력:  blog/{slug}/index.html  + blog/index.html
//
// 디자인:
//   - 단일 디자인 시스템 (index.html 과 같은 토큰)
//   - 사이드바 / TOC 없음 (모바일 우선)
//   - 한 페이지당 1 article
//   - SEO: title, description, og:image, canonical, JSON-LD

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, statSync } from 'fs';
import { resolve, dirname, basename, extname } from 'path';
import { fileURLToPath } from 'url';
import { marked } from 'marked';
import matter from 'gray-matter';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const POSTS_DIR = resolve(ROOT, 'posts');
const OUT_DIR = resolve(ROOT, 'blog');
const SITE_URL = 'https://wowpia.kr';

marked.setOptions({ gfm: true, breaks: false });

// 모든 링크 새창에서 열리게 (target="_blank" + rel="noopener")
// 단, 같은 도메인(wowpia.kr) 또는 상대 경로는 같은 창
marked.use({
  renderer: {
    link({ href, title, text }) {
      const isInternal = href.startsWith('/') || href.startsWith('#') || href.startsWith('https://wowpia.kr');
      const titleAttr = title ? ` title="${title.replace(/"/g, '&quot;')}"` : '';
      const targetAttr = isInternal ? '' : ' target="_blank" rel="noopener noreferrer"';
      return `<a href="${href}"${titleAttr}${targetAttr}>${text}</a>`;
    },
  },
});

function escape(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// 한수의 달인 '배우기' 강의로 가는 안내 칸 (ko 게임 글 끝 · 2026-12-25 대표 승인)
const LEARN_GAMES = [
  { tags: ['오목', '렌주'], slug: 'omok', name: '오목' },
  { tags: ['장기'], slug: 'janggi', name: '장기' },
  { tags: ['바둑'], slug: 'baduk', name: '바둑' },
  { tags: ['체스'], slug: 'chess', name: '체스' },
];
function learnBoxHtml(post) {
  if (post.lang !== 'ko') return '';
  const tags = post.tags || [];
  const games = LEARN_GAMES.filter(g => g.tags.some(t => tags.includes(t)));
  if (games.length === 0 && !tags.includes('보드게임')) return '';
  const one = games.length === 1 ? games[0] : null;
  const href = one ? `https://omoki.wowpia.kr/learn/${one.slug}` : 'https://omoki.wowpia.kr/learn';
  const title = one ? `${one.name}, 그림과 연습 문제로 차근차근` : '오목·장기·바둑·체스, 그림과 연습 문제로 차근차근';
  return `
      <aside class="learn-box">
        <p class="learn-title">${title}</p>
        <p class="learn-desc">한수의 달인 '배우기'에서 입문부터 고급까지 32강을 무료로 볼 수 있어요. 한 강은 3~5분이면 끝나요.</p>
        <a class="learn-link" href="${href}" target="_blank" rel="noopener">강의 보러 가기 →</a>
      </aside>`;
}

function loadPosts() {
  if (!existsSync(POSTS_DIR)) return [];
  const files = readdirSync(POSTS_DIR).filter(f => f.endsWith('.md'));
  const posts = files.map(f => {
    const raw = readFileSync(resolve(POSTS_DIR, f), 'utf-8');
    const { data, content } = matter(raw);
    // frontmatter slug 우선, 없으면 파일명에서 추출
    const slug = data.slug || basename(f, '.md').replace(/^\d{4}-\d{2}-\d{2}-/, '');
    const date = data.date ? new Date(data.date) : new Date();
    const lang = data.lang || 'ko';
    return {
      slug,
      file: f,
      title: data.title || slug,
      description: data.description || '',
      date,
      // updated: 내용을 크게 보강한 날 (sitemap lastmod · dateModified) · 없으면 date
      updated: data.updated ? new Date(data.updated) : date,
      tags: data.tags || [],
      lang,
      // ko = /blog/{slug}/, 그 외 = /blog/{lang}/{slug}/
      urlPath: lang === 'ko' ? `/blog/${slug}/` : `/blog/${lang}/${slug}/`,
      // 같은 translationKey 다른 언어 = 번역 버전 (hreflang 자동 연결)
      translationKey: data.translationKey || slug,
      cover: data.cover || null,
      // noindex: true = 검색·목록·sitemap·rss 에서 뺌 (URL 은 유지 · 2026-12-23 AdSense '가치 없는 콘텐츠' 대응: 비슷한 글 정리)
      noindex: data.noindex === true,
      content,
    };
  });
  // 예약 글: date 가 오늘(KST)보다 뒤면 아직 올리지 않는다.
  // 매일 아침 GitHub Actions(.github/workflows/blog-scheduled.yml)가 다시 빌드해 그날 글을 올린다.
  const todayKst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const due = posts.filter(p => p.date.toISOString().slice(0, 10) <= todayKst);
  const waiting = posts.length - due.length;
  if (waiting > 0) console.log(`⏳ ${waiting} scheduled post(s) waiting`);
  return due.sort((a, b) => b.date - a.date);
}

const SHARED_HEAD = `
  <link rel="icon" type="image/png" href="/favicon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <meta name="theme-color" content="#1D9E75">`;

const SHARED_CSS = `
    :root {
      --bg: #FAFAF7; --ink: #0F1419; --ink-soft: #3A3F47; --ink-mute: #7A828C;
      --rule: #E5E5E0; --accent: #1D9E75; --accent-dark: #157A5A;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    body {
      font-family: 'Inter', -apple-system, sans-serif;
      background: var(--bg); color: var(--ink);
      font-size: 17px; line-height: 1.7; -webkit-font-smoothing: antialiased;
    }
    a { color: var(--accent-dark); text-decoration: underline; text-underline-offset: 3px; }
    a:hover { color: var(--accent); }

    .nav {
      max-width: 760px; margin: 0 auto; padding: 24px 24px 16px;
      display: flex; justify-content: space-between; align-items: center;
      border-bottom: 1px solid var(--rule);
    }
    .nav-brand {
      font-family: 'Fraunces', serif; font-size: 22px; font-weight: 600;
      color: var(--ink); text-decoration: none;
    }
    .nav-brand em { color: var(--accent); font-style: italic; }
    .nav-links { display: flex; gap: 20px; font-size: 14px; }
    .nav-links a { color: var(--ink-soft); text-decoration: none; font-weight: 500; }
    .nav-links a:hover { color: var(--accent); }

    .container { max-width: 760px; margin: 0 auto; padding: 32px 24px 80px; }

    .post-meta {
      color: var(--ink-mute); font-size: 13px; margin-bottom: 8px;
      display: flex; gap: 12px; flex-wrap: wrap; align-items: center;
    }
    .post-meta time { font-family: 'JetBrains Mono', monospace; }
    .post-meta .tag {
      padding: 2px 8px; background: var(--rule); border-radius: 4px;
      font-size: 11px; font-weight: 600; color: var(--ink-soft); text-transform: uppercase; letter-spacing: 0.4px;
    }

    article h1 {
      font-family: 'Fraunces', serif; font-size: 38px; line-height: 1.2;
      margin-bottom: 8px; font-weight: 600; color: var(--ink); letter-spacing: -0.01em;
    }
    article .post-desc {
      font-size: 18px; color: var(--ink-soft); margin: 8px 0 32px;
      padding-bottom: 24px; border-bottom: 1px solid var(--rule); line-height: 1.5;
    }
    article h2 {
      font-family: 'Fraunces', serif; font-size: 26px; margin: 36px 0 12px;
      font-weight: 600; color: var(--ink);
    }
    article h3 { font-size: 20px; margin: 28px 0 10px; font-weight: 600; }
    article p { margin-bottom: 18px; color: var(--ink); }
    article ul, article ol { margin-bottom: 18px; padding-left: 24px; }
    article li { margin-bottom: 6px; }
    article code {
      background: #F1F0EA; padding: 2px 6px; border-radius: 4px;
      font-family: 'JetBrains Mono', monospace; font-size: 14px; color: var(--accent-dark);
    }
    article pre {
      /* 밝은 배경: 바둑·오목 그림에서 ● 흑 / ○ 백 이 제 색으로 보이게 */
      background: #F6F4EC; color: #1A1D22; border: 1px solid var(--rule); padding: 18px; border-radius: 8px;
      margin: 18px 0; overflow-x: auto;
    }
    article pre code { background: transparent; color: inherit; padding: 0; font-size: 16px; line-height: 1.5; }
    article table { border-collapse: collapse; width: 100%; margin: 18px 0; font-size: 15px; display: block; overflow-x: auto; }
    article th, article td { border: 1px solid var(--rule); padding: 8px 12px; text-align: left; vertical-align: top; }
    article th { background: #F1F0EA; font-weight: 600; }
    article blockquote {
      border-left: 3px solid var(--accent); padding-left: 18px;
      color: var(--ink-soft); font-style: italic; margin: 18px 0;
    }
    article img { max-width: 100%; height: auto; border-radius: 8px; margin: 18px 0; }
    article figure.diagram { margin: 26px 0; }
    article figure.diagram img { display: block; max-width: 100%; height: auto; margin: 0 auto; border-radius: 8px; border: 1px solid var(--rule); }
    article figcaption { margin: 10px auto 0; max-width: 560px; font-size: 15px; line-height: 1.6; color: var(--ink-soft); text-align: center; }

    .post-list { list-style: none; padding: 0; }
    .post-list li {
      padding: 24px 0; border-bottom: 1px solid var(--rule);
    }
    .post-list li:last-child { border-bottom: none; }
    .post-list a {
      text-decoration: none; color: inherit; display: block;
    }
    .post-list a:hover .post-title { color: var(--accent); }
    .post-title {
      font-family: 'Fraunces', serif; font-size: 22px; line-height: 1.3;
      margin: 6px 0; color: var(--ink); transition: color 0.15s;
    }
    .post-card-desc { color: var(--ink-soft); font-size: 15px; line-height: 1.55; }

    .footer {
      max-width: 760px; margin: 0 auto; padding: 32px 24px;
      border-top: 1px solid var(--rule); color: var(--ink-mute); font-size: 13px;
      display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px;
    }`;

const LANG_LABELS = { ko: '한국어', en: 'English', ja: '日本語' };
// 목록에 보일 글이 있는 언어만 메뉴·sitemap 에 노출 (12-26 AdSense: 보드게임 외 글 noindex 후 빈 언어 목록 숨김)
let ACTIVE_LANGS = ['ko', 'en', 'ja'];

function navHtml(activePage = 'blog', lang = 'ko') {
  // 목록 페이지가 없는 언어(es·id 등)는 한국어 목록으로
  const blogIndex = ACTIVE_LANGS.includes(lang) && lang !== 'ko' ? `/blog/${lang}/` : '/blog/';
  return `<nav class="nav">
    <a class="nav-brand" href="/">wow<em>pia</em></a>
    <div class="nav-links">
      <a href="/" ${activePage === 'home' ? 'aria-current="page"' : ''}>Home</a>
      <a href="${blogIndex}" ${activePage === 'blog' ? 'aria-current="page"' : ''}>Blog</a>
      ${ACTIVE_LANGS.length > 1 ? `<span style="color:var(--ink-mute);font-size:12px">|</span>
      ${ACTIVE_LANGS.map(l => `<a href="${l === 'ko' ? '/blog/' : `/blog/${l}/`}" style="font-size:12px;color:${lang === l ? 'var(--accent)' : 'var(--ink-mute)'}">${l.toUpperCase()}</a>`).join('\n      ')}` : ''}
    </div>
  </nav>`;
}

function footerHtml() {
  return `<footer class="footer">
    <div>© ${new Date().getFullYear()} Info-Gate Inc. — wowpia</div>
    <div><a href="/infogate/">회사 소개</a> · <a href="/privacy/">개인정보처리방침</a> · <a href="/terms/">이용약관</a> · <a href="/inquiry/">문의</a> · <a href="https://wowpia.kr">wowpia.kr</a></div>
  </footer>`;
}

/** marked 의 strikethrough 가 한 paragraph 내 짝지은 ~ 를 strike 로 처리하는 함정 회피.
 *  숫자~숫자 (범위 표현) 를 en-dash 로 치환. `~~text~~` 의도된 strike 는 보존. */
function preprocessMarkdown(content) {
  return content.replace(/(\d)~(?!~)(\d)/g, '$1–$2');
}

/** 발음 syntax `[pron:word]` → 클릭 시 음성 재생 span. Web Speech API.
 *  Barolingo 영어 학습 글에서 활용 — LLM 이 [pron:apple] 같이 wrap 하면 click 가능. */
function applyPronunciation(html, lang) {
  // 본문 lang 기준 — 'ko' / 'ja' 글의 경우 영어 발음 학습 컨텍스트
  // 'en' 글은 본문 자체가 영어라 wrap 안 함
  if (lang === 'en') return html;
  return html.replace(/\[pron:([^\]]+)\]/g, (_, word) => {
    const safe = word.replace(/"/g, '&quot;');
    return `<span class="pron-word" data-word="${safe}" title="클릭하여 발음 듣기" role="button" tabindex="0">${safe} <span class="pron-icon">🔊</span></span>`;
  });
}

/** 본문 그림: `![alt](/images/...)` 바로 다음 줄의 한 줄 설명을 캡션으로 묶는다 (2026-12-26 AdSense 재심사 · 판 그림).
 *  <p><img ...>\n설명</p> → <figure><img ... width height loading="lazy"><figcaption>설명</figcaption></figure>
 *  width·height 는 로컬 SVG 의 값을 읽어 넣어 화면 밀림(CLS)을 막는다. */
function wrapFigures(html) {
  return html.replace(/<p><img src="([^"]+)" alt="([^"]*)">\n?([\s\S]*?)<\/p>/g, (_, src, alt, cap) => {
    let size = '';
    try {
      const head = readFileSync(resolve(ROOT, '.' + decodeURI(src)), 'utf-8').slice(0, 400);
      const w = head.match(/<svg[^>]* width="([\d.]+)"/), h = head.match(/<svg[^>]* height="([\d.]+)"/);
      if (w && h) size = ` width="${Math.round(+w[1])}" height="${Math.round(+h[1])}"`;
    } catch { /* 그림 파일이 없으면 크기 없이 */ }
    const caption = cap.trim() ? `<figcaption>${cap.trim()}</figcaption>` : '';
    return `<figure class="diagram"><img src="${src}" alt="${alt}"${size} loading="lazy" decoding="async">${caption}</figure>`;
  });
}

function renderPost(post, allPosts) {
  const html = wrapFigures(applyPronunciation(marked.parse(preprocessMarkdown(post.content)), post.lang));
  const dateStr = post.date.toISOString().slice(0, 10);
  const url = `${SITE_URL}${post.urlPath}`;
  const ogImage = post.cover || `${SITE_URL}/og-image.png`;

  // hreflang — 같은 translationKey 가진 다른 언어 버전
  const translations = allPosts.filter(p => p.translationKey === post.translationKey && p.lang !== post.lang);
  const hreflangTags = [
    `<link rel="alternate" hreflang="${post.lang}" href="${url}">`,
    ...translations.map(t => `<link rel="alternate" hreflang="${t.lang}" href="${SITE_URL}${t.urlPath}">`),
    translations.length > 0 ? `<link rel="alternate" hreflang="x-default" href="${url}">` : '',
  ].filter(Boolean).join('\n  ');

  return `<!DOCTYPE html>
<html lang="${post.lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escape(post.title)} — wowpia</title>${post.noindex ? '\n  <meta name="robots" content="noindex, follow">' : ''}
  <meta name="description" content="${escape(post.description)}">
  <link rel="canonical" href="${url}">
  ${hreflangTags}
  <meta property="og:type" content="article">
  <meta property="og:title" content="${escape(post.title)}">
  <meta property="og:description" content="${escape(post.description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${ogImage}">
  <meta property="og:locale" content="${post.lang === 'ko' ? 'ko_KR' : post.lang === 'ja' ? 'ja_JP' : 'en_US'}">
  <meta property="article:published_time" content="${post.date.toISOString()}">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">
  ${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "headline": post.title,
    "description": post.description,
    "image": ogImage,
    "datePublished": post.date.toISOString(),
    "dateModified": post.updated.toISOString(),
    "inLanguage": post.lang,
    "url": url,
    "publisher": { "@type": "Organization", "name": "wowpia", "url": SITE_URL },
    "author": { "@type": "Organization", "name": "wowpia 편집팀 · Info-Gate Inc.", "url": `${SITE_URL}/infogate/` },
  }, null, 2)}
  </script>${SHARED_HEAD}
  <style>${SHARED_CSS}</style>
</head>
<body>
  ${navHtml('blog', post.lang)}
  <main class="container">
    <article>
      <div class="post-meta">
        <time datetime="${dateStr}">${dateStr}</time>
        <span class="byline">글 · <a href="/infogate/">wowpia 편집팀 ((주)인포게이트)</a></span>
        ${(post.tags || []).map(t => `<span class="tag">${escape(t)}</span>`).join('')}
        ${translations.length > 0 ? translations.map(t => `<a href="${t.urlPath}" class="tag" style="background:var(--accent-soft,#d8f3e6);color:var(--accent-dark)">${LANG_LABELS[t.lang]}</a>`).join('') : ''}
      </div>
      <h1>${escape(post.title)}</h1>
      ${post.description ? `<p class="post-desc">${escape(post.description)}</p>` : ''}
      ${html}${learnBoxHtml(post)}
    </article>
  </main>
  ${footerHtml()}
  <style>
    .byline { font-size: 13px; color: var(--ink-mute); }
    .byline a { color: inherit; }
    .learn-box { margin: 40px 0 8px; padding: 20px 22px; border: 1px solid var(--rule); border-radius: 12px; background: #fff; }
    .learn-box .learn-title { margin: 0; font-weight: 700; font-size: 17px; color: var(--ink); }
    .learn-box .learn-desc { margin: 6px 0 12px; font-size: 15px; color: var(--ink-soft); line-height: 1.6; }
    .learn-box .learn-link { font-weight: 600; }
    .pron-word { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; background: #e0f2fe; color: #0369a1; border-radius: 4px; cursor: pointer; font-weight: 600; transition: background 0.15s, transform 0.1s; user-select: none; }
    .pron-word:hover { background: #bae6fd; }
    .pron-word:active { transform: scale(0.98); }
    .pron-word.playing { background: #1d9e75; color: #fff; }
    .pron-icon { font-size: 0.85em; opacity: 0.7; }
  </style>
  <script>
    (function() {
      if (!('speechSynthesis' in window)) return;
      document.querySelectorAll('.pron-word').forEach(el => {
        const speak = () => {
          const word = el.dataset.word;
          if (!word) return;
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(word);
          u.lang = 'en-US';
          u.rate = 0.9;
          el.classList.add('playing');
          u.onend = () => el.classList.remove('playing');
          u.onerror = () => el.classList.remove('playing');
          window.speechSynthesis.speak(u);
        };
        el.addEventListener('click', speak);
        el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); speak(); } });
      });
    })();
  </script>
</body>
</html>`;
}

function renderIndex(posts, lang = 'ko') {
  const langPosts = posts.filter(p => p.lang === lang);
  const items = langPosts.map(p => {
    const dateStr = p.date.toISOString().slice(0, 10);
    return `<li>
      <a href="${p.urlPath}">
        <div class="post-meta">
          <time datetime="${dateStr}">${dateStr}</time>
          ${(p.tags || []).slice(0, 3).map(t => `<span class="tag">${escape(t)}</span>`).join('')}
        </div>
        <h2 class="post-title">${escape(p.title)}</h2>
        ${p.description ? `<p class="post-card-desc">${escape(p.description)}</p>` : ''}
      </a>
    </li>`;
  }).join('') || `<li style="color:var(--ink-mute);text-align:center;padding:60px 0;">No posts yet in ${LANG_LABELS[lang]}.</li>`;

  const indexUrl = lang === 'ko' ? `${SITE_URL}/blog/` : `${SITE_URL}/blog/${lang}/`;
  const titleByLang = { ko: '블로그 — wowpia', en: 'Blog (English) — wowpia', ja: 'ブログ — wowpia' };
  const descByLang = {
    ko: 'wowpia 블로그 — 앱 출시 노트, 개발 일기, 사용 팁.',
    en: 'wowpia blog — app release notes, dev journal, how-to tips.',
    ja: 'wowpia ブログ — アプリリリースノート、開発日誌、活用Tips.',
  };
  const headingByLang = { ko: 'Blog', en: 'Blog', ja: 'ブログ' };

  // hreflang for index
  const hreflangs = ['ko', 'en', 'ja'].map(l => {
    const url = l === 'ko' ? `${SITE_URL}/blog/` : `${SITE_URL}/blog/${l}/`;
    return `<link rel="alternate" hreflang="${l}" href="${url}">`;
  }).join('\n  ');

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${titleByLang[lang]}</title>
  <meta name="description" content="${descByLang[lang]}">
  <link rel="canonical" href="${indexUrl}">
  ${hreflangs}
  <link rel="alternate" hreflang="x-default" href="${SITE_URL}/blog/">
  <meta property="og:title" content="${titleByLang[lang]}">
  <meta property="og:description" content="${descByLang[lang]}">
  <meta property="og:url" content="${indexUrl}">
  <meta property="og:image" content="${SITE_URL}/og-image.png">${SHARED_HEAD}
  <style>${SHARED_CSS}</style>
</head>
<body>
  ${navHtml('blog', lang)}
  <main class="container">
    <h1 style="font-family:'Fraunces',serif;font-size:36px;font-weight:600;margin-bottom:6px;letter-spacing:-0.01em;">${headingByLang[lang]}</h1>
    <p style="color:var(--ink-soft);margin-bottom:32px;">${descByLang[lang]}</p>
    <ul class="post-list">${items}</ul>
  </main>
  ${footerHtml()}
</body>
</html>`;
}

function renderRSS(posts, lang = 'ko') {
  const langPosts = posts.filter(p => p.lang === lang).slice(0, 30);
  const items = langPosts.map(p => `<item>
      <title><![CDATA[${p.title}]]></title>
      <link>${SITE_URL}${p.urlPath}</link>
      <guid isPermaLink="true">${SITE_URL}${p.urlPath}</guid>
      <pubDate>${p.date.toUTCString()}</pubDate>
      <description><![CDATA[${p.description}]]></description>
    </item>`).join('\n');

  const titleByLang = { ko: 'wowpia Blog', en: 'wowpia Blog', ja: 'wowpia ブログ' };
  const descByLang = {
    ko: 'wowpia 블로그 — 앱 출시 노트, 개발 일기, 사용 팁.',
    en: 'wowpia blog — app release notes, dev journal, how-to tips.',
    ja: 'wowpia ブログ — アプリリリースノート、開発日誌、Tips.',
  };
  const langCode = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP' };
  const indexUrl = lang === 'ko' ? `${SITE_URL}/blog/` : `${SITE_URL}/blog/${lang}/`;

  return `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <title>${titleByLang[lang]}</title>
    <link>${indexUrl}</link>
    <description>${descByLang[lang]}</description>
    <language>${langCode[lang]}</language>
    <lastBuildDate>${(langPosts[0]?.date ?? new Date(0)).toUTCString()}</lastBuildDate>
${items}
  </channel>
</rss>`;
}

function renderSitemap(posts) {
  const indexUrls = [
    { loc: `${SITE_URL}/`, hreflang: null },
    { loc: `${SITE_URL}/blog/`, hreflang: 'ko' },
    { loc: `${SITE_URL}/blog/en/`, hreflang: 'en' },
    { loc: `${SITE_URL}/blog/ja/`, hreflang: 'ja' },
  ].filter(u => !u.hreflang || ACTIVE_LANGS.includes(u.hreflang));
  // 회사 소개·문의·방침 — 심사·검색에 운영 주체가 보이도록 (12-26)
  for (const p of ['infogate/', 'inquiry/', 'privacy/', 'terms/']) indexUrls.push({ loc: `${SITE_URL}/${p}`, hreflang: null });

  // post URLs with hreflang alternates
  const postsByKey = {};
  for (const p of posts) {
    if (!postsByKey[p.translationKey]) postsByKey[p.translationKey] = [];
    postsByKey[p.translationKey].push(p);
  }

  const postEntries = posts.map(p => {
    const alternates = postsByKey[p.translationKey];
    const xhtmlLinks = alternates.length > 1
      ? alternates.map(a => `    <xhtml:link rel="alternate" hreflang="${a.lang}" href="${SITE_URL}${a.urlPath}"/>`).join('\n') + '\n'
      : '';
    return `  <url>
    <loc>${SITE_URL}${p.urlPath}</loc>
    <lastmod>${p.updated.toISOString().slice(0, 10)}</lastmod>
${xhtmlLinks}  </url>`;
  });

  const indexEntries = indexUrls.map(u => `  <url><loc>${u.loc}</loc></url>`);

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${indexEntries.join('\n')}
${postEntries.join('\n')}
</urlset>`;
}

function main() {
  if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });

  const posts = loadPosts();
  console.log(`▶ ${posts.length} posts loaded`);
  const listed = posts.filter(p => !p.noindex);
  ACTIVE_LANGS = ['ko', 'en', 'ja'].filter(l => l === 'ko' || listed.some(p => p.lang === l));

  // 개별 post HTML — lang 별 디렉토리
  for (const post of posts) {
    const relPath = post.urlPath.replace(/^\//, '').replace(/\/$/, '');
    const dir = resolve(OUT_DIR, ...relPath.split('/').slice(1)); // blog/{slug} or blog/en/{slug}
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, 'index.html'), renderPost(post, listed));
    console.log(`  ✓ ${post.urlPath} [${post.lang}]`);
  }

  // 목록·sitemap·rss·번역 링크에는 noindex 글을 넣지 않는다 (listed)
  // 언어별 블로그 인덱스
  for (const lang of ['ko', 'en', 'ja']) {
    const dir = lang === 'ko' ? OUT_DIR : resolve(OUT_DIR, lang);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    let indexHtml = renderIndex(listed, lang);
    // 보일 글이 없는 언어 목록: 주소는 남기되 검색에서 뺌
    if (!ACTIVE_LANGS.includes(lang)) indexHtml = indexHtml.replace('<title>', '<meta name="robots" content="noindex, follow">\n  <title>');
    writeFileSync(resolve(dir, 'index.html'), indexHtml);
    writeFileSync(resolve(dir, 'rss.xml'), renderRSS(listed, lang));
    console.log(`  ✓ /blog/${lang === 'ko' ? '' : lang + '/'} + rss.xml`);
  }

  // 첫 화면 '보드게임 가이드' 칸: 보드게임 태그가 붙은 최신 한국어 글 6개
  const GAME_TAGS = ['오목', '장기', '바둑', '체스', '보드게임', '렌주'];
  const guides = listed.filter(p => p.lang === 'ko' && p.tags.some(t => GAME_TAGS.includes(t))).slice(0, 6);
  const homePath = resolve(ROOT, 'index.html');
  const home = readFileSync(homePath, 'utf-8');
  const guideHtml = `<ul class="guide-list">\n${guides.map(p => `        <li><time>${p.date.toISOString().slice(0, 10)}</time><a href="${p.urlPath}">${escape(p.title)}</a><p>${escape(p.description)}</p></li>`).join('\n')}\n      </ul>`;
  const nextHome = home.replace(/<!-- GUIDES:START -->[\s\S]*?<!-- GUIDES:END -->/, `<!-- GUIDES:START -->\n      ${guideHtml}\n      <!-- GUIDES:END -->`);
  // 첫 화면 게임별 칸: 게임마다 글 수 + 최신 글 2개 + 무료 강의 링크 (2026-12-26)
  const gameCards = LEARN_GAMES.map(g => {
    const ps = listed.filter(p => p.lang === 'ko' && p.tags.some(t => g.tags.includes(t)));
    // 이 게임만 다룬 글을 먼저 (여러 게임을 함께 다룬 글은 뒤로)
    const only = p => LEARN_GAMES.filter(x => p.tags.some(t => x.tags.includes(t))).length === 1;
    const picked = [...ps.filter(only), ...ps.filter(p => !only(p))];
    const items = picked.slice(0, 2).map(p => `<li><a href="${p.urlPath}">${escape(p.title)}</a></li>`).join('');
    return `        <li><h3>${g.name}</h3><p class="count">가이드 ${ps.length}편</p><ul>${items}</ul><a class="learn" href="https://omoki.wowpia.kr/learn/${g.slug}" target="_blank" rel="noopener">${g.name} 무료 강의 32강 →</a></li>`;
  }).join('\n');
  const gamesHtml = `<ul class="game-cards">\n${gameCards}\n      </ul>`;
  const nextHome2 = nextHome.replace(/<!-- GAMES:START -->[\s\S]*?<!-- GAMES:END -->/, `<!-- GAMES:START -->\n      ${gamesHtml}\n      <!-- GAMES:END -->`);
  if (nextHome2 !== home) writeFileSync(homePath, nextHome2);
  console.log(`  ✓ / 보드게임 가이드 ${guides.length}개 · 게임별 칸 ${LEARN_GAMES.length}개`);

  // 통합 sitemap (모든 언어)
  writeFileSync(resolve(ROOT, 'sitemap.xml'), renderSitemap(listed));
  console.log(`  ✓ /sitemap.xml (all langs)`);

  // 언어별 통계
  const byLang = posts.reduce((acc, p) => { acc[p.lang] = (acc[p.lang] || 0) + 1; return acc; }, {});
  console.log(`\n✅ blog built — ${posts.length} posts:`, byLang);
}

main();
