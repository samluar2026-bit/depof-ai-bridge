import { defineApp } from '@lovable.dev/mcp-js';

const html = String.raw`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Depof Inspector</title>
<style>
:root{color-scheme:dark;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#0b1220;color:#e6edf3}
*{box-sizing:border-box}body{margin:0;padding:14px}header{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border-bottom:1px solid #263449;padding-bottom:12px}
#logo{font-weight:800;color:#39ff88}.pill{border:1px solid #314158;border-radius:999px;padding:3px 9px;font-size:11px;color:#aab8ca}
main{padding-top:14px}.summary{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}.metric{background:#121d2e;border:1px solid #263449;border-radius:8px;padding:10px 12px;min-width:100px}.metric b{display:block;font-size:20px}.metric span{font-size:11px;color:#9fb0c7}
#status{font-weight:700}.ok{color:#39ff88}.bad{color:#ff7777}.warn{color:#ffd166}
section{margin-top:14px}h2{font-size:13px;color:#b7c6d9;margin:0 0 8px}.item{white-space:pre-wrap;overflow-wrap:anywhere;background:#121d2e;border:1px solid #263449;border-radius:6px;padding:8px 10px;margin:6px 0;font-size:12px}.empty{color:#91a3b9;font-size:12px}.foot{color:#8294aa;font-size:11px;margin-top:14px}
</style>
</head>
<body>
<header><span id="logo">depof · inspector</span><span class="pill">diagnóstico avanzado</span><span id="status" class="pill">Esperando análisis…</span></header>
<main>
<div class="summary">
 <div class="metric"><b id="checked">—</b><span>archivos revisados</span></div>
 <div class="metric"><b id="errors">—</b><span>errores detectados</span></div>
 <div class="metric"><b id="warnings">—</b><span>avisos</span></div>
</div>
<section><h2>ERRORES</h2><div id="errorList" class="empty">Ejecuta depof_inspector desde tu cliente MCP.</div></section>
<section><h2>AVISOS</h2><div id="warningList" class="empty">Sin resultados todavía.</div></section>
<section><h2>OPTIMIZACIONES PARA MÓVIL Y TABLET</h2><div id="optimizationList" class="empty">Sin recomendaciones todavía.</div></section>
<section><h2>ARCHIVOS OMITIDOS</h2><div id="skippedList" class="empty">Sin resultados todavía.</div></section>
<div class="foot">Las optimizaciones son recomendaciones estáticas y no modifican la web. Usa test_web para comprobar consola, red e interacciones reales.</div>
</main>
<script>
(function(){
 const $=id=>document.getElementById(id);
 function list(id,items,empty){const el=$(id);el.textContent='';if(!items||!items.length){el.className='empty';el.textContent=empty;return;}el.className='';items.forEach(v=>{const d=document.createElement('div');d.className='item';d.textContent=String(v);el.appendChild(d);});}
 function render(raw){
  let d=raw;if(typeof raw==='string'){try{d=JSON.parse(raw)}catch(e){list('errorList',[raw],'');return;}}
  if(d&&d.result&&typeof d.result==='object')d=d.result;
  const syntax=d.syntax||d.compilacion||{};
  const next=d.nextjs||null;
  const errors=next?(next.errors||[]):(syntax.errors||[]);
  const warnings=next?(next.warnings||[]):[];
  const optimizations=d.optimizaciones_responsive||[];
  $('checked').textContent=String(syntax.checked??d.archivos_revisados??'—');
  $('errors').textContent=String(d.errores_total??errors.length);
  $('warnings').textContent=String(d.avisos_total??warnings.length);
  $('status').textContent=errors.length?'Se encontraron errores':'Sin errores detectados';
  $('status').className='pill '+(errors.length?'bad':'ok');
  list('errorList',errors,'No se detectaron errores estáticos.');
  list('warningList',warnings,'Sin avisos.');
  list('optimizationList',optimizations,'Sin recomendaciones.');
  list('skippedList',syntax.skipped||[],'No se omitieron archivos.');
 }
 window.addEventListener('message',function(e){
  const m=e.data;if(!m||m.jsonrpc!=='2.0')return;
  if(m.method==='ui/notifications/tool-result'){
   const p=m.params||{};const sc=p.structuredContent;
   if(sc){render(sc);return;}
   const blocks=p.content||[];const t=blocks.find(x=>x&&x.type==='text');
   if(t)render(t.text);
  }
  if(m.method==='ping'&&m.id!=null)window.parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
 });
 let nextId=1;const pending={};
 function request(method,params){const id=nextId++;window.parent.postMessage({jsonrpc:'2.0',id:id,method:method,params:params||{}},'*');return new Promise((resolve,reject)=>{pending[id]={resolve:resolve,reject:reject};setTimeout(()=>{if(pending[id]){delete pending[id];reject(new Error('timeout'));}},10000);});}
 window.addEventListener('message',function(e){const m=e.data;if(!m||m.jsonrpc!=='2.0'||m.id==null||m.method)return;const p=pending[m.id];if(!p)return;delete pending[m.id];m.error?p.reject(new Error(m.error.message||'error')):p.resolve(m.result);});
 request('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'depof-inspector',version:'1.1.0'},appCapabilities:{availableDisplayModes:['inline','fullscreen']}}).then(()=>window.parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*')).catch(()=>window.parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*'));
})();
</script>
</body></html>`;

export const depofInspectorApp = defineApp({
  name: 'depof-inspector',
  title: 'Depof Inspector · Errores y optimizaciones',
  description: 'Tarjeta de diagnóstico estático, errores y recomendaciones responsive para móvil y tablet.',
  html,
  prefersBorder: true,
});
