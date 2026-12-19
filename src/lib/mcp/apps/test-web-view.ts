import { defineApp } from '@lovable.dev/mcp-js';

// Live view for test_web: shows the real page (same render the cloud browser used),
// replaying the session's actions on screen. When the cloud browser could not run,
// the real result from this view is sent to the AI.
const html = String.raw`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Depof test_web</title>
<style>
  html,body{margin:0;padding:0;background:#0b1220;color:#e6edf3;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  #bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid #1f2a3d;font-size:12px}
  #logo{color:#39ff88;font-weight:700}
  .pill{border:1px solid #1f2a3d;border-radius:999px;padding:2px 8px;color:#9fb0c7}
  .live{color:#39ff88;border-color:#39ff8855}.wait{color:#ffd166;border-color:#ffd16655}.bad{color:#ff6b6b}
  #wrap{position:relative;height:520px;background:#fff}
  #frame{width:100%;height:100%;border:0;display:block;background:#fff}
  #log{margin:0;padding:8px 10px;font-size:12px;max-height:150px;overflow:auto;border-top:1px solid #1f2a3d}
  #log div{padding:1px 0}.ok{color:#39ff88}.info{color:#58a6ff}
</style>
</head>
<body>
<div id="bar"><span id="logo">depof · test_web</span><span id="name" class="pill">cargando…</span><span id="state" class="pill wait">esperando</span></div>
<div id="wrap"></div>
<div id="log"><div class="info">Esperando la web del espacio…</div></div>
<script>
(function(){
  var nextId = 1, pending = {}, meta = null, frame = null, sentFallback = false;
  var wrap = document.getElementById('wrap'), logBox = document.getElementById('log'), stateEl = document.getElementById('state');
  function post(m){ try { window.parent.postMessage(m, '*'); } catch (e) {} }
  function request(method, params){ var id = nextId++; post({ jsonrpc: '2.0', id: id, method: method, params: params || {} }); return new Promise(function(res, rej){ pending[id] = { res: res, rej: rej }; setTimeout(function(){ if (pending[id]) { delete pending[id]; rej(new Error('timeout')); } }, 20000); }); }
  function notify(method, params){ post({ jsonrpc: '2.0', method: method, params: params || {} }); }
  function log(t, c){ var d = document.createElement('div'); d.className = c || ''; d.textContent = t; logBox.appendChild(d); logBox.scrollTop = logBox.scrollHeight; }
  function setState(t, c){ stateEl.textContent = t; stateEl.className = 'pill ' + (c || ''); }
  function size(){ notify('ui/notifications/size-changed', { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }); }

  window.addEventListener('message', function(e){
    var m = e.data;
    if (frame && e.source === frame.contentWindow && m && typeof m.type === 'string') return onPage(m);
    if (e.source !== window.parent || !m || m.jsonrpc !== '2.0') return;
    if (m.id != null && !m.method) { var p = pending[m.id]; if (p) { delete pending[m.id]; m.error ? p.rej(new Error(m.error.message || 'error')) : p.res(m.result); } return; }
    if (m.method === 'ui/notifications/tool-result') return onResult(m.params || {});
    if (m.method === 'ui/resource-teardown' && m.id != null) return post({ jsonrpc: '2.0', id: m.id, result: {} });
    if (m.method === 'ping' && m.id != null) post({ jsonrpc: '2.0', id: m.id, result: {} });
  });

  function onResult(result){
    var d = result && result._meta && result._meta.depof_test_web;
    if (!d || !d.live_url) { setState('sin web', 'bad'); log('Esta respuesta no trae una web para mostrar.', 'bad'); return; }
    meta = d; sentFallback = false;
    document.getElementById('name').textContent = d.space_name || 'espacio';
    setState('ejecutando', 'wait');
    log(d.cloud ? 'El navegador en la nube ya probó la web; aquí se repite en vivo.' : 'El navegador en la nube no respondió: esta vista ejecuta la web y enviará el resultado real a la IA.', 'info');
    if (frame) frame.remove();
    frame = document.createElement('iframe'); frame.id = 'frame';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
    frame.setAttribute('allow', 'clipboard-read; clipboard-write');
    frame.src = d.live_url; wrap.appendChild(frame); size();
  }

  function onPage(m){
    if (m.type === 'depof-test-web:step' && m.step) {
      var s = m.step; if (meta && s.n <= meta.previous) return;
      log((s.ok ? '✓ ' : '✗ ') + s.accion + ': ' + s.detalle, s.ok ? 'ok' : 'bad');
    }
    if (m.type === 'depof-test-web:done' && m.result) {
      var r = m.result, mine = (r.acciones || []).slice(meta ? meta.previous : 0);
      var ok = mine.every(function(a){ return a.ok; });
      setState(ok ? 'listo' : 'con fallos', ok ? 'live' : 'bad');
      (r.consola || []).filter(function(c){ return c.nivel === 'error'; }).slice(-3).forEach(function(c){ log('consola: ' + c.texto, 'bad'); });
      var summary = { resultado: ok ? 'ok' : 'fallo', fuente: 'vista en vivo de test_web', acciones: mine, estado: r.estado, errores_consola: (r.consola || []).filter(function(c){ return c.nivel === 'error'; }), red: r.red, dialogos: r.dialogos };
      var text = 'Resultado real de test_web (' + (meta && meta.space_name || 'espacio') + '): ' + JSON.stringify(summary).slice(0, 12000);
      request('ui/update-model-context', { content: [{ type: 'text', text: text }], structuredContent: { depof_test_web: summary } }).catch(function(){});
      if (meta && !meta.cloud && !sentFallback) { sentFallback = true; request('ui/message', { role: 'user', content: [{ type: 'text', text: text }] }).catch(function(){}); }
      size();
    }
  }

  request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'depof-test-web', version: '2.0.0' }, appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] } })
    .then(function(){ notify('ui/notifications/initialized', {}); size(); })
    .catch(function(){ notify('ui/notifications/initialized', {}); });
})();
</script>
</body>
</html>`;

export const testWebApp = defineApp({
  name: 'test-web',
  title: 'Probar una web (depof)',
  description: 'Vista en vivo de la web de un espacio de depof ejecutándose de verdad, con las acciones de test_web.',
  html,
  prefersBorder: true,
  csp: { frameDomains: ['https://depofmcp.lovable.app'] },
});
