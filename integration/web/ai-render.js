/* 学习不通 · AI 回答 Markdown 渲染模块：marked + DOMPurify + 公式占位保护 + 表格/代码块/链接增强 */
export function createAiMarkdownRenderer({ esc, renderKatex }) {
  return function renderAiMarkdown(src) {
      const text = String(src || '');
      if (!window.marked || !window.DOMPurify) {
        return `<p>${esc(text).replace(/\r\n?/g, '\n').replace(/\n/g, '<br/>')}</p>`;
      }
      const renderer = new window.marked.Renderer();
      // 与旧版安全边界一致：AI 回答里的原始 HTML 一律按文本转义，只允许 Markdown 生成的结构进入 DOMPurify
      renderer.html = (token) => esc(String(token.text ?? token.raw ?? ''));
      // v0.20.0：在 marked 解析前保护公式（$…$ / $$…$$ / \(…\) / \[…\]），避免反斜杠被 Markdown 吃掉
      const mathSlots = [];
      const protectMath = (segment) => {
        let out = String(segment || '');
        const store = (expr, display) => {
          const idx = mathSlots.length;
          mathSlots.push({ expr, display });
          return `SFMATH${idx}TOKEN`;
        };
        out = out.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => store(expr, true));
        out = out.replace(/\\\[([\s\S]+?)\\\]/g, (_, expr) => store(expr, true));
        out = out.replace(/\\\(([\s\S]+?)\\\)/g, (_, expr) => store(expr, false));
        out = out.replace(/\$([^$\n]+?)\$/g, (_, expr) => store(expr, false));
        return out;
      };
      const protectedText = text.split(/(`+[^`]*`+)/).map((seg, i) => (i % 2 === 1 ? seg : protectMath(seg))).join('');
      const raw = window.marked.parse(protectedText, { gfm: true, breaks: true, renderer });
      const clean = window.DOMPurify.sanitize(raw, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option', 'iframe', 'object', 'embed', 'link', 'meta'],
        FORBID_ATTR: ['style'],
      });
      const tpl = document.createElement('template');
      tpl.innerHTML = clean;
      const retag = (from, to) => tpl.content.querySelectorAll(from).forEach((el) => {
        const next = document.createElement(to);
        next.innerHTML = el.innerHTML;
        el.replaceWith(next);
      });
      // 对齐原有标题层级：`#` 对应 h2，`##` 对应 h3，`###/####` 对应 h4
      retag('h3', 'h4');
      retag('h2', 'h3');
      retag('h1', 'h2');
      retag('h5', 'h4');
      retag('h6', 'h4');
      if (mathSlots.length) {
        const mathWalker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
        const mathNodes = [];
        while (mathWalker.nextNode()) {
          const n = mathWalker.currentNode;
          if (!/SFMATH\d+TOKEN/.test(n.nodeValue || '')) continue;
          const pEl = n.parentElement;
          if (pEl && pEl.closest && pEl.closest('pre,code')) continue;
          mathNodes.push(n);
        }
        mathNodes.forEach((node) => {
          const parts = (node.nodeValue || '').split(/(SFMATH\d+TOKEN)/g);
          const frag = document.createDocumentFragment();
          parts.forEach((part) => {
            const m = /^SFMATH(\d+)TOKEN$/.exec(part);
            if (!m) { if (part) frag.appendChild(document.createTextNode(part)); return; }
            const slot = mathSlots[Number(m[1])];
            if (!slot) return;
            const wrap = document.createElement('span');
            wrap.className = slot.display ? 'sf-math-block' : 'sf-math';
            wrap.innerHTML = renderKatex(slot.expr, slot.display);
            frag.appendChild(wrap);
          });
          if (node.parentNode) node.parentNode.replaceChild(frag, node);
        });
      }
      tpl.content.querySelectorAll('pre').forEach((pre) => {
        pre.classList.add('ai-code');
        const code = pre.querySelector('code');
        const langClass = code && Array.from(code.classList).find((c) => c.startsWith('language-'));
        const lang = langClass ? langClass.slice(9).replace(/[^a-zA-Z0-9_-]/g, '') : '';
        if (lang) pre.dataset.lang = lang;
      });
      tpl.content.querySelectorAll('a').forEach((a) => {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      });
      tpl.content.querySelectorAll('table').forEach((table) => {
        const wrap = document.createElement('div');
        wrap.className = 'ai-table-wrap';
        table.parentNode.insertBefore(wrap, table);
        wrap.appendChild(table);
      });
      return tpl.innerHTML || '<p></p>';
  };
}
