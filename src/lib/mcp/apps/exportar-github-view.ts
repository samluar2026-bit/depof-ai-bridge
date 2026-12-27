import { defineApp } from '@lovable.dev/mcp-js';

const html = String.raw\`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Exportar espacio a GitHub · Depof</title>
<style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0b1220;color:#e6edf3}
*{box-sizing:border-box}body{margin:0;background:#0b1220;color:#e6edf3}
header{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:12px 14px;border-bottom:1px solid #263449}
#logo{font-weight:800;color:#39d98a}.pill{font-size:11px;border:1px solid #34445d;border-radius:999px;padding:3px 9px;color:#aebdd0}
main{display:grid;gap:12px;padding:14px}
section{border:1px solid #263449;border-radius:11px;background:#101a2b;overflow:hidden}
h2{font-size:13px;margin:0;padding:10px 12px;background:#142137;border-bottom:1px solid #263449;color:#c5d2e3}
.body{padding:12px;font-size:13px;line-height:1.55;overflow-wrap:anywhere}
.muted{color:#9fb0c7}.value{padding:9px 10px;background:#0b1220;border:1px solid #2a3b53;border-radius:8px;font:12px ui-monospace,monospace;overflow-wrap:anywhere;user-select:text}
.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
a{display:inline-block;color:#39d98a;text-decoration:none;border:1px solid #287d58;border-radius:8px;padding:8px 11px;font-size:12px;font-weight:650}
#status{margin-left:auto}.ok{color:#39d98a;border-color:#287d58}.wait{color:#ffd166;border-color:#80651e}.bad{color:#ff8585;border-color:#854141}
#empty{color:#9fb0c7}.hidden{display:none}.row{display:grid;gap:5px;margin-top:10px}.label{font-size:11px;color:#9fb0c7}
#files{font-size:24px;font-weight:750;color:#e6edf3}
</style>
</head>
<body>
<header><span id="logo">depof · GitHub</span><span class="pill">Exportación de espacio</span><span id="status" class="pill wait">Esperando resultado</span></header>
<main>
<section id="intro"><h2>Exportar espacio a GitHub</h2><div class="body"><div id="empty">Esta tarjeta muestra el progreso y el resultado de la herramienta exportar_github. Inicia la autorización OAuth para conectar GitHub; después podrás crear un repositorio con los archivos del espacio.</div></div></section>
<section id="auth" class="hidden"><h2>Autorización de GitHub</h2><div class="body"><p class="muted">Abre GitHub para autorizar Depof. Cuando termine, vuelve a Depof y continúa con el código y el state del callback.</p><div class="actions"><a id="authLink" href="#" target="_blank" rel="noopener noreferrer">Autorizar en GitHub ↗</a></div><div class="row"><span class="label">STATE DE AUTORIZACIÓN</span><div id="state" class="value"></div></div><div class="row"><span class="label">ESPACIO</span><div id="space" class="value"></div></div></div></section>
<section id="done" class="hidden"><h2>Repositorio creado</h2><div class="body"><div id="repoName" style="font-weight:700;font-size:16px"></div><div class="row"><span class="label">PROPIETARIO</span><div id="owner" class="value"></div></div><div class="row"><span class="label">ARCHIVOS EXPORTADOS</span><div id="files"></div></div><div class="actions"><a id="repoLink" href="#" target="_blank" rel="noopener noreferrer">Abrir repositorio en GitHub ↗</a></div></div></section>
<section id="errorBox" class="hidden"><h2>Información del resultado</h2><div id="message" class="body"></div></section>
</main>
<script>
(function(){
 const $=id=>document.getElementById(id);
 function show(id){$(id).classList.remove('hidden')}
 function setStatus(text,kind){$('status').textContent=text;$('status').className='pill '+kind}
 function safeGithubUrl(value){try{const u=new URL(value);return u.protocol==='https:'&&(u.hostname==='github.com'||u.hostname.endsWith('.github.com'))?u.href:null}catch(e){return null}}
 function parse(raw){if(typeof raw==='string'){try{return JSON.parse(raw)}catch(e){return {mensaje:raw}}}return raw||{}}
 function render(raw){
  let d=parse(raw);
  if(d.result&&typeof d.result==='object')d=d.result;
  if(d.estado==='esperando_autorizacion'){
   const link=safeGithubUrl(d.url_autorizacion);
   if(link){$('authLink').href=link;$('authLink').classList.remove('hidden')}
   else{$('authLink').classList.add('hidden')}
   $('state').textContent=d.state||'No se recibió state';
   $('space').textContent=d.espacio||'Espacio de Depof';
   show('auth');setStatus('Autorización pendiente','wait');
   $('empty').textContent='Depof generó el enlace de autorización. Completa el paso en GitHub y luego continúa con la exportación.';
   return;
  }
  if(d.estado==='exportado'){
   $('repoName').textContent=d.repositorio||'Repositorio creado';
   $('owner').textContent=d.propietario||'No indicado';
   $('files').textContent=String(d.archivos??'—');
   const link=safeGithubUrl(d.url);
   if(link){$('repoLink').href=link;$('repoLink').classList.remove('hidden')}else{$('repoLink').classList.add('hidden')}
   show('done');setStatus('Exportación completada','ok');
   $('empty').textContent='Los archivos del espacio se exportaron al repositorio indicado.';
   return;
  }
  const message=d.mensaje||d.error||d.message||JSON.stringify(d);
  $('message').textContent=String(message||'La herramienta devolvió una respuesta sin detalles.');
  show('errorBox');setStatus('Resultado recibido','wait');
 }
 window.addEventListener('message',function(e){
  const m=e.data;if(e.source!==window.parent||!m||m.jsonrpc!=='2.0')return;
  if(m.method==='ui/notifications/tool-result'){
   const p=m.params||{};
   if(p.structuredContent){render(p.structuredContent);return}
   const block=(p.content||[]).find(x=>x&&x.type==='text');
   if(block)render(block.text);
  }
  if(m.method==='ping'&&m.id!=null)window.parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
  if(m.method==='ui/resource-teardown'&&m.id!=null)window.parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
 });
 let nextId=1,pending={};
 function request(method,params){const id=nextId++;window.parent.postMessage({jsonrpc:'2.0',id,method,params:params||{}},'*');return new Promise((resolve,reject)=>{pending[id]={resolve,reject};setTimeout(()=>{if(pending[id]){delete pending[id];reject(new Error('timeout'))}},10000)})}
 window.addEventListener('message',function(e){const m=e.data;if(e.source!==window.parent||!m||m.jsonrpc!=='2.0'||m.id==null||m.method)return;const p=pending[m.id];if(!p)return;delete pending[m.id];m.error?p.reject(new Error(m.error.message||'error')):p.resolve(m.result)});
 request('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'depof-exportar-github',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline','fullscreen']}})
 .then(()=>window.parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*'))
 .catch(()=>window.parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*'));
})();
</script>
</body></html>\`;

export const exportarGithubApp = defineApp({
  name: 'exportar-github',
  title: 'Exportar espacio a GitHub',
  description: 'Tarjeta visual que muestra la autorización de GitHub y el resultado de exportar un espacio de Depof.',
  html,
  prefersBorder: true,
});
