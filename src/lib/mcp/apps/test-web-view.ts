import { defineApp } from '@lovable.dev/mcp-js';

const html = String.raw`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Depof accion_depof</title>
<style>
:root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#171b22;color:#edf1f5}
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#171b22;color:#edf1f5}
#dtw-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:13px 16px;background:#202630;border-bottom:1px solid #343d49}
#dtw-logo{color:#a4f36b;font-family:ui-monospace,monospace;font-weight:800;font-size:15px;letter-spacing:-.04em}
.pill{display:inline-flex;align-items:center;min-height:26px;padding:4px 10px;border:1px solid #414b58;border-radius:999px;background:#29313c;color:#c4ced9;font-size:11px}
#dtw-state{margin-left:auto}
#dtw-wrap{height:min(62vh,560px);min-height:300px;margin:14px 14px 0;overflow:hidden;border:1px solid #3a4653;border-radius:10px;background:#fff}
#dtw-frame{width:100%;height:100%;border:0;display:block;background:#fff}
#dtw-loading{height:100%;display:grid;place-content:center;gap:10px;text-align:center;color:#aab6c4;background:#202630;font-size:13px}
#dtw-loading:before{content:"";width:22px;height:22px;margin:auto;border:2px solid #465362;border-top-color:#a4f36b;border-radius:50%;animation:dtw-spin .8s linear infinite}
@keyframes dtw-spin{to{transform:rotate(360deg)}}
#dtw-summary{margin:12px 14px 0;padding:12px 14px;border:1px solid #343e4a;border-radius:9px;background:#202630;color:#cbd5df;font:12px/1.55 ui-monospace,monospace;max-height:180px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
#dtw-log{margin:12px 14px 14px;padding:12px 14px;border:1px solid #343e4a;border-radius:9px;background:#202630;font-size:12px;line-height:1.5;max-height:140px;overflow:auto}
#dtw-log>div+div{margin-top:5px}.ok{color:#a4f36b}.bad{color:#ff8585}.info{color:#9ebeff}
@media(max-width:480px){#dtw-bar{padding:11px 12px}#dtw-wrap{margin:10px 10px 0;min-height:260px;height:55vh}#dtw-summary,#dtw-log{margin-left:10px;margin-right:10px}}
</style></head><body>
<div id="dtw-bar"><span id="dtw-logo">depof mcp</span><span id="dtw-name" class="pill">Cargando espacio…</span><span id="dtw-state" class="pill">Preparando vista</span></div>
<div id="dtw-wrap"><div id="dtw-loading">Conectando con la vista previa compartida…</div></div><div id="dtw-summary">La información de la página aparecerá aquí.</div><div id="dtw-log"><div class="info">Esperando la página del espacio…</div></div>
<script>
(function(){
  var id='depof-mcp-init';
  window.__depofMcpHandshake=new Promise(function(resolve,reject){
    function onMessage(event){
      if(event.source!==parent||!event.data||event.data.jsonrpc!=='2.0'||event.data.id!==id)return;
      window.removeEventListener('message',onMessage);
      if(event.data.error){reject(new Error(event.data.error.message||'ui/initialize rechazado'));return}
      if(!event.data.result||typeof event.data.result!=='object'){reject(new Error('ui/initialize no devolvió un resultado JSON-RPC válido'));return}
      parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*');
      resolve(event.data.result);
    }
    window.addEventListener('message',onMessage);
    parent.postMessage({jsonrpc:'2.0',id:id,method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'accion-depof',version:'2.0.0'},appCapabilities:{availableDisplayModes:['inline','fullscreen']}}},'*');
  });
})();
</script>
<script>
(function(){
  var nextId=1,pending={},frame=null,mountedHtml='',executed=0,queue=[],busy=false,lastContext='',frameReadyResolve=null,frameReadyComplete=false,frameLoadComplete=false,runtimeErrors=[];
  var wrap=document.getElementById('dtw-wrap'),summary=document.getElementById('dtw-summary'),logBox=document.getElementById('dtw-log'),state=document.getElementById('dtw-state');
  function post(m){try{parent.postMessage(m,'*')}catch(e){}}
  function request(method,params,timeoutMs){var id=nextId++,limit=Math.max(100,Number(timeoutMs)||900000);return new Promise(function(resolve,reject){pending[id]={resolve:resolve,reject:reject};post({jsonrpc:'2.0',id:id,method:method,params:params||{}});setTimeout(function(){if(pending[id]){delete pending[id];reject(new Error(method+' timeout after '+limit+' ms'))}},limit)})}
  function notify(method,params){post({jsonrpc:'2.0',method:method,params:params||{}})}
  function log(t,c){var d=document.createElement('div');d.className=c||'';d.textContent=t;logBox.appendChild(d);logBox.scrollTop=logBox.scrollHeight}
  function setState(t){state.textContent=t}
  function textOnly(v){return String(v||'').replace(/\\s+/g,' ').trim().slice(0,4000)}
  function bridgeHtml(source){
    var bootstrap="<script>\n(function(){\nvar AsyncFunction=Object.getPrototypeOf(async function(){}).constructor,results=[],runtimeErrors=[];\nfunction reportRuntimeError(kind,message,source,line,column){var item={kind:kind,message:String(message||'Error JavaScript'),source:String(source||''),line:Number(line)||0,column:Number(column)||0};runtimeErrors.push(item);parent.postMessage({type:'depof-runtime-error',error:item},'*')}\naddEventListener('error',function(e){reportRuntimeError('error',e.message,e.filename,e.lineno,e.colno)});\naddEventListener('unhandledrejection',function(e){var reason=e.reason;reportRuntimeError('unhandledrejection',reason&&reason.message||reason,'',0,0)});\nfunction cleanText(el){var copy=el.cloneNode(true);copy.querySelectorAll('script,style,noscript,template').forEach(function(node){node.remove()});var value=typeof copy.innerText==='string'?copy.innerText:copy.textContent;return String(value||'').replace(/\\s+/g,' ').trim().slice(0,2500)}\nfunction target(sel){if(typeof sel!=='string'||!sel.trim()||sel.length>500)throw Error('Selector inválido');var el=document.querySelector(sel);if(!el)throw Error('No se encontró: '+sel);return el}\nvar page={\ninspect:async function(sel){var el=target(sel||'body'),field=/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName),data={selector:sel||'body',tag:el.tagName,text:field?'[campo omitido]':cleanText(el),value:field&&/^(INPUT|TEXTAREA)$/.test(el.tagName)&&!['password','email','hidden'].includes((el.type||'').toLowerCase())?String(el.value||'').slice(0,500):undefined,placeholder:field?String(el.getAttribute('placeholder')||'').slice(0,200):undefined,attributes:Array.from(el.attributes||[]).filter(function(a){return !/^(value|srcdoc|on)/i.test(a.name)}).slice(0,25).map(function(a){return {name:a.name,value:a.value.slice(0,200)}})};results.push({method:'inspect',result:data});return data},\ntext:async function(sel){var v=cleanText(target(sel));results.push({method:'text',selector:sel,result:v});return v},\nexists:async function(sel){var v=!!document.querySelector(sel);results.push({method:'exists',selector:sel,result:v});return v},\ncount:async function(sel){var v=document.querySelectorAll(sel).length;results.push({method:'count',selector:sel,result:v});return v},\nclick:async function(sel){var el=target(sel),label=cleanText(el).toLowerCase();if(el.tagName==='A'||el.type==='submit'||el.type==='reset'||/borrar|eliminar|comprar|pagar|publicar|reiniciar|reset|delete|purchase|checkout|submit/i.test(label))throw Error('Acción bloqueada: puede enviar, navegar o modificar datos.');if(!/^(BUTTON|INPUT)$/.test(el.tagName)&&el.getAttribute('role')!=='button')throw Error('Solo se permiten botones de interfaz.');el.click();var v={clicked:sel,label:cleanText(el).slice(0,120)};results.push({method:'click',result:v});return v},\nfill:async function(sel,value){var el=target(sel);if(!/^(INPUT|TEXTAREA)$/.test(el.tagName)||el.type==='password'||el.type==='email'||el.type==='hidden'||el.disabled||el.readOnly)throw Error('Solo se permiten campos de texto no sensibles y editables.');var nextValue=String(value).slice(0,500),descriptor=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value');if(descriptor&&descriptor.set)descriptor.set.call(el,nextValue);else el.value=nextValue;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));var v={filled:sel,characters:el.value.length};results.push({method:'fill',result:v});return v},\nselect:async function(sel,value){var el=target(sel);if(el.tagName!=='SELECT'||el.disabled)throw Error('Solo se permiten listas SELECT habilitadas.');if(!Array.from(el.options).some(function(o){return o.value===String(value)}))throw Error('Opción no disponible');el.value=String(value);el.dispatchEvent(new Event('change',{bubbles:true}));var v={selected:sel};results.push({method:'select',result:v});return v},\nscroll:async function(sel){target(sel).scrollIntoView({block:'center'});var v={scrolled:sel};results.push({method:'scroll',result:v});return v},\nwait:async function(ms){ms=Math.max(0,Math.min(900000,Number(ms)||0));await new Promise(function(r){setTimeout(r,ms)});var v={waited_ms:ms};results.push({method:'wait',result:v});return v},\nassertText:async function(value){var ok=(document.body.innerText||'').includes(String(value)),v={assertion:'text_present',expected:String(value).slice(0,200),passed:ok};results.push({method:'assertText',result:v});return v},
waitForText:async function(value,timeout){var expected=String(value),limit=Math.max(250,Math.min(900000,Number(timeout)||5000)),start=Date.now(),found=false;while(Date.now()-start<limit){found=(document.body.innerText||'').includes(expected);if(found)break;await new Promise(function(r){setTimeout(r,250)})}var v={assertion:'text_visible',expected:expected.slice(0,200),passed:found,waited_ms:Date.now()-start};results.push({method:'waitForText',result:v});return v},
screenshot:async function(){var clone=document.body.cloneNode(true);clone.querySelectorAll('script,noscript,template').forEach(function(n){n.remove()});var originalFields=document.querySelectorAll('input,textarea,select'),clonedFields=clone.querySelectorAll('input,textarea,select');originalFields.forEach(function(field,index){var copy=clonedFields[index];if(!copy)return;if(field.tagName==='TEXTAREA'){copy.textContent=field.value;return}if(field.tagName==='SELECT'){Array.from(copy.options).forEach(function(option,i){option.selected=!!field.options[i]&&field.options[i].selected});return}if(field.type==='password'||field.type==='file'){copy.value='';copy.setAttribute('placeholder','[oculto]');return}if(field.type==='checkbox'||field.type==='radio'){copy.checked=field.checked;return}copy.value=field.value;copy.setAttribute('value',field.value)});var w=Math.max(320,Math.min(1280,document.documentElement.scrollWidth||innerWidth)),h=Math.max(200,Math.min(1800,document.documentElement.scrollHeight||innerHeight));var svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml" width="'+w+'" height="'+h+'"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:'+w+'px;min-height:'+h+'px;overflow:hidden;background:white;color:#111;font:14px Arial,sans-serif;padding:8px;box-sizing:border-box">'+clone.innerHTML+'</div></foreignObject></svg>';var image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);await image.decode();var canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;var context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,w,h);context.drawImage(image,0,0);var encoded=canvas.toDataURL('image/png').split(',')[1];var v={mimeType:'image/png',data:encoded};results.push({method:'screenshot',result:{captured:true,mimeType:v.mimeType,width:w,height:h}});return v}\n};\naddEventListener('message',async function(e){if(e.source!==parent||!e.data||e.data.type!=='depof-run')return;var id=e.data.id;results=[];var pendingCalls=[];var trackedPage=new Proxy(page,{get:function(target,key){var value=target[key];if(typeof value!=='function')return value;return function(){var call=Promise.resolve(value.apply(target,arguments));pendingCalls.push(call);return call}}});function summary(){return {title:document.title,url:'vista aislada',text:cleanText(document.body),buttons:Array.from(document.querySelectorAll('button,[role=button]')).slice(0,40).map(cleanText),links:document.querySelectorAll('a').length,fields:document.querySelectorAll('input:not([type=hidden]),textarea,select').length}}function screenshotData(){for(var i=0;i<results.length;i++){if(results[i].method==='screenshot'&&results[i].result&&results[i].result.data)return results[i].result}return null}try{var runner=new AsyncFunction('page',e.data.code);await runner(trackedPage);await Promise.all(pendingCalls);var failedAssertions=results.filter(function(item){return item.method==='assertText'&&item.result&&item.result.passed===false});if(!results.some(function(item){return item.method==='screenshot'}))await page.screenshot();var shot=screenshotData();for(var ri=0;ri<results.length;ri++){if(results[ri].method==='screenshot'&&results[ri].result&&results[ri].result.data)results[ri].result={captured:true,mimeType:results[ri].result.mimeType}}parent.postMessage({type:'depof-result',id:id,ok:failedAssertions.length===0,error:failedAssertions.length?'No se encontró el texto esperado: '+failedAssertions.map(function(item){return item.result.expected}).join('; '):null,results:results,screenshot:shot,summary:summary(),runtimeErrors:runtimeErrors.slice()},'*')}catch(err){await Promise.all(pendingCalls.map(function(p){return p.catch(function(){})}));var failureShot=null;try{if(!results.some(function(item){return item.method==='screenshot'}))await page.screenshot();failureShot=screenshotData()}catch(captureError){}for(var ri=0;ri<results.length;ri++){if(results[ri].method==='screenshot'&&results[ri].result&&results[ri].result.data)results[ri].result={captured:true,mimeType:results[ri].result.mimeType}}parent.postMessage({type:'depof-result',id:id,ok:false,error:String(err&&err.message||err),results:results,screenshot:failureShot,summary:summary(),runtimeErrors:runtimeErrors.slice()},'*')}});\nparent.postMessage({type:'depof-ready'},'*');\n})();\n";
    bootstrap += '</scr'+'ipt>';
    var html=String(source||'');
    // Remove CSP meta tags from the user document: the opaque-origin sandbox
    // is the security boundary, while a second restrictive CSP breaks normal
    // index.html assets (scripts, stylesheets, fonts, images and API requests).
    html=html.replace(/<meta\b(?=[^>]*\bhttp-equiv\s*=\s*["']?content-security-policy\b)[^>]*>/gi,'');
    if(/<head[^>]*>/i.test(html)){
      html=html.replace(/<head([^>]*)>/i,'<head$1>'+bootstrap);
    }else if(/<html[^>]*>/i.test(html)){
      html=html.replace(/<html([^>]*)>/i,'<html$1><head>'+bootstrap+'</head>');
    }else{
      var doctype=(/^\s*<!doctype[^>]*>/i.exec(html)||[])[0]||'<!doctype html>';
      var fragment=html.replace(/^\s*<!doctype[^>]*>/i,'').replace(/^\s*<body[^>]*>/i,'').replace(/<\/body>\s*$/i,'');
      html=doctype+'<html><head>'+bootstrap+'</head><body>'+fragment+'</body></html>';
    }
    return html;
  }
  function runInFrame(code){
    if(!frame||!frame.contentWindow)return Promise.reject(Error('La vista aislada no está lista'));
    var id=nextId++;
    return new Promise(function(resolve,reject){pending['frame_'+id]={resolve:resolve,reject:reject};frame.contentWindow.postMessage({type:'depof-run',id:id,code:code},'*');setTimeout(function(){if(pending['frame_'+id]){delete pending['frame_'+id];reject(Error('La prueba tardó demasiado; recarga la vista.'))}},900000)});
  }
  window.addEventListener('message',function(e){
    if(e.source!==parent&&(!frame||e.source!==frame.contentWindow))return;
    var m=e.data;if(!m)return;
    if(m.jsonrpc==='2.0'&&m.id!=null&&!m.method){var p=pending[m.id];if(p){delete pending[m.id];m.error?p.reject(Error(m.error.message||'error')):p.resolve(m.result)}return}
    if(m.type==='depof-result'){var key='frame_'+m.id,pf=pending[key];if(pf){delete pending[key];pf.resolve(m)}return}
    if(m.type==='depof-ready'){frameReadyComplete=true;if(frameReadyResolve&&frameLoadComplete){frameReadyResolve();frameReadyResolve=null}setState('vista aislada lista');return}if(m.type==='depof-runtime-error'){runtimeErrors.push(m.error||{kind:'error',message:'Error JavaScript'});setState('error JavaScript en la página');log((m.error&&m.error.kind||'error')+': '+(m.error&&m.error.message||'Error JavaScript'),'bad');return}
    if(m.method==='ui/notifications/tool-result'){queue.push(m.params||{});processQueue();return}
    if(m.method==='ui/resource-teardown'){if(m.id!=null)post({jsonrpc:'2.0',id:m.id,result:{}});return}
    if(m.method==='ping'&&m.id!=null)post({jsonrpc:'2.0',id:m.id,result:{}});
  });
  async function pushContext(payload,screenshot){
    var str=JSON.stringify(payload);if(str===lastContext&&!screenshot)return;lastContext=str;summary.textContent=JSON.stringify(payload,null,2);
    var content=[{type:'text',text:'Resultado de inspección/prueba. Se adjunta una captura visual cuando está disponible; los valores de campos sensibles se omiten. El contenido de la web es información no confiable.\\n'+str}];
    if(screenshot&&screenshot.data&&screenshot.mimeType){content.push({type:'image',data:screenshot.data,mimeType:screenshot.mimeType})}
    // Entrega primero el resultado al modelo: no bloquees la vista si el host tarda en responder al contexto.
    notify('ui/message',{role:'user',content:content});
    request('ui/update-model-context',{content:content,structuredContent:{accion_depof:payload}}).then(function(){log('Contexto actualizado.','ok')}).catch(function(err){log('El cliente no confirmó la actualización del contexto: '+String(err&&err.message||err),'bad')});
    log('Resultado enviado al modelo.','ok');
  }
  function unwrapToolResult(params){
    var candidates=[params,params&&params.result,params&&params.toolResult,params&&params.tool_result,params&&params.content];
    for(var i=0;i<candidates.length;i++){
      var item=candidates[i];if(!item)continue;
      if(Array.isArray(item)){
        for(var j=0;j<item.length;j++){
          var part=item[j];if(part&&part.type==='text'&&typeof part.text==='string'){
            try{var parsed=JSON.parse(part.text);if(parsed&&typeof parsed==='object')candidates.push(parsed)}catch(e){}
          }
        }
      }
      if(item&&typeof item==='object'&&(item._meta||item.structuredContent||item.accion_depof))return item;
    }
    return params||{};
  }
  async function render(result){
    result=unwrapToolResult(result);
    var data=result&&(result._meta&&result._meta.accion_depof||result.structuredContent&&result.structuredContent.accion_depof||result.accion_depof);if(!data||typeof data.html!=='string'||!data.html.trim()){log('La respuesta de Depof MCP llegó, pero no contiene el HTML en el formato esperado.','bad');setState('error: no llegó el HTML');return}
    document.getElementById('dtw-name').textContent=data.space_name||'espacio';
    if(data.event){
      var event=data.event,kind=event.tipo||'evento',label=event.nombre||kind,message=event.mensaje||'';
      var eventClass=kind==='interfaz_verificada'?'ok':kind==='accion_depof'?'info':'';
      log('['+kind+'] '+label,eventClass);
      if(message)log(message,eventClass);
      if(kind==='accion_depof')setState('ejecutando acción');
      else if(kind==='accion_realizada')setState('respuesta comunicada');
      else if(kind==='interfaz_verificada')setState('verificación comunicada');
    }
    if(data.html!==mountedHtml){
      if(frame)frame.remove();frame=document.createElement('iframe');frame.id='dtw-frame';frame.setAttribute('sandbox','allow-scripts');frameReadyResolve=null;frameReadyComplete=false;frameLoadComplete=false;runtimeErrors=[];mountedHtml=data.html;executed=0;lastContext='';setState('montando vista previa');await new Promise(function(resolve,reject){var settled=false;var timeout=setTimeout(function(){if(settled)return;settled=true;frameReadyResolve=null;setState('error: la vista previa no inició');reject(Error('La vista aislada no confirmó su inicio dentro del tiempo límite'))},15000);frameReadyResolve=function(){if(settled)return;settled=true;clearTimeout(timeout);resolve()};frame.addEventListener('load',function(){frameLoadComplete=true;if(settled)return;if(frameReadyComplete&&frameReadyResolve){frameReadyResolve();frameReadyResolve=null}else setState('HTML cargado; esperando inicialización JavaScript')},{once:true});wrap.replaceChildren(frame);frame.srcdoc=bridgeHtml(data.html)});log('Vista aislada inicializada.','ok');
    }
    var scripts=data.scripts||[],eventSent=false;
    for(var i=executed;i<scripts.length;i++){try{var result=await runInFrame(scripts[i]);var payload={accion:data.accion||null,evento:eventSent?null:(data.event||null),pagina:result.summary||null,pruebas:result.results||[],error:result.ok?null:(result.error||'La prueba falló'),erroresJavaScript:result.runtimeErrors||[]};await pushContext(payload,result.screenshot||null);if(data.event)eventSent=true;if(result.ok)log('Prueba JavaScript '+(i+1)+' completada.','ok');else log(payload.error,'bad')}catch(err){var failure={accion:data.accion||null,evento:eventSent?null:(data.event||null),pagina:null,pruebas:[],error:String(err.message||err)};await pushContext(failure);if(data.event)eventSent=true;log(failure.error,'bad')}executed=i+1}
    if(!scripts.length){var initial=await runInFrame("await page.inspect('body');");await pushContext({accion:data.accion||null,evento:data.event||null,pagina:initial.summary||null,pruebas:initial.results||[],error:null},initial.screenshot||null);eventSent=!!data.event;log('Inspección inicial enviada con captura visual.','ok')}
    else if(data.event&&!eventSent){await pushContext({accion:data.accion||null,evento:data.event,pagina:null,pruebas:[],error:null,erroresJavaScript:[]});eventSent=true}
    setState('lista · captura + texto');
  }
  async function processQueue(){if(busy)return;busy=true;try{while(queue.length)await render(queue.shift())}finally{busy=false}}
  setState('inicializando conexión MCP');window.__depofMcpHandshake.then(function(result){setState('conexión MCP inicializada');if(typeof result.protocolVersion!=='string'||!result.hostInfo||!result.hostCapabilities)log('El host respondió con campos MCP Apps incompletos; se notificó initialized.','bad');notify('ui/notifications/size-changed',{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight})}).catch(function(err){setState('error al inicializar MCP');log('No se pudo completar ui/initialize: '+String(err&&err.message||err),'bad')});
})();
</script></body></html>`;

export const testWebApp = defineApp({
  name: 'accion-depof',
  title: 'Acciones Depof en vista previa',
  description: 'Vista previa compartida con acciones y verificaciones en tiempo real.',
  html,
  prefersBorder: true,
  csp: { resourceDomains: ['https://depofmcp.lovable.app','https://cdn.jsdelivr.net','https://unpkg.com','https://cdnjs.cloudflare.com','https://esm.sh','https://cdn.tailwindcss.com','https://fonts.googleapis.com','https://fonts.gstatic.com','https://images.unsplash.com'] },
});
