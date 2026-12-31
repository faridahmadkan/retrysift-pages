'use strict';
const one = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const base = document.body.dataset.root;

const menu = one('.menu');
const nav = one('.links');
function toggleMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  nav.classList.toggle('open', open);
}
menu.addEventListener('click', () => toggleMenu(!nav.classList.contains('open')));
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) toggleMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    toggleMenu(false);
    menu.focus();
  }
});

let toastTimeout;
function notify(message) {
  const toast = one('.toast');
  toast.textContent = message;
  toast.classList.add('active');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove('active'), 2200);
}
for (const button of all('.copy')) {
  button.addEventListener('click', async () => {
    const code = one('code', button.parentElement);
    try {
      await navigator.clipboard.writeText(code.textContent.trim());
      button.classList.add('copied');
      notify('Copied to clipboard');
      setTimeout(() => button.classList.remove('copied'), 1800);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      notify('Selected for manual copying');
    }
  });
}

function choices(selector, key) {
  const buttons = all(selector);
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const item of buttons) {
        const active = button === item;
        item.setAttribute('aria-pressed', String(active));
        document.getElementById(item.dataset[key]).hidden = !active;
      }
    });
  }
}
choices('[data-view]', 'view');
choices('[data-platform]', 'platform');

const demo = one('#demo');
if (demo && window.IntersectionObserver) {
  const demoLink = one('.links a[href$="#demo"]');
  const marker = new IntersectionObserver(([entry]) => {
    demoLink.classList.toggle('active', entry.isIntersecting);
  }, {rootMargin:'-22% 0px -42% 0px'});
  marker.observe(demo);
}
const sectionLinks = all('.toc a');
if (sectionLinks.length) {
  const headings = all('article h2[id]');
  const updateSection = () => {
    const current = headings.filter(h => h.getBoundingClientRect().top <= 135).pop();
    sectionLinks.forEach(item => item.classList.toggle('selected', item.hash === '#' + current?.id));
  };
  addEventListener('scroll', updateSection, {passive:true});
  updateSection();
}

// Load the local search index only when the visitor opens search.
const dialog = one('.search-modal');
const input = one('input', dialog);
const results = one('.search-hits', dialog);
let entries;
let selected = 0;
function select(index) {
  const items = all('a', results);
  if (!items.length) return;
  selected = (index + items.length) % items.length;
  items.forEach((link, i) => {
    if (i === selected) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  });
  items[selected].scrollIntoView({block:'nearest'});
}
function message(text) {
  const p = document.createElement('p');
  p.textContent = text;
  results.replaceChildren(p);
}
function search() {
  if (!entries) return;
  const query = input.value.toLowerCase().trim();
  const terms = query.split(/\s+/);
  const matches = entries.map(([url, name, content]) => {
    const title = name.toLowerCase(), full = title + ' ' + content.toLowerCase();
    const score = terms.every(t => full.includes(t))
      ? terms.reduce((n, t) => n + (title.includes(t) ? 5 : 1), title.includes(query) ? 3 : 0) : 0;
    return {url, name, score};
  }).filter(item => query ? item.score > 0 : !item.url.includes('#'))
    .sort((a,b) => b.score - a.score).slice(0, 10);
  results.replaceChildren();
  if (!matches.length) return message('No matches. Try “install”, “proxy” or “compare”.');
  for (const item of matches) {
    const link = document.createElement('a');
    const caption = document.createElement('small');
    caption.textContent = item.url.split('#')[0];
    link.href = base + item.url.slice(1);
    link.textContent = item.name;
    link.append(caption);
    results.append(link);
  }
  select(0);
}
async function openSearch() {
  toggleMenu(false);
  if (dialog.open) return;
  input.value = '';
  dialog.showModal();
  input.focus();
  if (!entries) {
    message('Loading documentation…');
    try {
      const response = await fetch(base + 'assets/search.json');
      if (!response.ok) throw Error('Missing index');
      entries = await response.json();
    } catch {
      message('Search is unavailable. Open Documentation in the main menu.');
      return;
    }
  }
  search();
}
one('[data-search]').addEventListener('click', openSearch);
one('[data-close]').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', e => {
  if (e.target.closest('a')) dialog.close();
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  }
});
input.addEventListener('input', search);
input.addEventListener('keydown', e => {
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    select(selected + (e.key === 'ArrowDown' ? 1 : -1));
  }
  if (e.key === 'Enter') one('a[aria-current]', results)?.click();
});
document.addEventListener('keydown', e => {
  if (dialog.open || e.target.matches('input, textarea, [contenteditable]')) return;
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') ||
      (e.key === '/' && !(e.altKey || e.ctrlKey || e.metaKey))) {
    e.preventDefault();
    openSearch();
  }
});
