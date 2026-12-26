import { defineApp } from '@lovable.dev/mcp-js';

// Tarjeta de entra_tinyfish: HTML en línea, igual que test_web y depof_inspector.
// (El import ?mcp-app con <style> en línea rompía el build.)
const html = String.raw`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TinyFish de Depof</title>
<style>
  html,body{margin:0;padding:0;background:#0b1220;color:#e6edf3;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  #bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 12px;border-bottom:1px solid #263247;font-size:12px}
  #logo{color:#39ff88;font-weight:700}
  .pill{border:1px solid #263247;border-radius:999px;padding:3px 9px;color:#a8b7cb}
  .ok{color:#39ff88;border-color:#39ff8855}.wait{color:#ffd166;border-color:#ffd16655}.bad{color:#ff7777;border-color:#ff777755}
  main{padding:12px;display:grid;gap:12px}
  section{border:1px solid #263247;border-radius:10px;overflow:hidden}
  h3{margin:0;padding:9px 11px;background:#111c2d;border-bottom:1px solid #263247;font-size:12px;color:#a8b7cb}
  .body{padding:11px;font-size:13px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
  ol{margin:0;padding:10px 12px 10px 34px;font-size:12px;line-height:1.6}
  li{padding:2px 0}
    #open{display:none;padding:9px 11px;color:#39ff88;font-size:12px;text-decoration:underline}
  #errors{color:#ff8b8b}
  #empty{color:#9aabc1}
</style>
</head>
<body>
<div id="bar"><span id="logo">depof · TinyFish</span><span id="space" class="pill">espacio</span><span id="state" class="pill wait">esperando</span></div>
<main>
  <section id="replyBox" hidden><h3>Respuesta de TinyFish</h3><div id="reply" class="body"></div></section>
  <section id="stepsBox" hidden><h3>Pasos realizados</h3><ol id="steps"></ol></section>
  <section id="browser" hidden><h3>Chromium en vivo</h3><div class="body">TinyFish abrió un Chromium real para la prueba. Ábrelo para verlo en vivo (puede dejar de estar disponible al terminar).</div><a id="open" href="#" target="_blank" rel="noopener noreferrer">Abrir Chromium en vivo ↗</a></section>
  <section id="resultBox" hidden><h3>Resultado de la prueba</h3><div id="summary" class="body"></div><div id="errors" class="body"></div></section>
  <p id="empty" class="body">Esperando el resultado de TinyFish…</p>
</main>
<script>
(function(){
  var pending={},nextId=1;
  function request(method,params){var id=nextId++;window.parent.postMessage({jsonrpc:'2.0',id:id,method:method,params:params||{}},'*');return new Promise(function(resolve,reject){pending[id]={resolve:resolve,reject:reject};setTimeout(function(){if(pending[id]){delete pending[id];reject(new Error('timeout'));}},12000);});}
  function notify(method,params){window.parent.postMessage({jsonrpc:'2.0',method:method,params:params||{}},'*');}
  function setText(id,value){document.getElementById(id).textContent=value||'';}
  function safeUrl(value){try{var u=new URL(value);var h=u.hostname.toLowerCase();var allowed=h==='tinyfish.io'||h.endsWith('.tinyfish.io')||h==='tinyfish.ai'||h.endsWith('.tinyfish.ai')||h.endsWith('.unikraft.app');return u.protocol==='https:'&&allowed?u.href:null;}catch(e){return null;}}
  function render(data){
    if(!data){setText('state','sin resultado');document.getElementById('state').className='pill bad';setText('empty','TinyFish no devolvió datos para mostrar.');return;}
    document.getElementById('empty').hidden=true;
    setText('space',data.espacio||'espacio');
    var result=data.resultado_prueba;
    setText('state',result?(result.ok?'prueba correcta':'se encontraron problemas'):(data.respuesta_tinyfish?'respuesta recibida':'terminado'));
    document.getElementById('state').className='pill '+(result?(result.ok?'ok':'bad'):'ok');
    if(data.respuesta_tinyfish){document.getElementById('replyBox').hidden=false;setText('reply',data.respuesta_tinyfish);}
    if(Array.isArray(data.pasos)&&data.pasos.length){
      document.getElementById('stepsBox').hidden=false;
      var list=document.getElementById('steps');list.textContent='';
      data.pasos.forEach(function(step){var li=document.createElement('li');li.textContent=step;list.appendChild(li);});
    }
    var live=safeUrl(data.chromium_en_vivo);
    if(live){
      document.getElementById('browser').hidden=false;
      var link=document.getElementById('open');link.href=live;link.style.display='inline-block';
      link.onclick=function(ev){ev.preventDefault();request('ui/open-link',{url:live}).catch(function(){window.open(live,'_blank','noopener');});};
    }
    if(result){
      document.getElementById('resultBox').hidden=false;
      setText('summary',(result.summary||'La prueba terminó.')+'\nURL: '+(result.url||'no indicada'));
      if(Array.isArray(result.errors)&&result.errors.length){setText('errors','Errores encontrados:\n• '+result.errors.join('\n• '));}
      else {setText('errors','No se informaron errores.');}
    }
    notify('ui/notifications/size-changed',{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight});
  }
  window.addEventListener('message',function(e){
    var m=e.data;if(e.source!==window.parent||!m||m.jsonrpc!=='2.0')return;
    if(m.id!=null&&!m.method){var p=pending[m.id];if(p){delete pending[m.id];m.error?p.reject(new Error(m.error.message||'error')):p.resolve(m.result);}return;}
    if(m.method==='ui/notifications/tool-result'){
      var result=m.params||{};
      var data=result._meta&&result._meta.depof_entra_tinyfish;
      if(!data&&result.structuredContent)data=result.structuredContent;
      if(!data&&Array.isArray(result.content)){try{data=JSON.parse(result.content.find(function(x){return x.type==='text';}).text);}catch(e){}}
      render(data);
    }
    if(m.method==='ui/resource-teardown'&&m.id!=null)window.parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
    if(m.method==='ping'&&m.id!=null)window.parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
  });
  request('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'depof-entra-tinyfish',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline','fullscreen']}})
    .then(function(){notify('ui/notifications/initialized',{});})
    .catch(function(){notify('ui/notifications/initialized',{});});
})();
</script>
</body>
</html>`;

export const entraTinyFishApp = defineApp({
  name: 'entra-tinyfish',
  title: 'Entrar a TinyFish',
  description: 'Muestra la respuesta de TinyFish, los pasos de la prueba y Chromium en vivo.',
  html,
  prefersBorder: true,
});
