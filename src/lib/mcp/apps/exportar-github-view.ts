import { defineApp } from '@lovable.dev/mcp-js';

const html = String.raw\`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Exportar a GitHub · Depof</title>
<style>
*{box-sizing:border-box}html,body{margin:0;background:#0b1220;color:#e6edf3;font:14px system-ui,-apple-system,Segoe UI,sans-serif}
header{display:flex;align-items:center;gap:9px;padding:12px 14px;border-bottom:1px solid #263247}
#logo{font-weight:750;color:#39d98a} .pill{font-size:11px;border:1px solid #34445d;border-radius:99px;padding:3px 9px;color:#aebdd0}
main{padding:14px;display:grid;gap:12px}section{border:1px solid #263247;border-radius:11px;padding:13px;background:#101a2b}
h2{font-size:14px;margin:0 0 10px}p{font-size:12px;line-height:1.55;color:#aebdd0;margin:6px 0 12px}
label{display:block;font-size:12px;color:#b9c7d9;margin:10px 0 5px}
input{width:100%;padding:10px;border-radius:8px;border:1px solid #34445d;background:#0b1220;color:#fff;font:inherit;min-width:0}
.check{display:flex;align-items:center;gap:8px}.check input{width:auto}
button,.link{display:inline-block;border:0;border-radius:8px;padding:10px 13px;background:#23875b;color:white;font-weight:650;font-size:12px;text-decoration:none;cursor:pointer}
button:disabled{opacity:.45;cursor:wait}.secondary{background:#26364e;color:#dce6f3}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
#status{font-size:12px;color:#ffd166;white-space:pre-wrap;overflow-wrap:anywhere}
#stateBox{font-family:ui-monospace,monospace;font-size:11px;overflow-wrap:anywhere;color:#a9b9cd;padding:8px;background:#0b1220;border-radius:7px}
.hidden{display:none}.success{color:#39d98a!important}.error{color:#ff8585!important}
small{display:block;color:#91a2b9;font-size:11px;margin-top:5px}
</style>
</head>
<body>
<header><span id="logo">depof · GitHub</span><span class="pill">Exportación de espacio</span><span id="badge" class="pill">esperando</span></header>
<main>
<section id="start">
<h2>1. Autorizar GitHub</h2>
<p>Conecta tu cuenta de GitHub para que Depof pueda crear un repositorio nuevo con los archivos del espacio seleccionado.</p>
<label for="space">ID del espacio de Depof</label><input id="space" placeholder="UUID del espacio" autocomplete="off">
<label class="check"><input id="private" type="checkbox"> Repositorio privado</label>
<div class="actions"><button id="authorize">Conectar GitHub</button></div>
</section>
<section id="oauth" class="hidden">
<h2>2. Completar autorización</h2>
<p>Abre GitHub, autoriza Depof y vuelve a la página de retorno. Copia el código y el state que aparecen allí.</p>
<div class="actions"><a id="github" class="link" href="#" target="_blank" rel="noopener noreferrer">Autorizar en GitHub ↗</a></div>
<label>State generado por Depof</label><div id="stateBox"></div>
<label for="code">Código OAuth del callback</label><input id="code" autocomplete="off" placeholder="Código mostrado en Depof">
<label for="callbackState">State del callback</label><input id="callbackState" autocomplete="off" placeholder="State mostrado junto al código">
<label for="repo">Nombre del nuevo repositorio</label><input id="repo" maxlength="100" placeholder="mi-proyecto">
<small>El código OAuth se utiliza solo para esta exportación. No pegues aquí Client Secrets ni claves privadas.</small>
<div class="actions"><button id="export" disabled>Crear repositorio y exportar</button></div>
</section>
<section id="result" class="hidden"><h2>Resultado</h2><p id="resultText"></p><div class="actions"><a id="repoLink" class="link hidden" href="#" target="_blank" rel="noopener noreferrer">Abrir repositorio ↗</a></div></section>
<div id="status" role="status">Esperando los datos de la herramienta…</div>
</main>
<script>
(function(){
 var pending={},nextId=1,spaceId='',initialState='',isPrivate=false,busy=false;
 var $=function(id){return document.getElementById(id)};
 function notify(method,params){window.parent.postMessage({jsonrpc:'2.0',method:method,params:params||{}},'*')}
 function request(method,params){var id=nextId++;window.parent.postMessage({jsonrpc:'2.0',id:id,method:method,params:params||{}},'*');return new Promise(function(resolve,reject){pending[id]={resolve:resolve,reject:reject};setTimeout(function(){if(pending[id]){delete pending[id];reject(new Error('La solicitud tardó demasiado.'));}},120000)})}
 function status(t,kind){$('status').textContent=t;$('status').className=kind||'';$('badge').textContent=kind==='success'?'completado':kind==='error'?'error':busy?'procesando':'listo'}
 function setBusy(v){busy=v;$('authorize').disabled=v;$('export').disabled=v||!validExport();$('badge').textContent=v?'procesando':'listo'}
 function validExport(){return !!($('code').value.trim()&&$('callbackState').value.trim()&&$('repo').value.trim())}
 function callTool(args){return request('tools/call',{name:'exportar_github',arguments:args})}
 function parseResult(result){var block=(result&&result.content||[]).find(function(x){return x.type==='text'});if(!block)throw new Error('La herramienta no devolvió un resultado legible.');var data;try{data=JSON.parse(block.text)}catch(e){throw new Error(block.text||'Respuesta no válida.')}if(data&&data.error)throw new Error(data.error);return data}
 function authorize(){
  spaceId=$('space').value.trim();isPrivate=$('private').checked;
  if(!spaceId){status('Escribe el ID del espacio de Depof.','error');return}
  setBusy(true);status('Solicitando el enlace de autorización…');
  callTool({action:'autorizar',space_id:spaceId,privado:isPrivate}).then(function(r){
   var d=parseResult(r);initialState=d.state;
   if(!d.url_autorizacion||!initialState)throw new Error('La herramienta no devolvió el enlace y state de autorización.');
   $('github').href=d.url_autorizacion;$('stateBox').textContent=initialState;
   $('oauth').classList.remove('hidden');$('start').classList.add('hidden');
   status('Enlace de autorización generado. Completa GitHub y copia los datos del callback.');
  }).catch(function(e){status(e.message,'error')}).finally(function(){setBusy(false)});
 }
 function exportRepo(){
  var code=$('code').value.trim(),callbackState=$('callbackState').value.trim(),repo=$('repo').value.trim();
  if(!code||!callbackState||!repo){status('Completa el código OAuth, el state y el nombre del repositorio.','error');return}
  if(callbackState!==initialState){status('El state del callback no coincide con el generado. Vuelve a autorizar GitHub.','error');return}
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(repo)){status('El nombre del repositorio no es válido.','error');return}
  if(!window.confirm('Se creará un repositorio nuevo en tu cuenta GitHub y se exportarán los archivos de este espacio. ¿Confirmas?'))return;
  setBusy(true);status('Exportando archivos y creando el repositorio…');
  callTool({action:'exportar',space_id:spaceId,action_state:initialState,code:code,code_state:callbackState,nombre_repo:repo,privado:isPrivate,autorizado:true}).then(function(r){
   var d=parseResult(r);if(d.estado!=='exportado'||!d.url)throw new Error('La herramienta no confirmó la creación del repositorio.');
   $('result').classList.remove('hidden');$('resultText').textContent='Repositorio creado: '+d.repositorio+'. Archivos exportados: '+d.archivos+'.';
   $('repoLink').href=d.url;$('repoLink').classList.remove('hidden');status('Exportación completada.','success');
  }).catch(function(e){status(e.message,'error')}).finally(function(){setBusy(false)});
 }
 $('authorize').addEventListener('click',authorize);$('export').addEventListener('click',exportRepo);
 ['code','callbackState','repo'].forEach(function(id){$(id).addEventListener('input',function(){$('export').disabled=busy||!validExport()})});
 window.addEventListener('message',function(e){var m=e.data;if(e.source!==window.parent||!m||m.jsonrpc!=='2.0')return;
  if(m.id!=null&&!m.method){var p=pending[m.id];if(p){delete pending[m.id];m.error?p.reject(new Error(m.error.message||'Error')):p.resolve(m.result)}return}
  if(m.method==='ui/resource-teardown'&&m.id!=null)window.parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
  if(m.method==='ping'&&m.id!=null)window.parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
 });
 request('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'depof-exportar-github',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline','fullscreen']}})
 .then(function(){notify('ui/notifications/initialized',{});notify('ui/notifications/size-changed',{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight})})
 .catch(function(){notify('ui/notifications/initialized',{})});
})();
</script>
</body>
</html>\`;

export const exportarGithubApp = defineApp({
  name: 'exportar-github',
  title: 'Exportar espacio a GitHub',
  description: 'Tarjeta interactiva para autorizar GitHub y exportar los archivos de un espacio a un repositorio nuevo.',
  html,
  prefersBorder: true,
});