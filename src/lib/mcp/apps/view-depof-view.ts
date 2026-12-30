import { defineApp } from '@lovable.dev/mcp-js';

// Vista en vivo de view_depof: un navegador propio de depof (pestaña, barra de enlace, atrás/recargar)
// con la web real de depof. Envía las acciones de la IA al puente de depof y devuelve el resultado.
const html = String.raw`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>depof · view_depof</title>
<style>
  :root{--bg:#0e1420;--panel:#161d2b;--bar:#1d2535;--line:#273147;--txt:#e7ecf5;--mut:#8f9bb3;--pri:#3ee08f}
  *{box-sizing:border-box}
  html,body{margin:0;background:var(--bg);color:var(--txt);font:13px system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  #win{border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--panel)}
  #tabs{display:flex;align-items:flex-end;gap:6px;padding:8px 10px 0;background:var(--bg)}
  .dots{display:flex;gap:6px;margin:0 8px 9px 2px}.dots i{width:10px;height:10px;border-radius:50%;background:#2b3448;display:block}
  #tab{display:flex;align-items:center;gap:8px;max-width:260px;padding:8px 14px;border-radius:12px 12px 0 0;background:var(--panel);border:1px solid var(--line);border-bottom:0}
  #fav{width:16px;height:16px;border-radius:5px;background:var(--pri);color:#05140c;font:700 10px ui-monospace,monospace;display:grid;place-items:center}
  #title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #tools{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid var(--line)}
  .b{width:30px;height:30px;border-radius:50%;border:0;background:transparent;color:var(--mut);font-size:16px;cursor:pointer}
  .b:hover{background:var(--bar);color:var(--txt)}
  #url{flex:1;display:flex;align-items:center;gap:8px;height:34px;padding:0 14px;border-radius:999px;background:var(--bar);color:var(--txt);overflow:hidden}
  #url span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #lock{color:var(--pri)}
  #ai{font-size:11px;padding:4px 10px;border-radius:999px;border:1px solid #3ee08f55;color:var(--pri);white-space:nowrap}
  #ai.wait{color:#ffd166;border-color:#ffd16655}#ai.bad{color:#ff7b7b;border-color:#ff7b7b55}
  #wrap{position:relative;height:560px;background:#0b0f17}
  #wrap iframe{width:100%;height:100%;border:0;display:block}
  #glow{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 2px #3ee08f00;transition:box-shadow .4s}
  #glow.on{box-shadow:inset 0 0 0 2px #3ee08f88,inset 0 0 40px #3ee08f33}
  #log{margin:0;padding:8px 12px;max-height:140px;overflow:auto;border-top:1px solid var(--line);font:12px ui-monospace,monospace;color:var(--mut)}
  .ok{color:var(--pri)}.bad{color:#ff7b7b}
</style>
</head>
<body>
<div id="win">
  <div id="tabs"><div class="dots"><i></i><i></i><i></i></div><div id="tab"><span id="fav">d</span><span id="title">depof</span></div></div>
  <div id="tools">
    <button class="b" id="back" title="Atrás">&#8592;</button>
    <button class="b" id="reload" title="Recargar">&#8635;</button>
    <div id="url"><span id="lock">&#128274;</span><span id="urltext">depof.lovable.app</span></div>
    <span id="ai" class="wait">esperando</span>
  </div>
  <div id="wrap"><div id="glow"></div></div>
  <div id="log"><div>Abriendo depof…</div></div>
</div>
<script>
(function(){
  var nextId=1,pending={},frame=null,meta=null,runId=null,sent=false;
  var wrap=document.getElementById('wrap'),logBox=document.getElementById('log'),ai=document.getElementById('ai'),glow=document.getElementById('glow');
  function post(m){try{window.parent.postMessage(m,'*')}catch(e){}}
  function request(method,params){var id=nextId++;post({jsonrpc:'2.0',id:id,method:method,params:params||{}});return new Promise(function(res,rej){pending[id]={res:res,rej:rej};setTimeout(function(){if(pending[id]){delete pending[id];rej(new Error('timeout'))}},20000)})}
  function notify(method,params){post({jsonrpc:'2.0',method:method,params:params||{}})}
  function log(t,c){var d=document.createElement('div');d.className=c||'';d.textContent=t;logBox.appendChild(d);logBox.scrollTop=logBox.scrollHeight}
  function state(t,c){ai.textContent=t;ai.id='ai';ai.className=c||''}
  function size(){notify('ui/notifications/size-changed',{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight})}
  function showUrl(u,t){try{var x=new URL(u);x.searchParams.delete('depof_view');document.getElementById('urltext').textContent=x.host+(x.pathname==='/'?'':x.pathname)+(x.search||'')}catch(e){}if(t)document.getElementById('title').textContent=t}
  function open(url){if(frame)frame.remove();frame=document.createElement('iframe');frame.setAttribute('allow','clipboard-read; clipboard-write');frame.src=url;wrap.insertBefore(frame,glow);showUrl(url);size()}
  document.getElementById('reload').onclick=function(){if(meta)open(meta.url)};
  document.getElementById('back').onclick=function(){if(frame)frame.contentWindow.postMessage({type:'depof-view:run',id:'manual-'+Date.now(),acciones:[{tipo:'volver'}]},'https://depof.lovable.app')};

  window.addEventListener('message',function(e){
    var m=e.data;
    if(frame&&e.source===frame.contentWindow&&m&&typeof m.type==='string')return onDepof(m);
    if(e.source!==window.parent||!m||m.jsonrpc!=='2.0')return;
    if(m.id!=null&&!m.method){var p=pending[m.id];if(p){delete pending[m.id];m.error?p.rej(new Error(m.error.message||'error')):p.res(m.result)}return}
    if(m.method==='ui/notifications/tool-result')return onResult(m.params||{});
    if((m.method==='ui/resource-teardown'||m.method==='ping')&&m.id!=null)post({jsonrpc:'2.0',id:m.id,result:{}});
  });

  function onResult(r){
    var d=r&&r._meta&&r._meta.depof_view;
    if(!d||!d.url){state('sin enlace','bad');log('Esta respuesta no trae un enlace de depof.','bad');return}
    meta=d;sent=false;runId='run-'+Date.now();state('abriendo','wait');open(d.url);
  }

  function onDepof(m){
    if(m.type==='depof-view:url'){showUrl(m.url,m.titulo);return}
    if(m.type==='depof-view:ready'){
      showUrl(m.url,m.titulo);
      if(meta&&runId&&!sent){sent=true;state('trabajando','wait');glow.className='on';log('depof abierto. La IA empieza…','ok');frame.contentWindow.postMessage({type:'depof-view:run',id:runId,acciones:meta.acciones||[]},'https://depof.lovable.app')}
      return;
    }
    if(m.type==='depof-view:step'&&m.paso){var s=m.paso;log((s.ok?'✓ ':'✗ ')+s.accion+' — '+s.detalle,s.ok?'ok':'bad');showUrl(m.url);return}
    if(m.type==='depof-view:done'&&m.resultado){
      glow.className='';
      if(String(m.id).indexOf('manual-')===0)return;
      var r=m.resultado,ok=r.resultado==='ok';
      state(ok?'listo':r.resultado,ok?'':'bad');
      var text='Resultado real de view_depof: '+JSON.stringify(r).slice(0,14000);
      request('ui/update-model-context',{content:[{type:'text',text:text}],structuredContent:{depof_view:r}}).catch(function(){});
      request('ui/message',{role:'user',content:[{type:'text',text:text}]}).catch(function(){});
      size();
    }
  }

  setTimeout(function(){if(meta&&!sent){state('sin respuesta','bad');log('depof no respondió. Puede que esta versión de depof aún no tenga el puente de view_depof publicado.','bad')}},25000);
  request('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'depof-view',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline','fullscreen']}})
    .then(function(){notify('ui/notifications/initialized',{});size()}).catch(function(){notify('ui/notifications/initialized',{})});
})();
</script>
</body>
</html>`;

export const viewDepofApp = defineApp({
  name: 'view-depof',
  title: 'Ver y usar depof',
  description: 'Navegador en vivo con la web real de depof, que la IA maneja con acciones (tocar, escribir, navegar).',
  html,
  prefersBorder: false,
  csp: { frameDomains: ['https://depof.lovable.app'] },
});
