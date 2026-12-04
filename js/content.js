(() => {
  if (window.__zeusContentReady) return;
  window.__zeusContentReady = true;

  let index = [];
  const INTERACTIVE = 'a,button,input,select,textarea,[contenteditable="true"],[role="button"],[role="tab"],[role="menuitem"],summary';

  function visible(el) {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  }
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  function buildIndex(limit = 80) {
    index = Array.from(document.querySelectorAll(INTERACTIVE))
      .filter(visible)
      .slice(0, limit)
      .map((el, i) => ({
        el, i,
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || '',
        text: norm(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title')).slice(0, 90),
        id: el.id || '',
        name: el.getAttribute('name') || '',
        placeholder: el.getAttribute('placeholder') || '',
        aria: el.getAttribute('aria-label') || '',
        value: el.tagName === 'INPUT' ? String(el.value || '').slice(0, 120) : '',
        href: el.getAttribute('href') || '',
        disabled: !!el.disabled
      }));
    return index;
  }

  function resolve(args) {
    if (args.index !== undefined && args.index !== null) {
      if (!index.length) buildIndex(200);
      const item = index[Number(args.index)];
      if (!item) throw new Error('No element with index ' + args.index + '. Call dom_snapshot first.');
      return item.el;
    }
    if (args.selector) {
      const list = Array.from(document.querySelectorAll(args.selector)).filter(visible);
      const el = list[Number(args.nth) || 0];
      if (!el) throw new Error('No element matches selector: ' + args.selector);
      return el;
    }
    if (args.text) {
      const needle = norm(args.text).toLowerCase();
      buildIndex(300);
      let items = index.filter(it => it.text.toLowerCase() === needle);
      if (!items.length) items = index.filter(it => it.text.toLowerCase().includes(needle));
      if (!items.length) items = index.filter(it => (it.placeholder + ' ' + it.aria + ' ' + it.value).toLowerCase().includes(needle));
      const item = items[Number(args.nth) || 0];
      if (!item) throw new Error('No element with text: ' + args.text);
      return item.el;
    }
    throw new Error('Provide selector, text or index');
  }

  function setValue(el, value) {
    if (el.isContentEditable) {
      el.focus();
      el.textContent = String(value);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: String(value) }));
    } else {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, String(value));
      else el.value = String(value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function describe(el, action) {
    return {
      ok: true, action,
      tag: el ? el.tagName.toLowerCase() : '',
      text: el ? norm(el.innerText || el.value || '').slice(0, 120) : '',
      url: location.href, title: document.title
    };
  }

  function keyCode(key) {
    if (key.length === 1) {
      if (/[a-z]/i.test(key)) return 'Key' + key.toUpperCase();
      if (/[0-9]/.test(key)) return 'Digit' + key;
      if (key === ' ') return 'Space';
      const punct = { '.': 'Period', ',': 'Comma', '/': 'Slash', '\\': 'Backslash', ';': 'Semicolon', "'": 'Quote', '[': 'BracketLeft', ']': 'BracketRight', '-': 'Minus', '=': 'Equal', '`': 'Backquote' };
      return punct[key] || key;
    }
    const named = { Enter: 'Enter', Tab: 'Tab', Escape: 'Escape', Backspace: 'Backspace', Delete: 'Delete', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Space: 'Space' };
    return named[key] || key;
  }

  const handlers = {
    read_page(args) {
      const body = document.body;
      let text = body ? (body.innerText || body.textContent || '') : '';
      const limit = Math.max(0, Number(args.limit) || 6000);
      return { ok: true, title: document.title || '', url: location.href, text: text.slice(0, limit), truncated: text.length > limit };
    },
    get_page_info() {
      return { ok: true, title: document.title || '', url: location.href, lang: document.documentElement?.lang || '', readyState: document.readyState || '' };
    },
    dom_snapshot(args) {
      if (!document.body) return { ok: true, url: location.href, title: document.title || '', items: [] };
      const items = buildIndex(Number(args.limit) || 80);
      return {
        ok: true, url: location.href, title: document.title || '',
        items: items.map(it => ({
          index: it.i, tag: it.tag, type: it.type, text: it.text, id: it.id,
          name: it.name, placeholder: it.placeholder, aria: it.aria,
          value: it.value, href: it.href, disabled: it.disabled
        }))
      };
    },
    click(args) {
      const el = resolve(args);
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      el.click();
      return describe(el, 'click');
    },
    click_at(args) {
      const x = Number(args.x), y = Number(args.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('x and y are required');
      const el = document.elementFromPoint(x, y);
      if (!el) throw new Error('No element at those coordinates');
      const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window, button: args.button === 'right' ? 2 : 0 };
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
      return describe(el, 'click_at');
    },
    fill(args) {
      const el = resolve(args);
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      if (args.clear !== false) setValue(el, '');
      setValue(el, String(args.value ?? ''));
      return describe(el, 'fill');
    },
    press_key(args) {
      const key = String(args.key || '');
      if (args.selector !== undefined || args.index !== undefined || args.text !== undefined) resolve(args).focus();
      const target = document.activeElement || document.body || document.documentElement;
      if (!target) throw new Error('No target element for key press');
      const init = { key, code: keyCode(key), bubbles: true, cancelable: true };
      target.dispatchEvent(new KeyboardEvent('keydown', init));
      target.dispatchEvent(new KeyboardEvent('keypress', init));
      if (key.length === 1 && target.isContentEditable) {
        target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: key }));
      }
      target.dispatchEvent(new KeyboardEvent('keyup', init));
      return { ok: true, action: 'press_key', key, tag: target.tagName ? target.tagName.toLowerCase() : '' };
    },
    select_option(args) {
      const el = resolve(args);
      if (el.tagName !== 'SELECT') throw new Error('Element is not a select');
      const value = args.value !== undefined ? String(args.value) : null;
      if (value !== null) el.value = value;
      else {
        const wanted = norm(args.label).toLowerCase();
        const opt = Array.from(el.options).find(o => norm(o.text).toLowerCase() === wanted);
        if (!opt) throw new Error('Option not found: ' + args.label);
        el.value = opt.value;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return describe(el, 'select_option');
    },
    scroll(args) {
      const amount = Number(args.amount) || 600;
      const dy = args.direction === 'up' ? -amount : amount;
      if (args.toBottom) window.scrollTo(0, Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0));
      else window.scrollBy({ top: dy, behavior: 'smooth' });
      return { ok: true, action: 'scroll', y: window.scrollY };
    },
    get_links(args) {
      const filter = norm(args.filter).toLowerCase();
      const links = Array.from(document.querySelectorAll('a[href]'))
        .filter(a => visible(a))
        .filter(a => !filter || (norm(a.innerText) + ' ' + a.href).toLowerCase().includes(filter))
        .slice(0, Number(args.limit) || 50)
        .map(a => ({ text: norm(a.innerText).slice(0, 100), href: a.href }));
      return { ok: true, links };
    },
    extract(args) {
      const selector = String(args.selector || '');
      const attr = args.attribute;
      const out = Array.from(document.querySelectorAll(selector))
        .slice(0, Number(args.limit) || 50)
        .map(el => attr ? el.getAttribute(attr) : norm(el.textContent))
        .filter(v => v !== null && v !== '');
      return { ok: true, selector, values: out };
    },
    hover(args) {
      const el = resolve(args);
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const opts = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: window };
      el.dispatchEvent(new MouseEvent('mouseover', opts));
      el.dispatchEvent(new MouseEvent('mouseenter', opts));
      el.dispatchEvent(new MouseEvent('mousemove', opts));
      return describe(el, 'hover');
    },
    highlight(args) {
      const el = resolve(args);
      const old = el.style.outline;
      el.style.outline = '3px solid #7b74ff';
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      setTimeout(() => { el.style.outline = old; }, Number(args.ms) || 1500);
      return describe(el, 'highlight');
    },
    render_html(args) {
      const html = String(args.html || '');
      if (!document.body) {
        // Some pages (rare) may not have a body yet.
        document.documentElement.appendChild(document.createElement('body'));
      }
      document.body.innerHTML = html;
      if (args.title) document.title = String(args.title);
      window.scrollTo(0, 0);
      return { ok: true, action: 'render_html', chars: html.length, title: document.title || '', url: location.href };
    }
  };

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.type !== 'DOM_TOOL') return false;
    try {
      const handler = handlers[msg.name];
      if (!handler) throw new Error('Unknown DOM tool: ' + msg.name);
      const result = handler(msg.args || {});
      if (result && typeof result.then === 'function') {
        result.then(r => sendResponse(r)).catch(e => sendResponse({ ok: false, error: e?.message || String(e) }));
      } else sendResponse(result);
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
    return true;
  });
})();
