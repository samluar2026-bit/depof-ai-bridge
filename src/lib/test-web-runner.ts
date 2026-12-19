// In-page runner injected into the rendered space for test_web. It runs in a real
// browser (the cloud browser and the live view), performs the actions with real
// DOM events, records what actually changed and publishes the result as JSON.
import type { TestWebAction } from './test-web';

const RUNNER = String.raw`
(function(){
  var CFG = window.__DEPOF_TW_CFG || { actions: [] };
  var consola = [], red = [], dialogos = [];
  function push(list, item, max){ list.push(item); if (list.length > (max || 40)) list.shift(); }
  ['error','warn','log','info'].forEach(function(level){
    var orig = console[level];
    console[level] = function(){
      try { push(consola, { nivel: level, texto: Array.prototype.map.call(arguments, function(a){ try { return typeof a === 'string' ? a : (a instanceof Error ? a.message : JSON.stringify(a)); } catch (e) { return String(a); } }).join(' ').slice(0, 400) }); } catch (e) {}
      return orig && orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function(e){ if (e && e.message) push(consola, { nivel: 'error', texto: (e.message + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : '')).slice(0, 400) }); }, true);
  window.addEventListener('unhandledrejection', function(e){ var r = e && e.reason; push(consola, { nivel: 'error', texto: ('Promesa rechazada: ' + (r && r.message ? r.message : String(r))).slice(0, 400) }); });
  window.alert = function(m){ push(dialogos, { tipo: 'alert', texto: String(m).slice(0, 300) }); };
  window.confirm = function(m){ push(dialogos, { tipo: 'confirm', texto: String(m).slice(0, 300), respuesta: true }); return true; };
  window.prompt = function(m, d){ push(dialogos, { tipo: 'prompt', texto: String(m).slice(0, 300), respuesta: d || '' }); return d || ''; };

  // fetch with CORS fallback through the depof proxy, so "Failed to fetch" from CORS does not break the page.
  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  if (origFetch && CFG.proxy) {
    window.fetch = function(input, init){
      var url = typeof input === 'string' ? input : (input && input.url) || String(input);
      var method = (init && init.method) || (input && input.method) || 'GET';
      return origFetch(input, init).then(function(res){ push(red, { url: url.slice(0, 200), metodo: method, estado: res.status }); return res; }, function(err){
        var abs; try { abs = new URL(url, location.href); } catch (e) { abs = null; }
        if (!abs || !/^https?:$/.test(abs.protocol) || abs.href.indexOf(CFG.proxy) === 0) { push(red, { url: url.slice(0, 200), metodo: method, error: String(err && err.message || err) }); throw err; }
        var headers = {}; try { new Headers((init && init.headers) || (input && input.headers) || {}).forEach(function(v, k){ headers[k] = v; }); } catch (e) {}
        return origFetch(CFG.proxy + '?url=' + encodeURIComponent(abs.href), { method: method, headers: headers, body: init && init.body }).then(function(res){ push(red, { url: url.slice(0, 200), metodo: method, estado: res.status, via: 'proxy depof (CORS)' }); return res; }, function(e2){ push(red, { url: url.slice(0, 200), metodo: method, error: String(e2 && e2.message || e2) }); throw e2; });
      });
    };
  }

  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  function visible(el){ if (!el || !el.getBoundingClientRect) return false; var r = el.getBoundingClientRect(); var s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; }
  function textOf(el){ return ((el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || '') + '').replace(/\s+/g, ' ').trim(); }
  function cssPath(el){
    if (el.id) return '#' + CSS.escape(el.id);
    var parts = [];
    while (el && el.nodeType === 1 && parts.length < 4) {
      var p = el.tagName.toLowerCase();
      if (el.id) { parts.unshift('#' + CSS.escape(el.id)); break; }
      var sib = el.parentElement ? Array.prototype.filter.call(el.parentElement.children, function(c){ return c.tagName === el.tagName; }) : [];
      if (sib.length > 1) p += ':nth-of-type(' + (sib.indexOf(el) + 1) + ')';
      parts.unshift(p); el = el.parentElement;
    }
    return parts.join(' > ');
  }
  function describe(el){ if (!el) return null; var t = textOf(el).slice(0, 60); return '<' + el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.tagName === 'INPUT' && el.type ? ' type=' + el.type : '') + '>' + (t ? ' "' + t + '"' : '') + ' (' + cssPath(el) + ')'; }
  var CLICKABLE = 'button, a, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], input, textarea, select, summary, label, [onclick], [tabindex], [contenteditable=""], [contenteditable=true]';
  var FIELD = 'input:not([type=button]):not([type=submit]):not([type=reset]):not([type=hidden]), textarea, select, [contenteditable=""], [contenteditable=true]';
  function fieldLabel(el){
    var parts = [el.placeholder, el.name, el.id, el.getAttribute('aria-label'), el.title];
    if (el.id) { var l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) parts.push(textOf(l)); }
    var wrap = el.closest && el.closest('label'); if (wrap) parts.push(textOf(wrap));
    return parts.filter(Boolean).join(' | ');
  }
  function find(target, onlyFields){
    if (!target) return null;
    var t = String(target).trim();
    var looksCss = /^[#.\[]|^[a-z]+[\[.#:>\s]|^[a-z]+$/i.test(t) && !/\s{2,}/.test(t);
    if (looksCss) { try { var q = document.querySelectorAll(t); for (var i = 0; i < q.length; i++) if (visible(q[i])) return q[i]; if (q[0]) return q[0]; } catch (e) {} }
    var low = t.toLocaleLowerCase();
    var list = Array.prototype.slice.call(document.querySelectorAll(onlyFields ? FIELD : CLICKABLE)).filter(visible);
    var best = null, score = 0;
    list.forEach(function(el){
      var label = ((onlyFields ? fieldLabel(el) : textOf(el) + ' | ' + fieldLabel(el)) || '').toLocaleLowerCase();
      var s = 0;
      label.split(' | ').forEach(function(part){ part = part.trim(); if (!part) return; if (part === low) s = Math.max(s, 3); else if (part.indexOf(low) === 0) s = Math.max(s, 2); else if (part.indexOf(low) >= 0) s = Math.max(s, 1); });
      if (s > score) { score = s; best = el; }
    });
    if (best) return best;
    if (onlyFields) return null;
    // Any visible element whose own text matches (custom clickable divs).
    var all = document.body ? document.body.querySelectorAll('*') : [];
    for (var j = all.length - 1; j >= 0; j--) { var el = all[j]; if (el.children.length > 3 || !visible(el)) continue; var tx = textOf(el).toLocaleLowerCase(); if (tx === low) return el; }
    for (var k = all.length - 1; k >= 0; k--) { var el2 = all[k]; if (el2.children.length > 3 || !visible(el2)) continue; if (textOf(el2).toLocaleLowerCase().indexOf(low) >= 0) return el2; }
    return null;
  }
  function point(el){ var r = el.getBoundingClientRect(); return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true, composed: true, view: window, button: 0 }; }
  function mouse(el, type, P){ var E = /^pointer/.test(type) && window.PointerEvent ? PointerEvent : MouseEvent; var o = Object.assign({}, P, /^pointer/.test(type) ? { pointerId: 1, pointerType: 'mouse', isPrimary: true } : {}); if (/down$/.test(type)) o.buttons = 1; return el.dispatchEvent(new E(type, o)); }
  function realClick(el){
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
    var P = point(el);
    var top = document.elementFromPoint(P.clientX, P.clientY);
    var target = top && (el === top || el.contains(top)) ? top : el;
    ['pointerover','pointerenter','mouseover','mouseenter','pointermove','mousemove','pointerdown','mousedown'].forEach(function(t){ mouse(target, t, P); });
    if (el.focus) try { el.focus({ preventScroll: true }); } catch (e) {}
    ['pointerup','mouseup'].forEach(function(t){ mouse(target, t, P); });
    target.click ? target.click() : mouse(target, 'click', P);
    return target !== el ? 'el clic cayó en ' + describe(target) : null;
  }
  var KEYS = { space: [' ', 'Space', 32], ' ': [' ', 'Space', 32], enter: ['Enter', 'Enter', 13], tab: ['Tab', 'Tab', 9], escape: ['Escape', 'Escape', 27], esc: ['Escape', 'Escape', 27], backspace: ['Backspace', 'Backspace', 8], delete: ['Delete', 'Delete', 46], arrowup: ['ArrowUp', 'ArrowUp', 38], arrowdown: ['ArrowDown', 'ArrowDown', 40], arrowleft: ['ArrowLeft', 'ArrowLeft', 37], arrowright: ['ArrowRight', 'ArrowRight', 39], home: ['Home', 'Home', 36], end: ['End', 'End', 35], pageup: ['PageUp', 'PageUp', 33], pagedown: ['PageDown', 'PageDown', 34], barra: [' ', 'Space', 32], espacio: [' ', 'Space', 32] };
  function keyInfo(name){
    var k = KEYS[name.toLowerCase()]; if (k) return { key: k[0], code: k[1], keyCode: k[2] };
    if (/^f\d{1,2}$/i.test(name)) return { key: name.toUpperCase(), code: name.toUpperCase(), keyCode: 111 + Number(name.slice(1)) };
    if (name.length === 1) { var up = name.toUpperCase(); return { key: name, code: /[a-z]/i.test(name) ? 'Key' + up : /\d/.test(name) ? 'Digit' + name : name, keyCode: up.charCodeAt(0) }; }
    return { key: name, code: name, keyCode: 0 };
  }
  function insertText(el, text){
    var proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, 'value'); setter = setter && setter.set;
    if (el.isContentEditable) { el.textContent = text; } else if (setter) setter.call(el, text); else el.value = text;
  }
  function pressKey(target, combo){
    var parts = combo.split('+').map(function(p){ return p.trim(); }).filter(Boolean);
    var name = parts.pop() || ''; var mods = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
    parts.forEach(function(m){ m = m.toLowerCase(); if (m === 'control' || m === 'ctrl') mods.ctrlKey = true; else if (m === 'shift') mods.shiftKey = true; else if (m === 'alt') mods.altKey = true; else if (m === 'meta' || m === 'cmd') mods.metaKey = true; });
    var info = keyInfo(name);
    var o = Object.assign({ key: info.key, code: info.code, keyCode: info.keyCode, which: info.keyCode, bubbles: true, cancelable: true, composed: true }, mods);
    var notPrevented = target.dispatchEvent(new KeyboardEvent('keydown', o));
    if (info.key.length === 1 || info.key === 'Enter') target.dispatchEvent(new KeyboardEvent('keypress', o));
    var effect = null;
    if (notPrevented) {
      var tag = (target.tagName || '').toLowerCase(), type = (target.type || '').toLowerCase();
      if ((info.key === ' ' || info.key === 'Enter') && (tag === 'button' || tag === 'a' && info.key === 'Enter' || (tag === 'input' && /^(button|submit|reset|checkbox|radio)$/.test(type)) || target.getAttribute && target.getAttribute('role') === 'button')) { target.click(); effect = 'activó ' + describe(target); }
      else if (info.key === 'Enter' && tag === 'input' && target.form) { if (target.form.requestSubmit) target.form.requestSubmit(); else target.form.submit(); effect = 'envió el formulario'; }
      else if (info.key === 'Tab') { var f = Array.prototype.slice.call(document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter(visible); var i = f.indexOf(document.activeElement); var n = f[(i + (mods.shiftKey ? -1 : 1) + f.length) % f.length]; if (n) { n.focus(); effect = 'foco en ' + describe(n); } }
      else if (info.key.length === 1 && !mods.ctrlKey && !mods.metaKey && (tag === 'input' || tag === 'textarea' || target.isContentEditable)) { insertText(target, (target.isContentEditable ? target.textContent : target.value) + info.key); target.dispatchEvent(new InputEvent('input', { bubbles: true, data: info.key, inputType: 'insertText' })); effect = 'escribió "' + info.key + '"'; }
      else if (info.key === 'Backspace' && (tag === 'input' || tag === 'textarea')) { insertText(target, target.value.slice(0, -1)); target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' })); effect = 'borró un carácter'; }
      else if (/^Arrow|^Page|^Home$|^End$/.test(info.key) && (target === document.body || target === document.documentElement)) { var dy = { ArrowDown: 60, ArrowUp: -60, PageDown: innerHeight * 0.9, PageUp: -innerHeight * 0.9, Home: -1e6, End: 1e6 }[info.key]; if (dy) { scrollBy(0, dy); effect = 'desplazó la página'; } }
    } else effect = 'la web capturó la tecla (preventDefault)';
    target.dispatchEvent(new KeyboardEvent('keyup', o));
    return effect;
  }
  function snapshotText(){
    var lines = ((document.body && document.body.innerText) || '').split('\n').map(function(l){ return l.trim(); }).filter(Boolean);
    document.querySelectorAll('input:not([type=hidden]):not([type=password]), textarea, select').forEach(function(el){
      var v = el.tagName === 'SELECT' ? (el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '') : (el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? 'marcado' : 'sin marcar') : el.value);
      if (v !== '') lines.push('[campo ' + (el.id || el.name || el.placeholder || el.tagName.toLowerCase()) + '] = ' + String(v).slice(0, 120));
    });
    return lines;
  }
  function diff(before, after){
    var b = {}, a = {}; before.forEach(function(l){ b[l] = (b[l] || 0) + 1; }); after.forEach(function(l){ a[l] = (a[l] || 0) + 1; });
    var added = after.filter(function(l){ if (b[l]) { b[l]--; return false; } return true; }).slice(0, 15);
    var removed = before.filter(function(l){ if (a[l]) { a[l]--; return false; } return true; }).slice(0, 15);
    return { aparecio: added.map(function(s){ return s.slice(0, 160); }), desaparecio: removed.map(function(s){ return s.slice(0, 160); }) };
  }
  function settle(maxMs){
    return new Promise(function(resolve){
      var last = Date.now(), start = Date.now();
      var mo = new MutationObserver(function(){ last = Date.now(); });
      try { mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); } catch (e) {}
      (function tick(){ if (Date.now() - last > 300 || Date.now() - start > maxMs) { mo.disconnect(); resolve(); } else setTimeout(tick, 80); })();
    });
  }
  async function run(a){
    var res = { accion: a.tipo, ok: false, detalle: '' };
    var before = snapshotText(), beforeUrl = location.href;
    try {
      if (a.tipo === 'click' || a.tipo === 'hover') {
        var el = find(a.objetivo);
        if (!el) throw new Error('No encontré "' + a.objetivo + '" en la página.');
        res.elemento = describe(el);
        if (a.tipo === 'click') { var note = realClick(el); res.detalle = 'Clic real en ' + res.elemento + (note ? '; ' + note : ''); }
        else { var P = point(el); ['pointerover','pointerenter','mouseover','mouseenter','pointermove','mousemove'].forEach(function(t){ mouse(el, t, P); }); res.detalle = 'Ratón encima de ' + res.elemento; }
      } else if (a.tipo === 'escribir') {
        var f = find(a.objetivo, true) || find(a.objetivo);
        if (!f) throw new Error('No encontré la casilla "' + a.objetivo + '".');
        if (!(f.matches && f.matches(FIELD))) { var inner = f.querySelector && f.querySelector(FIELD); if (inner) f = inner; else if (f.tagName === 'LABEL' && f.control) f = f.control; }
        if (!(f.matches && f.matches(FIELD))) throw new Error(describe(f) + ' no es una casilla de texto.');
        res.elemento = describe(f);
        try { f.scrollIntoView({ block: 'center' }); } catch (e) {}
        realClick(f); f.focus();
        if (a.limpiar !== false) { insertText(f, ''); f.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' })); }
        var text = a.texto || '';
        for (var i = 0; i < text.length; i++) {
          var ch = text[i], info = keyInfo(ch), o = { key: ch, code: info.code, keyCode: info.keyCode, which: info.keyCode, bubbles: true, cancelable: true };
          var go = f.dispatchEvent(new KeyboardEvent('keydown', o)); f.dispatchEvent(new KeyboardEvent('keypress', o));
          if (go) { f.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: ch, inputType: 'insertText' })); insertText(f, (f.isContentEditable ? f.textContent : f.value) + ch); f.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' })); }
          f.dispatchEvent(new KeyboardEvent('keyup', o));
          if (text.length < 80) await sleep(12);
        }
        f.dispatchEvent(new Event('change', { bubbles: true }));
        var val = f.isContentEditable ? f.textContent : f.value;
        res.valor = String(val).slice(0, 300);
        res.detalle = 'Tecleé ' + text.length + ' caracteres en ' + res.elemento + '; valor actual: "' + res.valor + '"' + (val !== text ? ' (la web lo cambió o limitó)' : '');
        if (a.enter) { var eff = pressKey(f, 'Enter'); res.detalle += '; Enter' + (eff ? ' → ' + eff : ''); }
      } else if (a.tipo === 'tecla') {
        var tgt = a.objetivo ? find(a.objetivo) : (document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body);
        if (!tgt) throw new Error('No encontré "' + a.objetivo + '".');
        if (a.objetivo && tgt.focus) tgt.focus();
        var effect = pressKey(tgt, a.texto || '');
        res.elemento = describe(tgt); res.detalle = 'Pulsé ' + a.texto + ' en ' + (tgt === document.body ? 'la página' : res.elemento) + (effect ? ' → ' + effect : '');
      } else if (a.tipo === 'esperar') {
        await sleep(a.ms || 0); res.detalle = 'Esperé ' + (a.ms || 0) + ' ms.';
      } else if (a.tipo === 'scroll') {
        if (a.objetivo) { var se = find(a.objetivo); if (!se) throw new Error('No encontré "' + a.objetivo + '".'); se.scrollIntoView({ block: 'center' }); res.detalle = 'Desplacé hasta ' + describe(se); }
        else { var y0 = scrollY; scrollBy(0, a.ms == null ? 600 : a.ms); res.detalle = 'Desplacé ' + Math.round(scrollY - y0) + ' px (ahora en ' + Math.round(scrollY) + ').'; }
      } else if (a.tipo === 'seleccionar') {
        var s = find(a.objetivo, true);
        if (!s || s.tagName !== 'SELECT') throw new Error('No encontré el desplegable "' + a.objetivo + '".');
        var want = String(a.texto).toLocaleLowerCase(), opt = Array.prototype.find.call(s.options, function(o){ return o.value.toLocaleLowerCase() === want || o.text.trim().toLocaleLowerCase() === want; }) || Array.prototype.find.call(s.options, function(o){ return o.text.toLocaleLowerCase().indexOf(want) >= 0; });
        if (!opt) throw new Error('El desplegable no tiene la opción "' + a.texto + '". Opciones: ' + Array.prototype.map.call(s.options, function(o){ return o.text.trim(); }).join(', '));
        insertText(s, opt.value); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true }));
        res.elemento = describe(s); res.detalle = 'Elegí "' + opt.text.trim() + '" en ' + res.elemento;
      } else if (a.tipo === 'navegar') {
        var to = String(a.texto);
        if (to.charAt(0) === '#') location.hash = to; else { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }
        res.detalle = 'Navegué a ' + to;
      } else if (a.tipo === 'js') {
        var fn = new Function('return (async () => {\n' + a.texto + '\n})()');
        var value = await fn();
        var out; try { out = JSON.stringify(value === undefined ? null : value); } catch (e) { out = String(value); }
        res.valor = (out || 'null').slice(0, 2000); res.detalle = 'JavaScript ejecutado; devolvió ' + res.valor.slice(0, 200);
      }
      res.ok = true;
    } catch (e) { res.ok = false; res.detalle = String(e && e.message || e); }
    await settle(a.tipo === 'esperar' ? 300 : 2000);
    res.cambios = diff(before, snapshotText());
    if (location.href !== beforeUrl) res.url_nueva = location.href;
    if (!res.cambios.aparecio.length && !res.cambios.desaparecio.length && res.ok && a.tipo !== 'esperar' && a.tipo !== 'js' && a.tipo !== 'scroll' && a.tipo !== 'hover') res.aviso = 'La acción se hizo, pero el texto visible de la página no cambió.';
    return res;
  }
  function state(){
    var els = Array.prototype.slice.call(document.querySelectorAll(CLICKABLE)).filter(visible).filter(function(el){ return !(el.matches && el.matches(FIELD)); }).slice(0, 50).map(function(el){ return { texto: textOf(el).slice(0, 60), selector: cssPath(el), tag: el.tagName.toLowerCase() }; });
    var fields = Array.prototype.slice.call(document.querySelectorAll(FIELD)).filter(visible).slice(0, 30).map(function(el){ return { etiqueta: fieldLabel(el).slice(0, 80), selector: cssPath(el), tipo: el.type || el.tagName.toLowerCase(), valor: el.type === 'password' ? '••••' : String(el.isContentEditable ? el.textContent : el.value || '').slice(0, 120) }; });
    return { titulo: document.title, ruta: location.pathname + location.search + location.hash, texto_visible: snapshotText().join('\n').slice(0, 3500), botones_y_enlaces: els, campos: fields };
  }
  async function main(){
    await new Promise(function(r){ if (document.readyState === 'complete') r(); else addEventListener('load', function(){ r(); }); });
    await sleep(400); await settle(6000);
    var results = [];
    for (var i = 0; i < CFG.actions.length; i++) {
      var r = await run(CFG.actions[i]); r.n = i + 1; results.push(r);
      if (CFG.liveTarget) try { parent.postMessage({ type: 'depof-test-web:step', step: r, total: CFG.actions.length }, '*'); } catch (e) {}
    }
    var out = { acciones: results, estado: state(), consola: consola, red: red.slice(-20), dialogos: dialogos };
    var pre = document.getElementById('__depof_result');
    if (!pre) { pre = document.createElement('script'); pre.type = 'application/json'; pre.id = '__depof_result'; document.documentElement.appendChild(pre); }
    pre.textContent = JSON.stringify(out);
    window.__DEPOF_RESULT = out;
    document.documentElement.setAttribute('data-depof-done', '1');
    try { parent.postMessage({ type: 'depof-test-web:done', result: out }, '*'); } catch (e) {}
  }
  main().catch(function(e){ window.__DEPOF_RESULT = { error: String(e) }; document.documentElement.setAttribute('data-depof-done', '1'); });
})();
`;

export function runnerScript(cfg: { actions: TestWebAction[]; proxy: string; liveTarget: boolean }): string {
  const json = JSON.stringify(cfg).replace(/</g, '\\u003c');
  return `<script>window.__DEPOF_TW_CFG=${json};</script><script>${RUNNER.replace(/<\/script/gi, '<\\/script')}</script>`;
}
