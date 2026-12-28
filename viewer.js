
'use strict';
/* PMI Wissensnavigator V011: purely local, read-only, offline. Untrusted content is escaped. */
(function(){
const APP_VERSION='V032';
const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let bundle=null,faqMap=new Map(),nodeMap=new Map(),edgeMap=new Map(),anns={},qas=new Map(),evidence=new Map(),derived=new Map(),network=null,graphLastHash='';
let syncPending=null, syncLastReport=null, syncLastAcceptedBundle=null;
/* V012 PWA: Alle Wissensdaten ausschließlich lokal (IndexedDB), kein Serverupload. */
const PWA_DB_NAME='pmi-wissensnavigator-v012';
const PWA_STORE='local-bundles';
const PWA_EXT_STORE='local-extensions';
let menuData=null;
function processFamilies(){return Array.isArray(menuData?.processFamiliesV030)?menuData.processFamiliesV030:[]}
function processFamily(id){return processFamilies().find(f=>f.processFamilyId===id)}
let pwaDeferredInstall=null;
function pwaDb(){return new Promise((resolve,reject)=>{
 if(!('indexedDB' in window)){reject(new Error('IndexedDB nicht verfügbar'));return}
 let req=indexedDB.open(PWA_DB_NAME,2);
 req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(PWA_STORE))db.createObjectStore(PWA_STORE);if(!db.objectStoreNames.contains(PWA_EXT_STORE))db.createObjectStore(PWA_EXT_STORE)};
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||new Error('Lokale Datenbank blockiert'));
});}
async function pwaStoreBundle(next){
 try{
  const db=await pwaDb();
  await new Promise((resolve,reject)=>{
   let tx=db.transaction(PWA_STORE,'readwrite');tx.objectStore(PWA_STORE).put(next,'active');
   tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Speichern abgebrochen'));
  });db.close();
  const info=document.getElementById('pwaLocalStatus');if(info)info.textContent='Wissensdaten ausschließlich auf diesem Gerät gespeichert.';
 }catch(e){console.warn('Lokaler Speicher nicht verfügbar:',e);toast('Lokale Speicherung fehlgeschlagen. Bitte Daten über Menü exportieren!');}
}
async function pwaReadBundle(){let db=await pwaDb();try{return await new Promise((resolve,reject)=>{
 let tx=db.transaction(PWA_STORE,'readonly');let req=tx.objectStore(PWA_STORE).get('active');req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);
});}finally{db.close()}}
async function pwaDeleteBundle(){let db=await pwaDb();try{await new Promise((resolve,reject)=>{
 let tx=db.transaction([PWA_STORE,PWA_EXT_STORE],'readwrite');tx.objectStore(PWA_STORE).delete('active');tx.objectStore(PWA_EXT_STORE).delete('active');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
});}finally{db.close()}}
function pwaShowWelcome(show){const el=document.getElementById('pwaWelcome');if(el)el.hidden=!show;}
function versionNumber(v){const m=String(v||'').match(/^V(\d+)$/i);return m?Number(m[1]):null}
function renderVersionLabels(){
 const faq=bundle?.manifest?.knowledgeVersion||'–',proc=menuData?.knowledgeVersion||'–';
 const app=$('appVersionBadge'),data=$('dataVersionBadge');
 if(app)app.textContent='App '+APP_VERSION;
 if(data)data.textContent='FAQ '+faq+' · Prozesse '+proc;
 const detail=$('versionDetail');if(detail)detail.textContent='Geladene Anwendung: '+APP_VERSION+' · FAQ-Daten: '+faq+' · Menü-/Prozessdaten: '+proc+'. Versionsstände der Inhalte werden aus den tatsächlich importierten JSON-Dateien gelesen.';
 const schema=$('schemaTag');if(schema)schema.textContent='App '+APP_VERSION;
}
function setReleaseState(text,state){const el=$('releaseStatus');if(el){el.textContent=text;el.dataset.state=state||'unknown'};const upd=$('pwaUpdateNow');if(upd)upd.hidden=state!=='newer'}
async function checkPublishedVersion(){
 // build-info.json ist absichtlich NICHT im Service-Worker-Cache; offline = unbekannt, nie 'aktuell'.
 if(navigator.onLine===false){setReleaseState('Offline – Online-Version nicht prüfbar','offline');return}
 try{
  const response=await fetch('./build-info.json?verify='+Date.now(),{cache:'no-store'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const info=await response.json(),published=versionNumber(info?.appVersion),local=versionNumber(APP_VERSION);
  if(info?.schema!=='pmi.pwa.build-info.v1'||published===null||local===null)throw Error('Ungültige Versionsinformation');
  if(published>local)setReleaseState('Update verfügbar: '+info.appVersion+' (installiert '+APP_VERSION+')','newer');
  else if(published===local)setReleaseState('Online geprüft: '+APP_VERSION+' veröffentlicht','current');
  else setReleaseState('Lokal '+APP_VERSION+' · Online '+info.appVersion+' (abweichender Stand)','mismatch');
 }catch(e){setReleaseState('Online-Version nicht überprüfbar','unknown')}
}
async function updateAppNow(){
 const button=$('pwaUpdateNow');if(button)button.disabled=true;
 try{const r=await navigator.serviceWorker?.getRegistration('./');if(r)await r.update();
  // Neu laden nutzt das zuletzt aktivierte Service-Worker-Skript; lokale Daten bleiben in IndexedDB.
  location.reload();
 }catch(e){if(button)button.disabled=false;toast('Update nicht möglich. Bitte App bei bestehender Internetverbindung erneut öffnen.')}
}
function initVersionUI(){
 renderVersionLabels();setReleaseState('Online-Version noch nicht geprüft','unknown');
 $('pwaCheckVersion')?.addEventListener('click',checkPublishedVersion);
 $('pwaUpdateNow')?.addEventListener('click',updateAppNow);
 window.addEventListener('online',checkPublishedVersion);
 window.addEventListener('offline',()=>setReleaseState('Offline – Online-Version nicht prüfbar','offline'));
 if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('controllerchange',()=>{
  const upd=$('pwaUpdateNow');if(upd){upd.hidden=false;upd.disabled=false;upd.textContent='Neue App geladen – Ansicht neu starten'}
  setReleaseState('Eine neue Service-Worker-Version ist aktiv; neu laden','newer');
 });
 checkPublishedVersion();
}
function pwaSetup(){
 document.getElementById('pwaWelcomeImport').onclick=()=>document.getElementById('fileImport').click();
 const del=document.getElementById('pwaClearLocal');del.onclick=async()=>{
  if(!confirm('Wirklich alle lokalen Wissensdaten UND Menü-/Prozessregister löschen? Vorher bitte eine Gesamtsicherung exportieren.'))return;
  if(!confirm('Letzte Bestätigung: Nicht exportierte Änderungen gehen verloren. Lokale Wissensdaten löschen?'))return;
  try{await pwaDeleteBundle();location.reload()}catch(e){toast('Löschen fehlgeschlagen: '+e.message)}
 };
 const installBtn=document.getElementById('pwaInstall');
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();pwaDeferredInstall=e;installBtn.hidden=false;});
 installBtn.onclick=async()=>{if(!pwaDeferredInstall)return;const e=pwaDeferredInstall;pwaDeferredInstall=null;installBtn.hidden=true;await e.prompt();};
 window.addEventListener('appinstalled',()=>{pwaDeferredInstall=null;installBtn.hidden=true});
 if('serviceWorker' in navigator && (location.protocol==='https:'||location.hostname==='localhost'||location.hostname==='127.0.0.1')){
  navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(e=>console.warn('Offline-Service-Worker nicht registriert',e));
 }
}
async function pwaStart(){
 pwaSetup();wire();initVersionUI();
 try{let existing=await pwaReadBundle();if(existing){validateViewerBundleStrict(existing);prepare(existing);pwaShowWelcome(false);let saved=await pwaReadExtension();if(saved){try{activateExtension(saved);renderAll()}catch(extError){console.warn('Gespeicherte Erweiterung nicht passend',extError);toast('Menü-/Prozessdaten nicht kompatibel. Bitte passende Erweiterung importieren.')}}}else{pwaShowWelcome(true)}}
 catch(e){console.warn('Gespeicherter Wissensbestand nicht ladbar',e);pwaShowWelcome(true);const info=document.getElementById('pwaLocalStatus');if(info)info.textContent='Lokale Daten konnten nicht geladen werden. Bitte Original-JSON erneut importieren.'}
}

const S={menuAction:null,processId:null,familyId:null,processListLevel:'families',graphFamilyId:null,menuGroup:'all',view:'faq',faq:null,node:null,tab:'simple',query:'',category:'all',scope:'all',proof:'all',sort:'id',exact:false,advanced:[],join:'all',graphRelation:'all',graphFocus:false,graphMode:'visual',graphScope:'anchor',graphKind:'knowledge',graphLayout:'net',graphProcessId:null,graphShowRefs:false,graphGrouping:'single',graphGroupPick:null,graphDecisionId:null,mobilePanel:'list',filtered:[],visibleNodes:[],remarks:[],searchError:''};
const nodeId=n=>String(n?.id??''),edgeId=e=>String(e?.id??'');
function toast(t){let x=$('toast');x.textContent=t;x.classList.remove('hidden');clearTimeout(toast._t);toast._t=setTimeout(()=>x.classList.add('hidden'),4000)}
function bundleError(m){$('importError').classList.remove('hidden');$('importError').textContent=m;toast(m)}
function validate(b){if(!b||b.viewerBundleSchema!=='pmi.wissensnavigator.bundle.v1')throw Error('Unbekanntes Viewer-Bundle-Schema. Erwartet pmi.wissensnavigator.bundle.v1.');let w=b.workingSource,i=b.faqIndex,q=b.qaRegistry,ev=b.evidenceRegistry;
if(!w||w.meta?.schema!=='vv4vis.v2'||!Array.isArray(w.payload?.structure?.nodes)||!Array.isArray(w.payload?.structure?.edges)||typeof w.payload?.io?.annotations!=='object')throw Error('VV4 Working Source fehlt oder Schema ist nicht gültig.');
if(!i||!Array.isArray(i.entries)||!i.workingSourceDocumentKey)throw Error('FAQ-Index fehlt oder ist ungültig.');
if(w.meta.documentRef?.key!==i.workingSourceDocumentKey)throw Error('Der DocumentKey der Working Source passt nicht zum FAQ-Index.');
let ns=new Set(),es=new Set();for(let n of w.payload.structure.nodes){if(!n.id||ns.has(n.id))throw Error('Knoten-ID doppelt/leer: '+n.id);ns.add(n.id)}
for(let e of w.payload.structure.edges){if(!e.id||es.has(e.id)||!ns.has(e.from)||!ns.has(e.to))throw Error('Ungültige Kante: '+e.id);es.add(e.id)}
let ids=new Set(),ann=w.payload.io.annotations;for(let f of i.entries){if(!f.faqId||ids.has(f.faqId))throw Error('FAQ-ID doppelt/leer: '+f.faqId);ids.add(f.faqId);
for(let name of ['primaryAnchor','technicalAnchor','reviewAnchor']){let a=f[name];if(!a||a.documentKey!==i.workingSourceDocumentKey||a.sectionRef!==f.faqId||!['node','edge'].includes(a.entityType)||!['user_docs','runbook','notes'].includes(a.field))throw Error('Anker inkonsistent '+f.faqId+' / '+name);
if(!(a.entityType==='node'?ns:es).has(a.entityId)||!ann[a.entityId])throw Error('Anker zeigt auf fehlendes Objekt '+f.faqId+' / '+a.entityId);
let section=getSection(ann[a.entityId][a.field],f.faqId);if(!section.ok)throw Error('Fehlender/doppelter FAQ-Abschnitt '+f.faqId+' / '+name+' ('+section.error+')');}
for(let e of f.relatedEntities??[]){if(!(e.entityType==='node'?ns:es).has(e.entityId))throw Error('Verknüpftes Objekt fehlt: '+e.entityId)}}
if(i.faqCount!==i.entries.length)throw Error('faqCount unterscheidet sich von Anzahl der FAQ-IDs');if(!Array.isArray(q?.items)||!Array.isArray(ev?.entries))throw Error('Qualitäts-/Belegregister fehlen.');return true;}
function validateWorkingSource(w){
 if(!w||typeof w!=='object'||Array.isArray(w)||w.meta?.schema!=='vv4vis.v2'||w.meta?.workingSource?.schemaVersion!=='vv4.annotation-working-source.v1'||w.meta?.workingSource?.reportPackage!==false)throw Error('Keine gültig gekennzeichnete VV4-Annotations-Working-Source (v1).');
 const key=w.meta.workingSource.documentKey;
 if(typeof key!=='string'||!key.trim()||w.meta.documentRef?.key!==key)throw Error('Working-Source-Identität und documentRef stimmen nicht überein.');
 const st=w.payload?.structure,anns0=w.payload?.io?.annotations;
 if(!Array.isArray(st?.nodes)||!Array.isArray(st?.edges)||!anns0||typeof anns0!=='object'||Array.isArray(anns0))throw Error('VV4-Struktur oder Annotationen fehlen.');
 const ids=new Set(),edges=new Set();
 for(const n of st.nodes){if(typeof n.id!=='string'||!n.id||ids.has(n.id))throw Error('Doppelte/fehlende Node-ID: '+n.id);ids.add(n.id);if(!n.meta?.templateRef?.key)throw Error('Template fehlt am Knoten: '+n.id)}
 for(const e of st.edges){if(typeof e.id!=='string'||!e.id||edges.has(e.id)||!ids.has(e.from)||!ids.has(e.to))throw Error('Kante fehlerhaft: '+e.id);edges.add(e.id);}
 for(const id of Object.keys(anns0)){if(!ids.has(id)&&!edges.has(id))throw Error('Verwaiste Annotation: '+id)}
 return {documentKey:key,nodes:ids.size,edges:edges.size,annotations:Object.keys(anns0).length};
}
function validateViewerBundleStrict(b){validate(b);const ws=validateWorkingSource(b.workingSource);if(b.faqIndex.workingSourceDocumentKey!==ws.documentKey)throw Error('FAQ-Index und VV4-Working-Source beziehen sich auf unterschiedliche Dokumente.');
 const invalid=[];for(const f of b.faqIndex.entries){for(const ref of f.evidenceRefs||[]){if(!b.evidenceRegistry.entries.some(x=>x.evidenceId===ref))invalid.push(f.faqId+': '+ref)}}
 if(invalid.length)throw Error('Nicht auflösbare Belegreferenzen: '+invalid.slice(0,3).join(', '));return ws;
}
function getSection(text,id){let lines=String(text??'').split(/\r?\n/),starts=[];for(let n=0;n<lines.length;n++)if(new RegExp('^###\\s+'+id.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*(?:[–—-]|$)').test(lines[n]))starts.push(n);
if(starts.length!==1)return {ok:false,error:starts.length===0?'missing':'duplicate'};let s=starts[0],e=s+1;for(;e<lines.length;e++)if(/^###\s+FAQ-[A-Za-z0-9-]+\s*(?:[–—-]|$)/.test(lines[e]))break;return {ok:true,raw:lines.slice(s,e).join('\n').trim()};}
function prepare(b){validateViewerBundleStrict(b);bundle=b;let w=b.workingSource;anns=w.payload.io.annotations;nodeMap=new Map(w.payload.structure.nodes.map(n=>[n.id,n]));edgeMap=new Map(w.payload.structure.edges.map(e=>[e.id,e]));faqMap=new Map(b.faqIndex.entries.map(f=>[f.faqId,f]));qas=new Map(b.qaRegistry.items.map(q=>[q.faqId,q]));evidence=new Map(b.evidenceRegistry.entries.map(v=>[v.evidenceId,v]));derived=new Map();for(let f of faqMap.values()){
const section={};for(let [k,field] of [['simple','primaryAnchor'],['technical','technicalAnchor'],['review','reviewAnchor']]){let a=f[field];section[k]=getSection(anns[a.entityId][a.field],f.faqId).raw;}
const obj=[f.primaryAnchor.entityId,...(f.relatedEntities??[]).map(e=>e.entityId)].map(id=>anns[id]?.title||nodeMap.get(id)?.label||edgeMap.get(id)?.label||id);
const ev=f.evidenceRefs?.flatMap(ref=>{let x=evidence.get(ref);return x?.sourceFileNameMentions??[]})??[];
derived.set(f.faqId,{...section,objects:obj.join(' '),sources:ev,all:[f.faqId,f.question,section.simple,section.technical,section.review,obj.join(' '),ev.join(' ')].join(' \n ')})}
S.faq=[...faqMap.keys()][0];S.node=null;S.view='faq';S.tab='simple';S.query='';S.category='all';S.proof='all';S.scope='all';S.advanced=[];S.remarks=[];S.join='all';S.graphRelation='all';S.graphFocus=false;S.graphScope='anchor';S.mobilePanel='list';S.searchError='';if(network){network.destroy();network=null}
$('query').value='';$('category').value='all';$('proof').value='all';$('scope').value='all';$('sort').value='id';$('sourceTag').textContent=(b.manifest?.sourceZip||'ZIP 1824')+' · '+(b.manifest?.knowledgeVersion||'V005')+' Daten';$('schemaTag').textContent='App '+APP_VERSION+' · Mobile First';$('loadedFile').textContent=b.manifest?.label||'Eingebettete Referenzdaten V005';$('importError').classList.add('hidden');if(menuData&&!extensionCompatible(menuData,b))menuData=null;renderVersionLabels();renderAll();}
function parseQuery(input){const groups=[['']], raw=String(input||'');let cur=groups[0];let escape=false;for(let c of raw){if(escape){cur[cur.length-1]+=c;escape=false;continue}if(c==='\\'){escape=true;continue}if(c==='#'){cur=[''];groups.push(cur);continue}if(c==='|'){cur.push('');continue}cur[cur.length-1]+=c}if(escape)cur[cur.length-1]+='\\';return groups.map(g=>g.map(x=>x.trim()).filter(Boolean)).filter(g=>g.length>0)}
function normalized(t,ex){t=String(t??'').toLocaleLowerCase('de');return ex?t:t.normalize('NFKD').replace(/[\u0300-\u036f]/g,'')}
function matchQuery(text){if(!S.query.trim())return true;let t=normalized(text,S.exact);return parseQuery(S.query).every(g=>g.some(q=>t.includes(normalized(q,S.exact))))}
function fieldVal(f,k){let d=derived.get(f.faqId);if(k==='id')return f.faqId;if(k==='title')return f.question;if(k==='user')return d.simple;if(k==='tech')return d.technical;if(k==='review')return d.review;if(k==='source')return d.sources.join(' ');if(k==='object')return d.objects;if(k==='category')return f.category;return d.all}
function facetMatch(f){if(S.category!=='all'&&f.category!==S.category)return false;if(S.proof==='openbrowser'&&qas.get(f.faqId)?.browser!=='NOT_TESTED')return false;if(S.proof==='opensql'&&qas.get(f.faqId)?.sql!=='NOT_TESTED')return false;if(S.proof==='openeditor'&&qas.get(f.faqId)?.editorImport!=='NOT_TESTED')return false;if(S.proof==='unclassified'&&qas.get(f.faqId)?.pmiCoverage&& !String(qas.get(f.faqId).pmiCoverage).includes('HISTORISCHE'))return false;if(S.proof==='reviewed'&&qas.get(f.faqId)?.userReviewed!==true)return false;
if(S.advanced.length){let bools=S.advanced.map(flt=>{let x=normalized(fieldVal(f,flt.field),flt.exact),val=normalized(flt.value,flt.exact);let ok=val?x.includes(val):true;return flt.not?!ok:ok});if(S.join==='all'?!bools.every(Boolean):!bools.some(Boolean))return false}
const text=fieldVal(f,S.scope);return matchQuery(text)}
function objectText(n,field){const a=anns[n.id]||{},labels=Array.isArray(a.labels)?a.labels.join(' '):'',meta=n.meta?.templateRef?.key||'';
 if(field==='id')return n.id;
 if(field==='title')return [n.label,a.title].join(' ');
 if(field==='user')return [a.summary,a.user_docs].join(' ');
 if(field==='tech')return [a.runbook,meta,n.id].join(' ');
 if(field==='review')return a.notes||'';
 if(field==='source')return [a.links||[],a.notes].join(' ');
 if(field==='object')return [n.id,n.label,a.title,meta].join(' ');
 return [n.id,n.label,a.title,meta,labels,a.summary,a.user_docs,a.runbook,a.notes,JSON.stringify(a.links||[])].join(' \n ');
}
function matchingObjects(){let permitted=null;
 if(S.category!=='all'||S.proof!=='all'){
  let fs=[...faqMap.values()].filter(f=>{
   if(S.category!=='all'&&f.category!==S.category)return false;
   if(S.proof==='openbrowser'&&qas.get(f.faqId)?.browser!=='NOT_TESTED')return false;
   if(S.proof==='opensql'&&qas.get(f.faqId)?.sql!=='NOT_TESTED')return false;
   if(S.proof==='openeditor'&&qas.get(f.faqId)?.editorImport!=='NOT_TESTED')return false;
   if(S.proof==='reviewed'&&qas.get(f.faqId)?.userReviewed!==true)return false;
   return true;
  });
  permitted=new Set(fs.flatMap(f=>[f.primaryAnchor.entityId,...(f.relatedEntities||[]).map(e=>e.entityId)]));
 }
 return [...nodeMap.values()].filter(n=>{
  if(permitted&&!permitted.has(n.id))return false;
  if(S.query.trim()){
   const corpus=normalized(objectText(n,S.scope),S.exact);
   if(!parseQuery(S.query).every(g=>g.some(q=>corpus.includes(normalized(q,S.exact)))))return false;
  }
  if(S.advanced.length){let results=S.advanced.map(f=>{let x=normalized(objectText(n,f.field),f.exact),v=normalized(f.value,f.exact);let found=v?x.includes(v):true;return f.not?!found:found});
   if(!(S.join==='all'?results.every(Boolean):results.some(Boolean)))return false;
  }
  return true;
 }).sort((a,b)=>S.sort==='title'?(a.label||'').localeCompare(b.label||'','de'):(a.id||'').localeCompare(b.id||'','de'));
}
function matchedFaqs(){return [...faqMap.values()].filter(facetMatch).sort((a,b)=>{if(S.sort==='title')return a.question.localeCompare(b.question,'de');if(S.sort==='category')return a.category.localeCompare(b.category,'de')||a.faqId.localeCompare(b.faqId);return a.faqId.localeCompare(b.faqId)})}
function formatInline(t){let text=esc(t);text=text.replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/(?<!\*)\*([^*]+)\*(?!\*)/g,'<em>$1</em>');return text}
function formatMarkdown(src){let lines=String(src||'').replace(/\r/g,'').split('\n'),out=[],paragraph=[],lst=null,inCode=false,code=[];
const flushP=()=>{if(paragraph.length){out.push('<p>'+formatInline(paragraph.join(' '))+'</p>');paragraph=[]}},flushL=()=>{if(lst){out.push('</'+lst+'>');lst=null}};
for(let i=0;i<lines.length;i++){let l=lines[i],m;if(/^\s*```/.test(l)){flushP();flushL();if(inCode){out.push('<pre><code>'+esc(code.join('\n'))+'</code></pre>');code=[];inCode=false}else inCode=true;continue}if(inCode){code.push(l);continue}if(!l.trim()){flushP();flushL();continue}if(/^\s*\|/.test(l)&&i+1<lines.length&&/^\s*\|?\s*:?-{3,}/.test(lines[i+1])){flushP();flushL();let tbl=[l];i++;while(i+1<lines.length&&/^\s*\|/.test(lines[i+1]))tbl.push(lines[++i]);let cells=x=>x.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(y=>y.trim());out.push('<table><thead><tr>'+cells(tbl.shift()).map(c=>'<th>'+formatInline(c)+'</th>').join('')+'</tr></thead><tbody>');for(let r of tbl)out.push('<tr>'+cells(r).map(c=>'<td>'+formatInline(c)+'</td>').join('')+'</tr>');out.push('</tbody></table>');continue}
if((m=/^(#{1,5})\s+(.+)$/.exec(l))){flushP();flushL();let size=Math.min(5,m[1].length+1);out.push('<h'+size+'>'+formatInline(m[2])+'</h'+size+'>');continue}if(/^\s*(?:---+|___+)\s*$/.test(l)){flushP();flushL();out.push('<hr>');continue}if((m=/^\s*>\s*(.*)/.exec(l))){flushP();flushL();out.push('<blockquote>'+formatInline(m[1])+'</blockquote>');continue}if((m=/^\s*(?:[-*]|\d+\.)\s+(.+)/.exec(l))){flushP();let typ=/^\s*\d+\./.test(l)?'ol':'ul';if(lst!==typ){flushL();out.push('<'+typ+'>');lst=typ}out.push('<li>'+formatInline(m[1])+'</li>');continue}flushL();paragraph.push(l.trim());}
flushP();flushL();if(inCode)out.push('<pre><code>'+esc(code.join('\n'))+'</code></pre>');return out.join('\n')}
function detailTab(tab){S.tab=tab;renderAll()}
function chooseFaq(id){if(!faqMap.has(id))return;S.faq=id;S.node=null;S.tab='simple';S.view='faq';S.mobilePanel='detail';renderAll();}
function chooseNode(id){if(!nodeMap.has(id)&&!edgeMap.has(id))return;S.node=id;S.view='objects';S.tab='all';S.mobilePanel='detail';renderAll()}
function mobile(){return !!window.matchMedia&&window.matchMedia('(max-width:719px)').matches}
function chooseView(v){S.view=v;S.mobilePanel=v==='graph'?'detail':'list';if(v==='graph'){S.graphFocus=S.graphScope!=='all';}renderAll()}
function renderNav(){document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===S.view));$('navFaqCount').textContent=faqMap.size;$('navObjectsCount').textContent=nodeMap.size;$('navGraphCount').textContent=edgeMap.size;$('navMenuCount').textContent=menuData?.menus?.length||0;$('navProcessCount').textContent=(menuData?.processes?.length||0)+processFamilies().length; if(mobile())requestAnimationFrame(()=>{let active=document.querySelector('.nav-btn.active');if(active)active.scrollIntoView({behavior:'smooth',block:'nearest',inline:'nearest'});updateNavScroll()});}
function renderLeft(){let fs=matchedFaqs();S.filtered=fs;let matchCount=fs.length;$('matchCount').textContent=matchCount+' / '+faqMap.size+' Fragen';$('resetAll').disabled=!(S.query||S.category!=='all'||S.proof!=='all'||S.advanced.length);let items=$('resultList');items.replaceChildren();let title=$('leftTitle'),intro=$('leftIntro');if(S.view==='objects'){title.textContent='Wissensobjekte';intro.textContent=`${nodeMap.size} Knoten, ${edgeMap.size} Beziehungen · Objektliste`;let nodes=matchingObjects();$('matchCount').textContent=nodes.length+' / '+nodeMap.size+' Objekte';for(let n of nodes){let el=document.createElement('button');el.type='button';el.className='result'+(S.node===n.id?' selected':'');el.innerHTML='<div class="id">'+esc(n.id)+'</div><h4>'+esc(n.label)+'</h4><div class="summary">'+esc(anns[n.id]?.summary||'Keine Kurzbeschreibung')+'</div><div class="badges"><span class="chip">'+esc(n.meta?.templateRef?.key||'ohne Template')+'</span></div>';el.onclick=()=>chooseNode(n.id);items.appendChild(el)}if(!nodes.length)items.innerHTML='<div class="empty">Keine Objekte im Such-/Filterkontext</div>';return}
if(S.view==='graph'){title.textContent='Verknüpfte Fragen';intro.textContent='Auswahl fokussiert den Wissensgraph';}
else if(S.view==='quality'){title.textContent='Prüf- und Qualitätsfälle';intro.textContent='Ungeklärte Nachweise und Freigabestatus';}
else if(S.view==='sources'){title.textContent='Quellenbasierte FAQs';intro.textContent='Primärquelle PMI, Arbeitsdateien ergänzend';}
else {title.textContent='FAQ-Katalog';intro.textContent='Suchen, filtern und Fragen auswählen';}
for(let f of fs){let el=document.createElement('button');el.type='button';el.className='result'+(S.faq===f.faqId?' selected':'');el.innerHTML='<div class="row end"><span class="id">'+esc(f.faqId)+'</span><span class="chip">'+esc(f.category)+'</span></div><h4>'+esc(f.question)+'</h4><div class="summary">'+esc(anns[f.primaryAnchor.entityId]?.summary||'')+'</div><div class="badges"><span class="chip warn">Nicht freigegeben</span><span class="chip">PMI: unklassifiziert</span></div>';el.onclick=()=>{S.faq=f.faqId;S.node=null;S.tab='simple';if(S.view==='graph'){S.graphScope='current';S.graphFocus=true;}S.mobilePanel='detail';renderAll()};items.appendChild(el)}if(!fs.length)items.innerHTML='<div class="empty"><b>Keine Treffer</b>Ändere deine Suchbedingungen oder setze die Filter zurück.</div>';
}
function detailHead(title,id,caption){return '<div class="detail-top"><div class="eyebrow">'+esc(id)+'</div><h1>'+esc(title)+'</h1><div class="caption">'+esc(caption)+'</div></div>'}
function detailTabs(tabs){return '<div class="tabrow">'+tabs.map(t=>'<button type="button" class="tab '+(S.tab===t[0]?'active':'')+'" data-tab="'+t[0]+'">'+esc(t[1])+'</button>').join('')+'</div>'}
function renderDetail(){let mid=$('detail');mid.classList.remove('hidden');let f=faqMap.get(S.faq);let body='';if(S.view==='graph'){
 mid.innerHTML=detailHead('Wissensgraph und Prozessabläufe','INTERAKTIVER GRAPH','Knoten wählen, Zusammenhänge erkunden · Prozesskette als redaktioneller Entwurf')+
 '<div class="graph-pane"><div class="graph-tools">'+
 '<label class="graph-field" for="graphKind">Darstellung<select id="graphKind"><option value="knowledge">Wissensnetz</option><option value="process">Teilprozess</option><option value="family">Gesamtprozess</option></select></label>'+
 '<label class="graph-field" for="graphLayout">Layout<select id="graphLayout"><option value="net">Freies Netzwerk</option><option value="lr">Ablauf links → rechts</option><option value="ud">Hierarchie oben → unten</option><option value="lanes">Swimlanes (Programme)</option><option value="branches">Prüfpfade</option></select></label>'+
 '<label class="graph-field" id="graphGroupingField" for="graphGrouping">Wissensgliederung<select id="graphGrouping"><option value="single">Einzelne Objekte</option><option value="types">Nach dokumentiertem Knotentyp</option></select></label>'+
 '<button id="graphGroupBack" type="button" class="btn tiny" hidden>← Gruppenübersicht</button>'+
 '<label class="graph-field" id="graphProcessField" for="graphProcess">Teilprozess<select id="graphProcess"></select></label>'+
 '<label class="graph-field" id="graphFamilyField" for="graphFamily">Gesamtprozess<select id="graphFamily"></select></label>'+
 '<label class="graph-field" id="graphDecisionField" for="graphDecision">Entscheidung<select id="graphDecision"></select></label>'+
 '<label class="graph-field" id="graphScopeField" for="graphScope">Umfang<select id="graphScope"><option value="anchor">Ein Objekt + Nachbarn</option><option value="current">Aktuelle FAQ + Kontext</option><option value="matches">Suchtreffer + Kontext</option><option value="all">Alle Wissensknoten</option></select></label>'+
 '<label class="graph-field" id="graphRelationField" for="relation">Beziehungen<select id="relation"><option value="all">Alle Beziehungen</option></select></label>'+
 '<label class="graph-check" id="graphRefsField"><input id="graphRefs" type="checkbox"> FAQs und Menüaktionen einblenden</label>'+
 '<button id="graphFit" class="btn tiny">Einpassen</button><button id="graphList" class="btn tiny">Listenansicht</button></div>'+
 '<div id="graphStatus" class="graph-status" role="status"></div><div class="semantic-legend" id="graphSemanticLegend" hidden><span><i class="sem-gate"></i>Voraussetzung</span><span><i class="sem-axis"></i>Unabhängige Prüfung</span><span><i class="sem-choice"></i>Auswahl</span><span><i class="sem-priority"></i>Priorität</span><small>Alle Kanten = dokumentierte Prüfbezüge, keine Ausführung.</small></div><div id="graphCanvas" class="graph-canvas" role="img" aria-label="Interaktiver Wissens- oder Prozessgraph"></div><div id="graphSwimlanes" class="graph-swimlanes hidden" aria-label="Teilprozess nach Programmbezug"></div><div id="graphListFallback" class="graph-fallback hidden"></div><div id="graphDecisionDetail" class="decision-inspector hidden" role="region" aria-live="polite" aria-label="Prüfpfad-Details"></div></div>';
 const relation=$('relation');for(const t of [...new Set([...edgeMap.values()].map(e=>e.relationType))].sort()){let o=document.createElement('option');o.value=t;o.textContent=t;relation.appendChild(o)}
 relation.value=S.graphRelation;$('graphScope').value=S.graphScope;$('graphKind').value=S.graphKind;$('graphLayout').value=S.graphLayout;$('graphGrouping').value=S.graphGrouping;$('graphRefs').checked=S.graphShowRefs;
 const procSel=$('graphProcess');for(const x of menuData?.processes||[]){const o=document.createElement('option');o.value=x.processId;o.textContent=x.title;procSel.appendChild(o)}
 const familySel=$('graphFamily');for(const f of processFamilies()){const o=document.createElement('option');o.value=f.processFamilyId;o.textContent=f.title;familySel.appendChild(o)}
 if(!processFamily(S.graphFamilyId))S.graphFamilyId=processFamilies()[0]?.processFamilyId||null;familySel.value=S.graphFamilyId||'';
 if(!S.graphProcessId||!menuData?.processes?.some(x=>x.processId===S.graphProcessId))S.graphProcessId=menuData?.processes?.[0]?.processId||null;
 procSel.value=S.graphProcessId||'';
 const refreshDecisions=()=>{const sel=$('graphDecision'),p=menuData?.processes?.find(x=>x.processId===S.graphProcessId),arr=p?.processDepthV026?.decisionNodes||[];sel.replaceChildren();const all=document.createElement('option');all.value='all';all.textContent='Alle Entscheidungen ('+arr.length+')';sel.appendChild(all);for(const d of arr){const o=document.createElement('option');o.value=d.decisionId;o.textContent=d.title;sel.appendChild(o)}if(S.graphDecisionId!=='all'&&!arr.some(d=>d.decisionId===S.graphDecisionId))S.graphDecisionId=arr[0]?.decisionId||'all';sel.value=S.graphDecisionId};refreshDecisions();
 const controls=()=>{const p=S.graphKind==='process',f=S.graphKind==='family',grouped=S.graphGrouping==='types',lanes=p&&S.graphLayout==='lanes',branches=p&&S.graphLayout==='branches';$('graphProcessField').hidden=!p;$('graphFamilyField').hidden=!f;$('graphDecisionField').hidden=!branches;$('graphScopeField').hidden=p||f||grouped;$('graphRelationField').hidden=p||f;$('graphRefsField').hidden=!p||lanes||branches;$('graphFit').hidden=lanes;$('graphGroupingField').hidden=p||f;$('graphGroupBack').hidden=p||f||!grouped||!S.graphGroupPick;for(const o of $('graphLayout').options)if(['lanes','branches'].includes(o.value))o.hidden=!p;};controls();
 $('graphKind').onchange=()=>{S.graphKind=$('graphKind').value;if(['process','family'].includes(S.graphKind)&&['net','lanes','branches'].includes(S.graphLayout))S.graphLayout='lr';if(S.graphKind==='knowledge'&&['lanes','branches'].includes(S.graphLayout))S.graphLayout='net';$('graphLayout').value=S.graphLayout;controls();renderGraph()};
 $('graphGrouping').onchange=()=>{S.graphGrouping=$('graphGrouping').value;S.graphGroupPick=null;if(S.graphGrouping==='types'){S.graphScope='all';$('graphScope').value='all';}controls();renderGraph()};
 $('graphGroupBack').onclick=()=>{S.graphGroupPick=null;controls();renderGraph()};
 $('graphLayout').onchange=()=>{S.graphLayout=$('graphLayout').value;if(S.graphLayout==='lanes')S.graphMode='visual';controls();renderGraph()};
 $('graphScope').onchange=()=>{S.graphScope=$('graphScope').value;renderGraph()};
 relation.onchange=()=>{S.graphRelation=relation.value;renderGraph()};
 procSel.onchange=()=>{S.graphProcessId=procSel.value;S.graphDecisionId=null;refreshDecisions();renderGraph()};
 familySel.onchange=()=>{S.graphFamilyId=familySel.value;renderGraph()};
 $('graphDecision').onchange=()=>{S.graphDecisionId=$('graphDecision').value;renderGraph()};
 $('graphRefs').onchange=()=>{S.graphShowRefs=$('graphRefs').checked;renderGraph()};
 $('graphFit').onclick=()=>network?.fit({animation:{duration:280,easingFunction:'easeInOutQuad'}});
 $('graphList').onclick=()=>{S.graphMode=S.graphMode==='visual'?'list':'visual';renderGraph()};
 setTimeout(renderGraph,0);return;
 }
if(S.view==='objects'&&edgeMap.has(S.node)){
 const e=edgeMap.get(S.node),a=anns[e.id]||{};
 mid.innerHTML=detailHead(a.title||e.label||e.relationType,'BEZIEHUNG · '+e.id,'Dokumentierte Graphkante · '+e.relationType)+
 '<div class="scroll"><div class="article"><div class="callout">'+(e.relationType==='documents'?'Dokumentationsbezug: kein Nachweis eines Programmaufrufs.':'Laufzeit- oder Fachbeziehung aus dem vorhandenen Programmwelt-Modell; keine neue Browserprüfung.')+'</div>'+
 '<section><div class="section-kicker">Ausgangspunkt</div><button class="result" data-node="'+esc(e.from)+'">'+esc(nodeMap.get(e.from)?.label||e.from)+' <small>('+esc(e.from)+')</small></button></section>'+
 '<section><div class="section-kicker">Ziel</div><button class="result" data-node="'+esc(e.to)+'">'+esc(nodeMap.get(e.to)?.label||e.to)+' <small>('+esc(e.to)+')</small></button></section>'+
 ['summary','user_docs','runbook','notes'].filter(k=>a[k]).map(k=>'<section><div class="section-kicker">'+k+'</div><div class="markdown">'+formatMarkdown(a[k])+'</div></section>').join('')+
 '<section><div class="section-kicker">Relationstyp</div><code>'+esc(e.relationType)+'</code></section></div></div>';wireDetail();return;
 }
if(S.view==='objects'){let n=nodeMap.get(S.node)||nodeMap.get(f?.primaryAnchor?.entityId)||[...nodeMap.values()][0];if(!n)return;S.node=n.id;let a=anns[n.id]||{};let related=[...faqMap.values()].filter(f=>f.primaryAnchor.entityId===n.id||(f.relatedEntities??[]).some(e=>e.entityId===n.id));mid.innerHTML=detailHead(a.title||n.label,'OBJEKT · '+n.id,esc(n.meta?.templateRef?.key||'Template nicht zugeordnet'))+detailTabs([['all','Vollständige Annotation'],['connections','Beziehungen'],['related','FAQs']]);if(!['all','connections','related'].includes(S.tab))S.tab='all';let items='';if(S.tab==='all')items=['summary','user_docs','runbook','notes'].map(key=>'<section><div class="section-kicker">'+key+'</div><div class="markdown">'+formatMarkdown(a[key]||'Nicht vorhanden')+'</div></section>').join('<hr>')+'<div class="section-kicker">Weitere Felder</div><div class="markdown"><p>Labels: '+esc((a.labels||[]).join(', ')||'–')+'</p><p>Status: '+esc(a.status||'nicht gesetzt')+'</p><p>Links: '+esc((a.links||[]).join(' · ')||'–')+'</p></div>';
if(S.tab==='connections'){let edges=[...edgeMap.values()].filter(e=>e.from===n.id||e.to===n.id);items='<div class="section-kicker">'+edges.length+' direkte Beziehungen</div>'+edges.map(e=>'<div class="quality-row"><strong>'+esc(e.relationType)+' · '+esc(e.label||e.id)+'</strong><small>'+esc(nodeMap.get(e.from)?.label||e.from)+' → '+esc(nodeMap.get(e.to)?.label||e.to)+'</small><div class="badges"><span class="chip '+(e.relationType==='documents'?'green':'')+'">'+(e.relationType==='documents'?'Dokumentationsbezug':'Programmmodell')+'</span></div></div>').join('')}
if(S.tab==='related')items='<div class="section-kicker">Zugehörige FAQ-Fragen</div>'+related.map(f=>'<button class="result" data-faq="'+esc(f.faqId)+'"><span class="id">'+esc(f.faqId)+'</span><h4>'+esc(f.question)+'</h4></button>').join('');mid.innerHTML+='<div class="scroll"><div class="article">'+items+'</div></div>';wireDetail();return}
if(!f){mid.innerHTML='<div class="empty">Kein FAQ-Datensatz ausgewählt</div>';return}
const d=derived.get(f.faqId),q=qas.get(f.faqId)||{},ev=(f.evidenceRefs||[]).map(id=>evidence.get(id)).filter(Boolean);
let caption='Datenstand V005 · Redaktioneller Entwurf · Keine Nutzer- oder Produktivfreigabe';
if(S.view==='quality'){mid.innerHTML=detailHead(f.question,'PRÜFUNG · '+f.faqId,caption)+detailTabs([['simple','Prüfbericht'],['review','Detailprüfung'],['sources','Quellen']]);if(!['simple','review','sources'].includes(S.tab))S.tab='simple';body=S.tab==='simple'?'<div class="callout">PMI-Abdeckung ist nicht als abschließende Qualitätsstufe klassifiziert. Eine historische qualitative Bewertung ist keine neue Abnahme.</div><div class="stats"><div class="stat"><b>offen</b><small>Browser-Nachweis</small></div><div class="stat"><b>offen</b><small>SQL-Live-Nachweis</small></div><div class="stat"><b>offen</b><small>Editor-Roundtrip</small></div><div class="stat"><b>offen</b><small>Nutzerfreigabe</small></div></div><div class="quality-row"><strong>PMI-Abdeckung</strong><small>'+esc(q.pmiCoverage||'Nicht klassifiziert')+'</small></div><div class="quality-row"><strong>Redaktioneller Übertrag</strong><small>'+esc(q.transfer||'unbekannt')+'</small></div><button class="btn" id="bookmarkReview">Prüfpunkt für Export vormerken</button>':S.tab==='review'?'<div class="markdown">'+formatMarkdown(d.review)+'</div>':sourcesDetail(f,ev);
}else if(S.view==='sources'){mid.innerHTML=detailHead(f.question,'QUELLEN · '+f.faqId,caption)+detailTabs([['sources','Belegübersicht'],['technical','Technischer Nachweis'],['review','Beweisgrenzen']]);if(!['sources','technical','review'].includes(S.tab))S.tab='sources';body=S.tab==='sources'?sourcesDetail(f,ev):'<div class="markdown">'+formatMarkdown(S.tab==='review'?d.review:d.technical)+'</div>';
}else{mid.innerHTML=detailHead(f.question,'FAQ · '+f.faqId,caption)+detailTabs([['simple','Einfach erklärt'],['technical','Für Fachleute'],['review','Prüfung'],['sources','Quellen']]);if(!['simple','technical','review','sources'].includes(S.tab))S.tab='simple';body=S.tab==='sources'?sourcesDetail(f,ev):'<div class="callout">Wissensstand aus der statischen Analyse. Keine Freigabe oder vollständige Live-/SQL-/Browserabnahme.</div><div class="markdown">'+formatMarkdown(d[S.tab])+'</div>'}
mid.innerHTML+='<div class="scroll"><article class="article">'+body+'</article></div>';wireDetail();}
function sourcesDetail(f,ev){return '<div class="callout info">PMI- und Codepfade sind Referenzen im Originalarchiv; sie sind nicht automatisch über lokale URLs erreichbar. Belege stammen aus dem Analysebestand V005.</div><div class="section-kicker">FAQ-Datei</div><div class="source-line mono">'+esc(f.sourceFaqFile)+'</div><div class="section-kicker">PMI-/Arbeitsdateien aus dem Belegregister</div>'+(ev.length?ev.flatMap(x=>x.sourceFileNameMentions||[]).map(p=>'<div class="source-line mono">'+esc(p)+'</div>').join(''):'<p>Keine strukturierten Dateibelege vorhanden.</p>')+'<p class="counter">Quelle: '+esc((f.evidenceRefs||[]).join(', ')||'keine')+' · Nachweisstatus: Dateinamen indiziert; keine neue Liveprüfung.</p>'}
function wireDetail(){document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>detailTab(b.dataset.tab));document.querySelectorAll('[data-faq]').forEach(b=>b.onclick=()=>chooseFaq(b.dataset.faq));document.querySelectorAll('#detail [data-node]').forEach(b=>b.onclick=()=>chooseNode(b.dataset.node));$('bookmarkReview')?.addEventListener('click',()=>{let key=S.faq;if(!S.remarks.includes(key))S.remarks.push(key);toast('Prüfpunkt '+key+' vorgemerkt – kein Inhalt verändert.')})}
function renderAside(){const el=$('asideBody'),f=faqMap.get(S.faq);if(S.view==='graph'){el.innerHTML='<div class="aside-card"><h3>Graph-Legende</h3><p><span class="chip green">Türkis</span> Fragenbezug / ausgewähltes Objekt</p><p><span class="chip">Hellgrau</span> Kontextknoten</p><p><span class="chip green">Gestrichelt</span> Dokumentationskante</p><p>Die 13 neuen Dokumentationskanten bedeuten nicht automatisch einen technischen Programmaufruf.</p></div><div class="aside-card"><h3>Bedienung</h3><p>Knoten anklicken, ziehen und zoomen. Mit „Nur Treffer und Kontext“ lässt sich das Netz auf die gefundenen FAQs eingrenzen.</p></div>';return}
if(S.view==='objects'&&edgeMap.has(S.node)){
 let e=edgeMap.get(S.node);el.innerHTML='<div class="aside-card"><h3>Kanteninformation</h3><p class="mono">'+esc(e.id)+'</p><p>Relation: '+esc(e.relationType)+'</p><p>'+esc(e.from)+' → '+esc(e.to)+'</p><p>Annotation: '+(anns[e.id]?'vorhanden':'nicht vorhanden')+'</p></div>';return;
 }
if(S.view==='objects'){let a=anns[S.node];let n=nodeMap.get(S.node);if(!a||!n){el.innerHTML='';return}let related=[...faqMap.values()].filter(f=>f.primaryAnchor.entityId===S.node||(f.relatedEntities||[]).some(x=>x.entityId===S.node));el.innerHTML='<div class="aside-card"><h3>Objektdaten</h3><div class="mono">'+esc(S.node)+'</div><p>'+esc(n.meta?.templateRef?.key||'Ohne Template')+'</p><p>Annotation: '+(a?'vorhanden':'fehlt')+'</p></div><div class="aside-card"><h3>Zugehörige FAQs · '+related.length+'</h3><ul class="aside-list">'+related.map(f=>'<li><button class="linklike" data-faq="'+esc(f.faqId)+'">'+esc(f.faqId)+' · '+esc(f.question)+'</button></li>').join('')+'</ul></div>';wireAside();return}
if(!f){el.innerHTML='';return}const qa=qas.get(f.faqId)||{},ev=(f.evidenceRefs||[]).map(id=>evidence.get(id)).filter(Boolean);let refs=[f.primaryAnchor.entityId,...(f.relatedEntities||[]).map(r=>r.entityId)];el.innerHTML='<div class="aside-card"><h3>Belegstatus</h3><span class="chip warn">PMI-Abdeckung nicht klassifiziert</span><p><b>Code-/Quellenabgleich:</b> historischer Analyseentwurf</p><p><b>Browser:</b> '+esc(qa.browser==='NOT_TESTED'?'offen':qa.browser||'nicht erfasst')+'</p><p><b>SQL live:</b> '+esc(qa.sql==='NOT_TESTED'?'offen':qa.sql||'nicht erfasst')+'</p><p><b>Editor-Import:</b> '+esc(qa.editorImport==='NOT_TESTED'?'offen':qa.editorImport||'nicht erfasst')+'</p><p><b>Nutzerfreigabe:</b> '+(qa.userReviewed?'ja':'nein')+'</p><button class="btn tiny" data-tab="review">Beweisgrenzen anzeigen</button></div><div class="aside-card"><h3>Verknüpfte Wissensobjekte</h3><ul class="aside-list">'+[...new Set(refs)].map(id=>'<li><button class="linklike mono" data-node="'+esc(id)+'">'+esc(id)+'</button><div class="counter">'+esc(anns[id]?.title||nodeMap.get(id)?.label||'')+'</div></li>').join('')+'</ul></div><div class="aside-card"><h3>Quellenregister · '+ev.reduce((n,x)=>n+(x.sourceFileNameMentions||[]).length,0)+'</h3><p>PMI primär, Arbeitsdateien bei Bedarf. Originalpfade sind bewusst keine direkten Links.</p><button class="btn tiny" data-tab="sources">Quellen aufrufen</button></div>';
wireAside();}
function wireAside(){document.querySelectorAll('#asideBody [data-tab]').forEach(b=>b.onclick=()=>detailTab(b.dataset.tab));document.querySelectorAll('#asideBody [data-faq]').forEach(b=>b.onclick=()=>chooseFaq(b.dataset.faq));document.querySelectorAll('#asideBody [data-node]').forEach(b=>b.onclick=()=>chooseNode(b.dataset.node))}
function graphNodeColor(n,highlight,dim){return highlight?'#0e9e9a':dim?'#e5eaed':n.id.startsWith('doc_')?'#d4e5ef':'#b8d5e1'}
/* V025: Graph-Gruppen nutzen ausschließlich vorhandene VV4 templateRef.key. Keine erfundene Domänenzuordnung. */
function graphTypeTitle(key){const names={'technical.ui':'Oberflächen','technical.module':'Module','technical.logic':'Programmlogik','technical.interface':'Schnittstellen','technical.file':'Dateien','technical.database':'Datenbanken','technical.storage':'Datenspeicher','technical.profile':'Profile','technical.runtime':'Laufzeit','technical.context':'Technische Kontexte','context.document':'Dokumente','context.system':'System','context.domain':'Fachkontext','documentation.faq':'FAQ-Anker'};return Object.prototype.hasOwnProperty.call(names,key)?names[key]:key;}
/* V025: Prozess-Lanes sind HEURISTISCHE Sicht aus vorhandenen FAQ-Kürzeln, keine Runtimebeobachtung. */
function processLaneForStep(step){
 const areas=new Set(),labels=menuData?.laneLabels||{};
 for(const id of step.faqRefs||[]){const cat=faqMap.get(id)?.category;if(cat)areas.add(Object.hasOwn(labels,cat)?String(labels[cat]):String(cat))}
 return areas.size===1?[...areas][0]:areas.size>1?'Bereichsübergreifend':'Nicht zugeordnet';
}
function renderProcessSwimlanes(el,msg){
 const p=menuData?.processes?.find(x=>x.processId===S.graphProcessId);
 if(!p){msg.textContent='Bitte zuerst das private Menü-/Prozessregister importieren.';el.innerHTML='<div class="empty">Noch keine Teilprozesse geladen.</div>';el.classList.remove('hidden');return}
 const steps=p.steps||[],byLane=new Map();steps.forEach((s,i)=>{const lane=processLaneForStep(s);if(!byLane.has(lane))byLane.set(lane,[]);byLane.get(lane).push({step:s,index:i})});
 const order=[...byLane.keys()];
 const lanes=order.filter(k=>byLane.has(k));
 // DOM-Aufbau nur mit textContent: importierte Prozessdaten werden niemals als HTML interpretiert.
 const intro=document.createElement('div');intro.className='lane-notice';intro.textContent='Redaktionelle Schrittfolge. Fachbereiche aus FAQ-Kategorien abgeleitet; keine bestätigte Laufzeit-, Rollen- oder Ende-zu-Ende-Prüfung.';el.appendChild(intro);
 const scroll=document.createElement('div');scroll.className='lane-scroll';scroll.tabIndex=0;scroll.setAttribute('aria-label','Horizontale Schrittfolge: nach rechts wischen oder scrollen');
 const table=document.createElement('div');table.className='lane-grid';table.style.setProperty('--step-count',String(steps.length));
 const corner=document.createElement('div');corner.className='lane-corner';corner.textContent='Programmbezug / Schritt';table.appendChild(corner);
 steps.forEach((s,i)=>{const h=document.createElement('div');h.className='lane-stephead';h.style.gridColumn=String(i+2);h.style.gridRow='1';h.textContent='Schritt '+String(i+1);table.appendChild(h)});
 lanes.forEach((lane,row)=>{const label=document.createElement('div');label.className='lane-label';label.style.gridRow=String(row+2);label.style.gridColumn='1';label.textContent=lane;table.appendChild(label);
 for(const {step,index} of byLane.get(lane)){
  const cell=document.createElement('div');cell.className='lane-cell';cell.style.gridColumn=String(index+2);cell.style.gridRow=String(row+2);
  const b=document.createElement('button');b.className='lane-card';b.type='button';b.dataset.stepId=step.stepId;
  const number=document.createElement('span');number.className='lane-number';number.textContent=String(index+1).padStart(2,'0');b.appendChild(number);
  const title=document.createElement('strong');title.textContent=step.title;b.appendChild(title);
  const sub=document.createElement('small');sub.textContent=(step.faqRefs||[]).length+' FAQ-Belege · '+(step.menuActionKeys||[]).length+' Menüverweise';b.appendChild(sub);
  b.onclick=()=>{chooseProcess(p.processId);requestAnimationFrame(()=>{const x=[...document.querySelectorAll('[data-process-step]')].find(x=>x.dataset.processStep===step.stepId);if(x){x.scrollIntoView({block:'center',behavior:'smooth'});x.classList.add('lane-target');setTimeout(()=>x.classList.remove('lane-target'),1700)}})};
  cell.appendChild(b);table.appendChild(cell);
 }
 });
 scroll.appendChild(table);el.appendChild(scroll);
 const foot=document.createElement('div');foot.className='lane-foot';foot.textContent='Nach rechts wischen, um die vollständige Schrittfolge zu sehen. Eine Karte öffnet den entsprechenden Prozessschritt.';el.appendChild(foot);el.classList.remove('hidden');
 msg.textContent=p.title+' · '+steps.length+' Schritte in '+lanes.length+' abgeleiteten Programmspuren · kein End-to-End-Nachweis';
}
const DECISION_KINDS={
 PREREQUISITE_GATE:{label:'Voraussetzung / Gate',short:'GATE',color:'#fff1d9',border:'#c48b3a',text:'#6d4b1c',shape:'diamond'},
 INDEPENDENT_ASSESSMENT:{label:'Unabhängige Prüfachse',short:'PRÜFACHSE',color:'#dff1fc',border:'#488fb4',text:'#174b69',shape:'box'},
 SEQUENTIAL_CHOICE:{label:'Bedingte Auswahl',short:'AUSWAHL',color:'#e1f5ec',border:'#419477',text:'#1b5646',shape:'diamond'},
 SEQUENTIAL_PRIORITY:{label:'Priorisierte Auswahl',short:'PRIORITÄT',color:'#efebfc',border:'#8a73c1',text:'#51417b',shape:'diamond'}
};
function decisionKind(d){return DECISION_KINDS[d?.decisionSemanticsV028?.kind]||{label:'Semantik nicht klassifiziert',short:'OFFEN',color:'#f1f2f3',border:'#8f9ca4',text:'#354750',shape:'box'}}
function renderGraph(){
 if(S.view!=='graph')return;
 const canvas=$('graphCanvas'),fallback=$('graphListFallback'),msg=$('graphStatus'),lanes=$('graphSwimlanes'),inspector=$('graphDecisionDetail');const legend=$('graphSemanticLegend');if(legend)legend.hidden=!(S.graphKind==='process'&&S.graphLayout==='branches');if(!canvas||!fallback||!lanes)return;if(inspector){inspector.replaceChildren();inspector.classList.add('hidden')}
 lanes.classList.add('hidden');lanes.replaceChildren();
 if(S.graphKind==='process'&&S.graphLayout==='lanes'&&S.graphMode==='visual'){if(network){network.destroy();network=null}canvas.classList.add('hidden');fallback.classList.add('hidden');renderProcessSwimlanes(lanes,msg);$('graphList').textContent='Listenansicht';return;}
 let nodes=[],edges=[],selectedNodes=new Set(),dimMode=false,navMap=new Map();
 const processMode=S.graphKind==='process',familyMode=S.graphKind==='family',typeGrouping=!processMode&&!familyMode&&S.graphGrouping==='types';
 if(familyMode){
  const f=processFamily(S.graphFamilyId);
  if(!f){if(network){network.destroy();network=null}canvas.classList.add('hidden');fallback.classList.remove('hidden');fallback.innerHTML='<div class="empty">Keine Gesamtprozesse geladen. Bitte V030 oder neuer importieren.</div>';msg.textContent='Keine Gesamtprozessdaten.';return}
  const known=new Set((menuData?.processes||[]).map(p=>p.processId)),inside=new Set(f.processRefs||[]);
  nodes=(f.processRefs||[]).filter(id=>known.has(id)).map((id,i)=>{const p=menuData.processes.find(x=>x.processId===id);const nid='part:'+id;navMap.set(nid,{type:'process',processId:id});return{id:nid,label:p.title,shape:'box',level:i,margin:15,font:{size:14,color:'#174657'},color:{background:'#e2f3f0',border:'#46978d'},title:'Teilprozess öffnen: '+p.title+'\nRedaktioneller Entwurf, kein E2E-Nachweis'}});
  edges=(f.links||[]).filter(x=>inside.has(x.fromProcess)&&inside.has(x.toProcess)).map((x,i)=>{const parallel=/PARALLEL/i.test(x.relation),optional=/OPTIONAL|POTENTIAL/i.test(x.relation);return{id:'family-link:'+i,from:'part:'+x.fromProcess,to:'part:'+x.toProcess,arrows:parallel?'':'to',dashes:true,width:parallel?2:1.7,color:{color:parallel?'#a47b4a':'#829ca7'},label:parallel?'parallel':optional?'möglicher Übergang':'dokumentarischer Bezug',font:{size:10,color:'#647580',align:'middle'},title:'Redaktionelle Verknüpfung: '+x.relation+'\nNachweis: '+x.proof+'\nKeine automatische Ausführung'}});
  msg.textContent=f.title+' · '+nodes.length+' Teilprozesse · '+edges.length+' dokumentarische Verknüpfungen · keine automatische Prozesskette. Teilprozess antippen.'+(mobile()?' · Zum Verschieben wischen.':'');
 }else if(processMode){
  const p=menuData?.processes?.find(x=>x.processId===S.graphProcessId);
  if(!p){if(network){network.destroy();network=null}canvas.classList.add('hidden');fallback.classList.remove('hidden');fallback.innerHTML='<div class="empty">Bitte zuerst das private Menü-/Prozessregister importieren.</div>';msg.textContent='Keine Prozessdaten geladen.';return}
  const seen=new Set();
  const addNode=(n,nav)=>{if(seen.has(n.id))return;seen.add(n.id);nodes.push(n);navMap.set(n.id,nav)};
  if(S.graphLayout==='branches'){
   // V027: Das Entscheidungsgitter sind fachliche Prüfreferenzen, kein ausführbarer Kontrollfluss.
   const decisionNodes=p.processDepthV026?.decisionNodes||[];
   const filtered=S.graphDecisionId==='all'?decisionNodes:decisionNodes.filter(d=>d.decisionId===S.graphDecisionId);
   if(!filtered.length)msg.textContent='Dieser Teilprozess besitzt noch keine dokumentierten Entscheidungsknoten.';
   const stepMap=new Map(p.steps.map((step,i)=>[step.stepId,{step,i}]));
   const stepNode=id=>{const item=stepMap.get(id);if(!item)return null;const sid='step:'+p.processId+':'+id;addNode({id:sid,label:'Schritt '+(item.i+1)+'\n'+item.step.title,shape:'box',level:0,margin:10,font:{size:12,color:'#174657'},color:{background:'#deecf2',border:'#7297ac'},title:'Dokumentierter Prozessschritt; kein Laufzeitnachweis'},{type:'step',processId:p.processId,stepId:id});return sid};
   // Gemeinsame Prüfachsen als lose Dokumentationsgruppe: kein UND-/ODER-/Control-Flow-Pfeil.
   const groups=new Map();
   for(const d of filtered)if(d.decisionSemanticsV028?.kind==='INDEPENDENT_ASSESSMENT'&&d.decisionSemanticsV028?.independenceGroup){
    const key=d.decisionSemanticsV028.independenceGroup;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(d)
   }
   for(const [key,items] of groups)if(items.length>1){
    const gid='axisgroup:'+p.processId+':'+key;
    addNode({id:gid,label:'PARALLELE PRÜFACHEN\n'+key+'\n'+items.length+' Bedingungen',shape:'box',level:1,margin:12,font:{size:12,color:'#174b69'},color:{background:'#eaf6ff',border:'#76a3bd'},title:'Gemeinsamer Dokumentationsbereich; unabhängige Statusprüfungen, keine Pfad-Auswahl'},{type:'axisgroup',processId:p.processId});
    for(const d of items)edges.push({id:'axisref:'+d.decisionId,from:gid,to:'decision:'+p.processId+':'+d.decisionId,dashes:[3,6],width:1,color:{color:'#7fabc0'},title:'Zusammengehörige unabhängige Prüfachsen; keine Ablaufkante'});
   }
   for(const d of filtered){
    const k=decisionKind(d),kind=d.decisionSemanticsV028?.kind||'UNCLASSIFIED';
    const start=stepNode(d.afterStepId),did='decision:'+p.processId+':'+d.decisionId;
    addNode({id:did,label:k.short+'\n'+d.title,shape:k.shape,level:kind==='INDEPENDENT_ASSESSMENT'?2:1,margin:14,widthConstraint:{maximum:225},font:{size:12,color:k.text},color:{background:k.color,border:k.border},title:esc(k.label+'\n'+d.condition+'\nQuelle: '+(d.sourceRefs||[]).join(', '))},{type:'decision',decisionId:d.decisionId,processId:p.processId});
    if(start)edges.push({id:'anchor:'+d.decisionId,from:start,to:did,dashes:[6,5],color:{color:'#8aa3ae'},width:1.4,title:'Dokumentarische Zuordnung zum Prozessschritt, keine gemessene Programmkante'});
    d.paths.forEach((path,j)=>{
     const pid='path:'+p.processId+':'+d.decisionId+':'+j,stop=path.nextStepId===null;
     const label=kind==='INDEPENDENT_ASSESSMENT'?'Prüfergebnis':kind==='PREREQUISITE_GATE'?'Gate-Ergebnis':kind==='SEQUENTIAL_PRIORITY'?'Prioritätskandidat':'Bedingungsfall';
     addNode({id:pid,label:path.when+'\n'+label+(stop?' · kein Ziel':''),shape:'box',level:3,margin:10,font:{size:11,color:'#334b59'},color:{background:stop?'#fbe9e7':'#eef6f1',border:stop?'#b5746d':'#83b49e'},title:esc(path.result+'\nBeleg: '+(path.evidenceRefs||[]).join(', '))},{type:'path',decisionId:d.decisionId,pathIndex:j,processId:p.processId});
     edges.push({id:'branch:'+d.decisionId+':'+j,from:did,to:pid,arrows:kind==='INDEPENDENT_ASSESSMENT'?'':'to',dashes:kind==='INDEPENDENT_ASSESSMENT'?[5,5]:false,width:1.8,color:{color:kind==='INDEPENDENT_ASSESSMENT'?'#7fabc0':'#628c8b'},title:esc('Dokumentierte '+k.label.toLowerCase()+': '+path.when+' – kein Laufzeitnachweis')});
     if(!stop){const target=stepNode(path.nextStepId);if(target)edges.push({id:'nextref:'+d.decisionId+':'+j,from:pid,to:target,dashes:[3,5],color:{color:'#9aabb3'},width:1.3,title:'Verweis auf dokumentierten Schritt '+path.nextStepId+'; kein bestätigter Laufzeitübergang'})}
    });
   }
   msg.textContent=p.title+' · '+filtered.length+'/'+decisionNodes.length+' Entscheidungen · '+filtered.reduce((n,d)=>n+d.paths.length,0)+' bedingte Prüfpunkte · gestrichelte Kanten sind nur Dokumentationsverweise';
   // Detailkarte erst nach Antippen öffnen, damit auf Mobilgeräten der Graph Platz behält.
  }else p.steps.forEach((step,i)=>{
   const id='step:'+p.processId+':'+step.stepId;
   addNode({id,label:(i+1)+'. '+step.title,shape:'box',level:i*2,color:{background:'#d0f0e9',border:'#21877b'},font:{color:'#163e45',size:14,face:'Arial'},margin:13,title:esc((step.evidenceStrength||'Prüfstatus offen')+'\nNicht Ende-zu-Ende geprüft')},{type:'step',processId:p.processId,stepId:step.stepId});
   if(i>0)edges.push({id:'flow:'+i,from:'step:'+p.processId+':'+p.steps[i-1].stepId,to:id,arrows:'to',width:2.5,color:{color:'#127b84'},title:'Redaktionelle Schrittfolge; keine Laufzeitmessung'});
   if(S.graphShowRefs){
    for(const fid of step.faqRefs||[]){if(!faqMap.has(fid))continue;const ref='faq:'+fid;addNode({id:ref,label:'FAQ: '+fid,shape:'box',level:i*2+1,color:{background:'#dfebfa',border:'#7f9dc0'},font:{size:11,color:'#294057'},margin:8},{type:'faq',faqId:fid});edges.push({id:'faqedge:'+i+':'+fid,from:id,to:ref,dashes:true,arrows:'to',color:{color:'#96adc6'},title:'Dokumentationsverweis, kein automatischer Ablauf'})}
    for(const mid of step.menuActionKeys||[]){const a=menuData?.menus?.find(x=>x.actionKey===mid);if(!a)continue;const ref='menu:'+mid;addNode({id:ref,label:'Menü: '+a.labelStatic,shape:'box',level:i*2+1,color:{background:'#faeddb',border:'#c49a58'},font:{size:11,color:'#624523'},margin:8},{type:'menu',actionKey:mid});edges.push({id:'menuedge:'+i+':'+mid,from:id,to:ref,dashes:true,arrows:'to',color:{color:'#c9ad80'},title:'Statischer Menübezug, keine Browser- oder Rollenfreigabe'})}
   }
  });
  if(S.graphLayout!=='branches')msg.textContent=p.title+' · '+p.steps.length+' Schritte · redaktioneller Ablaufentwurf, nicht Ende-zu-Ende getestet'+(S.graphShowRefs?' · mit Quellverweisen':'')+(mobile()?' · Grafik verschieben / mit zwei Fingern zoomen':'');
 }else{
  const graphFaqs=['current','anchor'].includes(S.graphScope)?[faqMap.get(S.faq)].filter(Boolean):matchedFaqs();
  selectedNodes=S.graphScope==='anchor'?new Set(graphFaqs.map(f=>f.primaryAnchor.entityId)):new Set(graphFaqs.flatMap(f=>[f.primaryAnchor.entityId,...(f.relatedEntities||[]).map(e=>e.entityId)]));
  edges=[...edgeMap.values()].filter(e=>S.graphRelation==='all'||e.relationType===S.graphRelation);
  let visible=new Set(nodeMap.keys());
  if(S.graphScope!=='all'){visible=new Set(selectedNodes);for(const e of edges)if(selectedNodes.has(e.from)||selectedNodes.has(e.to)){visible.add(e.from);visible.add(e.to)}}
  edges=edges.filter(e=>visible.has(e.from)&&visible.has(e.to));
  nodes=[...nodeMap.values()].filter(n=>visible.has(n.id)).map(n=>({id:n.id,label:n.label,title:esc((anns[n.id]?.title||n.label)+'\n'+n.id),shape:'box',borderWidth:selectedNodes.has(n.id)?2:1,font:{color:'#254251',size:12,face:'Arial'},color:{background:graphNodeColor(n,selectedNodes.has(n.id),false),border:selectedNodes.has(n.id)?'#087e86':'#9dbac6',highlight:{background:'#ffdfaa',border:'#e0a34a'}},margin:8}));
  edges=edges.map(e=>({id:e.id,from:e.from,to:e.to,title:esc(e.relationType+': '+(e.label||'')),arrows:'to',dashes:e.relationType==='documents',width:e.relationType==='documents'?1.8:1.1,color:{color:e.relationType==='documents'?'#087e86':'#b6c4cb',opacity:.8}}));
  if(typeGrouping){
   const groupKey=id=>String(nodeMap.get(id)?.meta?.templateRef?.key||'ohne Zuordnung');
   const selected=S.graphGroupPick;
   if(selected){
    const keep=new Set(nodes.filter(n=>groupKey(n.id)===selected).map(n=>n.id));
    nodes=nodes.filter(n=>keep.has(n.id));edges=edges.filter(e=>keep.has(e.from)&&keep.has(e.to));
    msg.textContent='Knotentyp '+selected+' · '+nodes.length+' Objekte · '+edges.length+' interne Beziehungen · externe Verbindungen ausgeblendet';
   }else{
    const allNodes=nodes;const groups=new Map();for(const n of allNodes){const k=groupKey(n.id);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(n)}
    nodes=[...groups].sort((a,b)=>a[0].localeCompare(b[0])).map(([key,contents])=>{
     const id='group:'+key;navMap.set(id,{type:'group',groupKey:key});return {id,label:graphTypeTitle(key)+'\n'+contents.length+' Wissensobjekte',shape:'box',font:{size:13,color:'#173e4b',face:'Arial'},margin:15,color:{background:'#def3ee',border:'#479e95'},title:esc(key+' · Anklicken zum Öffnen der Gruppe')};
    });
    const pairs=new Map();for(const e of edges){const a=groupKey(e.from),b=groupKey(e.to);if(a===b)continue;const k=a+'\u0000'+b;pairs.set(k,(pairs.get(k)||0)+1)}
    edges=[...pairs].map(([k,c],i)=>{const [from,to]=k.split('\u0000');return{id:'groupedge:'+i,from:'group:'+from,to:'group:'+to,arrows:'to',width:1+Math.min(4,Math.log2(c+1)),color:{color:'#a7b9c2',opacity:.65},title:c+' dokumentierte Beziehungen zwischen Knotentypen'}});
    msg.textContent=groups.size+' Knotentyp-Gruppen · '+allNodes.length+' Wissensobjekte · aggregierte Beziehungen · Gruppe anklicken zum Öffnen';
   }
  }else msg.textContent=nodes.length+' Wissensobjekte · '+edges.length+' Beziehungen · '+(S.graphScope==='all'?'Gesamtnetz':'Eingegrenzter Ausschnitt')+' · Dokumentationskanten sind keine Laufzeitaufrufe';
  const groupBack=$('graphGroupBack');if(groupBack)groupBack.hidden=!typeGrouping||!S.graphGroupPick;
 }
 if(network){network.destroy();network=null}fallback.innerHTML='';
 if(S.graphMode==='list'||typeof vis==='undefined'||typeof vis.Network!=='function'){
  canvas.classList.add('hidden');fallback.classList.remove('hidden');$('graphList').textContent='Graph anzeigen';
  fallback.innerHTML='<div class="pad"><b>'+(familyMode?'Teilprozesse':processMode?'Prozessschritte':'Wissensobjekte')+' · '+nodes.length+'</b></div>'+nodes.map(n=>'<button class="result" data-graph-node="'+esc(n.id)+'"><span class="id">'+esc(n.id)+'</span><h4>'+esc(n.label)+'</h4></button>').join('');
  fallback.querySelectorAll('[data-graph-node]').forEach(b=>b.onclick=()=>graphSelectNode(b.dataset.graphNode,navMap));return;
 }
 canvas.classList.remove('hidden');fallback.classList.add('hidden');$('graphList').textContent='Listenansicht';
 const directed=S.graphLayout!=='net',hierarchical=directed?{enabled:true,direction:['lr','branches'].includes(S.graphLayout)?'LR':'UD',sortMethod:'directed',levelSeparation:processMode?205:familyMode?240:165,nodeSpacing:processMode?130:familyMode?125:85,treeSpacing:180,blockShifting:true,edgeMinimization:true}:false;
 const options={autoResize:true,layout:{improvedLayout:!directed,randomSeed:105,hierarchical},physics:directed?{enabled:false}:{enabled:true,solver:'barnesHut',barnesHut:{gravitationalConstant:-2400,centralGravity:.1,springLength:135,springConstant:.018,damping:.35},stabilization:{iterations:170}},interaction:{hover:!mobile(),navigationButtons:!mobile(),keyboard:!mobile()},nodes:{shape:'box'},edges:{smooth:directed?{enabled:true,type:'cubicBezier',forceDirection:['lr','branches'].includes(S.graphLayout)?'horizontal':'vertical',roundness:.24}:{enabled:true,type:'dynamic'}}};
 try{
  network=new vis.Network(canvas,{nodes:new vis.DataSet(nodes),edges:new vis.DataSet(edges)},options);
  let current=network;
  if(!directed)current.once('stabilized',()=>{if(network!==current)return;current.setOptions({physics:{enabled:false}});current.fit({animation:false})});
  else current.once('afterDrawing',()=>{requestAnimationFrame(()=>{if(network!==current)return;if((processMode||familyMode)&&mobile()&&nodes.length){current.focus((S.graphLayout==='branches'&&nodes.find(n=>String(n.id).startsWith('decision:'))?.id)||nodes[0].id,{scale:S.graphLayout==='branches'?.78:.85,animation:false});}else current.fit({animation:false})})});
  current.on('click',p=>{if(p.nodes.length)graphSelectNode(p.nodes[0],navMap);else if(!processMode&&p.edges.length)chooseNode(p.edges[0])});
 }catch(e){console.error('Graph nicht darstellbar',e);S.graphMode='list';renderGraph()}
}
/* V027: Quellgebundene Prüfpfad-Details. Importierte Texte nur textContent, keine Handlerausführung. */
function renderDecisionInspector(info,p){
 const host=$('graphDecisionDetail');if(!host)return;host.replaceChildren();host.classList.remove('hidden');
 const add=(tag,text,cls)=>{const el=document.createElement(tag);if(cls)el.className=cls;el.textContent=String(text??'');host.appendChild(el);return el};
 const decisions=p.processDepthV026?.decisionNodes||[];const d=decisions.find(x=>x.decisionId===info?.decisionId);
 if(!d){add('strong','Entscheidung auswählen, um Bedingung, Folgen und Belege zu sehen.');add('p','Die Grafik zeigt dokumentierte Prüfpfade aus der jeweiligen Fachquelle; sie führt keine ERP-Aktionen aus.','decision-note');return}
 add('strong',d.title,'decision-title');const kind=decisionKind(d);add('p','Art: '+kind.label+' · '+(d.decisionSemanticsV028?.independenceGroup?'Gruppe: '+d.decisionSemanticsV028.independenceGroup:'ohne Gruppenschlüssel'));if(d.decisionSemanticsV028?.notes)add('p','Einordnung: '+d.decisionSemanticsV028.notes,'decision-note');add('p','Bedingung: '+d.condition);add('p','Status: '+d.proofStatus+' · keine End-to-End-Freigabe','decision-note');
 const paths=info?.type==='path'?[d.paths[info.pathIndex]]:d.paths;
 for(const path of paths.filter(Boolean)){
  const item=document.createElement('div');item.className='decision-path';
  const name=document.createElement('b');name.textContent=path.when;item.appendChild(name);
  for(const line of ['Wirkungsklasse: '+path.effectClass,'Ergebnis: '+path.result,'Nächster dokumentierter Bezug: '+(path.nextStepId?'Schritt '+path.nextStepId:'Kein Folgeschritt belegt'),'Quellen: '+(path.evidenceRefs||[]).join(', ')]){let x=document.createElement('p');x.textContent=line;item.appendChild(x)}
  if(path.nextStepId){const b=document.createElement('button');b.type='button';b.className='btn tiny';b.textContent='Schritt '+path.nextStepId+' in Prozessbeschreibung';b.onclick=()=>{chooseProcess(p.processId);requestAnimationFrame(()=>{const target=[...document.querySelectorAll('[data-process-step]')].find(x=>x.dataset.processStep===path.nextStepId);target?.scrollIntoView({block:'center',behavior:'smooth'})})};item.appendChild(b)}
  host.appendChild(item)
 }
 add('p',kind.label==='Unabhängige Prüfachse'?'Die Prüfachse ist unabhängig von anderen Kriterien; ihre Ergebnisse sind keine gegenseitig ausschließenden Gesamtprozesspfade.':'Die Reihenfolge und Freigabebedingungen gelten ausschließlich im dokumentierten Quellkontext.','decision-note');
 add('p','Primärbelege: '+(d.sourceRefs||[]).join(', ')+'. Bei neuer Quellversion erneut prüfen.','decision-note');
 if(mobile())host.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function graphSelectNode(id,navMap){
 const n=navMap.get(id);
 if(n?.type==='group'){S.graphGroupPick=n.groupKey;const b=$('graphGroupBack');if(b)b.hidden=false;renderGraph();return}
 if(n?.type==='axisgroup'){toast('Gruppe unabhängiger Prüfungen – einzelne Prüfachsen auswählen.');return}
 if(n?.type==='decision'||n?.type==='path'){const p=menuData?.processes?.find(x=>x.processId===n.processId);if(p)renderDecisionInspector(n,p);return}
 if(n?.type==='process'){chooseProcess(n.processId);return}
 if(n?.type==='faq'){chooseFaq(n.faqId);return}
 if(n?.type==='menu'){chooseMenu(n.actionKey);return}
 if(n?.type==='step'){
  chooseProcess(n.processId);
  requestAnimationFrame(()=>document.querySelectorAll('[data-process-step]').forEach(el=>{if(el.dataset.processStep===n.stepId)el.scrollIntoView({block:'center',behavior:'smooth'})}));
  return;
 }
 chooseNode(id);
}
function renderFilters(){let box=$('advancedRows');box.innerHTML='';S.advanced.forEach((a,i)=>{let row=document.createElement('div');row.className='filtergroup';row.innerHTML='<div class="row end"><span class="filter-title">Bedingung '+(i+1)+'</span><button class="btn tiny" data-del="'+i+'" type="button">Entfernen</button></div><div class="filteritem"><select data-idx="'+i+'" data-prop="field"><option value="all">Gesamter Inhalt</option><option value="title">Frage</option><option value="id">FAQ-ID</option><option value="user">Erklärung</option><option value="tech">Technik</option><option value="review">Prüfung</option><option value="object">Objekte</option><option value="source">Quellen</option></select><select data-idx="'+i+'" data-prop="not"><option value="0">enthält</option><option value="1">enthält nicht</option></select><button class="btn tiny" disabled>⊙</button><input data-idx="'+i+'" data-prop="value" placeholder="Suchwert" value="'+esc(a.value)+'"></div>';box.appendChild(row);row.querySelector('[data-prop="field"]').value=a.field;row.querySelector('[data-prop="not"]').value=a.not?'1':'0'});box.querySelectorAll('[data-del]').forEach(x=>x.onclick=()=>{S.advanced.splice(+x.dataset.del,1);renderAll()});box.querySelectorAll('[data-prop]').forEach(x=>x.addEventListener(x.tagName==='INPUT'?'input':'change',()=>{let v=S.advanced[+x.dataset.idx];if(x.dataset.prop==='not')v.not=x.value==='1';else v[x.dataset.prop]=x.value;renderAll(false)}));$('advancedJoin').value=S.join;}
function mobileToolbar(){const mid=$('detail');mid.querySelectorAll('.mobile-detailbar').forEach(e=>e.remove());mid.querySelectorAll('.mobile-read-footer').forEach(e=>e.remove());
if(S.view!=='graph'){
 const bar=document.createElement('div');bar.className='mobile-detailbar';
 const back=document.createElement('button');back.className='mobile-back';back.type='button';back.textContent='← Zurück';back.onclick=()=>{S.mobilePanel='list';renderAll();};bar.appendChild(back);
 if(S.view==='faq' || S.view==='quality' || S.view==='sources'){
   const f=faqMap.get(S.faq);const index=matchedFaqs().findIndex(x=>x.faqId===S.faq);const span=document.createElement('span');span.className='mobile-position';span.textContent=index>=0?(index+1)+' / '+matchedFaqs().length:'FAQ';bar.appendChild(span);
 }
 const focus=document.createElement('button');focus.className='mobile-context';focus.type='button';focus.textContent='◎ Graph';focus.onclick=()=>{S.view='graph';S.graphScope='anchor';S.graphGroupPick=null;S.graphFocus=true;S.mobilePanel='detail';renderAll()};bar.appendChild(focus);mid.prepend(bar);
 if(S.view==='faq'){
 const article=mid.querySelector('.article');if(article){const fs=matchedFaqs(),index=fs.findIndex(f=>f.faqId===S.faq);const footer=document.createElement('div');footer.className='mobile-read-footer';
 for(const [label,idx] of [['← Vorherige',index-1],['Nächste →',index+1]]){const btn=document.createElement('button');btn.type='button';btn.textContent=label;btn.disabled=idx<0||idx>=fs.length;btn.onclick=()=>{if(idx>=0&&idx<fs.length){S.faq=fs[idx].faqId;S.tab='simple';S.mobilePanel='detail';renderAll()}};footer.appendChild(btn)}article.appendChild(footer)
 }
 }
 }
}
function mobileLayout(){document.body.dataset.mobilePanel=S.view==='graph'?'detail':S.mobilePanel;}
function renderAll(doFilters=true){if(!bundle)return;if(S.view!=='graph'&&network){network.destroy();network=null;}renderNav();if(S.view==='menus'||S.view==='processes'){renderExtensionView();mobileToolbar();mobileLayout();return;}document.body.classList.remove('ext-view');$('menuFilters').hidden=true;$('faqFilterPanel').hidden=false;renderLeft();renderDetail();renderAside();mobileToolbar();mobileLayout();if(doFilters)renderFilters();$('statusInfo').textContent=`${faqMap.size} FAQs · ${nodeMap.size} Knoten · ${edgeMap.size} Kanten · ${Object.keys(anns).length} Annotationen`;$('statusResult').textContent=S.filtered.length+' Treffer';}
function textDownload(content,name,mime){let blob=new Blob([content],{type:mime||'text/plain;charset=utf-8'}),u=URL.createObjectURL(blob);let a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000)}
function exportReview(){const rows=S.remarks.map(id=>({faqId:id,reviewStatus:'zur Prüfung vorgemerkt',notes:'',sourceBundle:bundle.manifest?.label||'Unbekannt'}));textDownload(JSON.stringify({schema:'pmi.viewer.local-review-tasks.v1',generatedAt:new Date().toISOString(),items:rows},null,2),'PMI_VIEWER_PRUEFPUNKTE.json','application/json;charset=utf-8');toast(rows.length+' Prüfpunkte als separate JSON-Datei exportiert. Working Source unverändert.')}
function exportWorkingSource(){
 const w=bundle.workingSource,info=validateWorkingSource(w);textDownload(JSON.stringify(w,null,2),'VV4_WORKING_SOURCE_'+info.documentKey+'.json','application/json;charset=utf-8');
 toast('VV4 Working Source exportiert: nur Entwurf, kein Editor-Import oder Live-Speichern freigegeben.');
}
function exportIntegrityAudit(){
 const check=validateViewerBundleStrict(bundle);
 const questions=[...faqMap.values()].map(f=>({faqId:f.faqId,primaryEntity:f.primaryAnchor.entityId,relatedEntities:(f.relatedEntities||[]).map(x=>x.entityId),evidenceRefs:f.evidenceRefs||[],quality:qas.get(f.faqId)||null}));
 const result={schema:'pmi.viewer.static-validation.v1',viewer:'V012',createdAt:new Date().toISOString(),status:bundle.manifest?.editorSync?'STATIC_AND_USER_EDITOR_ROUNDTRIP_NO_SQL':'STATIC_ONLY_NO_EDITOR_TEST',workingSource:check,faqCount:questions.length,faq:questions,checks:{VV4_ANNOTATION_WORKING_SOURCE_MARKER:'PASS',NODE_EDGE_REFERENCES:'PASS',FAQ_ANNOTATION_SECTIONS:'PASS',EVIDENCE_REFERENCES:'PASS',EDITOR_IMPORT:bundle.manifest?.editorSync?'USER_COMPLETED_AND_STRUCTURALLY_COMPARED_V010':'NOT_TESTED',SQL_READBACK:'NOT_TESTED',USER_VISUAL_APPROVAL:'NOT_TESTED'}};
 textDownload(JSON.stringify(result,null,2),'PMI_VIEWER_STATIC_AUDIT_V011.json','application/json;charset=utf-8');toast('Statischer Prüfnachweis exportiert; keine Produktivabnahme.');
}
function syncReportMarkup(r,name){
 const label=r.status==='READY'?'Struktur vollständig – zur Übernahme bereit':r.status==='REVIEW_REQUIRED'?'Änderungen gefunden – fachliche Sichtung erforderlich':'Übernahme gesperrt';
 const badges='<div class="sync-metrics"><div><b>'+esc(r.faqCount)+'</b><small>FAQs</small></div><div><b>'+esc(r.anchorsValid)+'/'+esc(r.anchorsChecked)+'</b><small>gültige Anker</small></div><div><b>'+esc(r.countsAfter?.nodes??'?')+'</b><small>Knoten</small></div><div><b>'+esc(r.countsAfter?.edges??'?')+'</b><small>Verbindungen</small></div><div><b>'+esc(r.countsAfter?.annotations??'?')+'</b><small>Annotationen</small></div></div>';
 const item=(list,title,cls)=>list.length?'<section class="sync-group '+cls+'"><h3>'+esc(title)+' ('+list.length+')</h3><ul>'+list.slice(0,35).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+(list.length>35?'<p>Weitere Einträge im JSON-Prüfbericht.</p>':'')+'</section>':'';
 const d=r.differences, changed=d.annotations.fieldsChanged.length+d.nodes.changed.length+d.edges.changed.length;
 return '<p class="sync-file">Datei: '+esc(name)+'</p><div class="sync-state '+(r.status==='BLOCKED'?'sync-blocked':r.status==='READY'?'sync-ready':'sync-review')+'">'+esc(label)+'</div>'+badges+
 '<p>Änderungen: <b>'+changed+'</b> vorhandene Felder/Objekte · <b>'+d.annotations.editorDefaults+'</b> erkannte leere Editor-Standardfelder. Verlorene Herkunftsfelder: <b>'+d.meta.lost.length+'</b> (separat gesichert).</p>'+
 item(r.blockers,'Fehler – Übernahme gesperrt','bad')+item(r.reviewRequired,'Änderungen – manuelle Prüfung','review')+item(r.warnings,'Hinweise','note')+
 (r.anchorsChanged.length?item(r.anchorsChanged,'Geänderte FAQ-Abschnitte','review'):'')+
 '<p class="sync-small">Der Viewer bewahrt FAQ-Index, Qualität und Quellen im lokalen Datenpaket. Die reine VV4-JSON enthält sie weiterhin nicht. Es erfolgt keine SQL- oder PMI-Speicherung.</p>';
}
function syncDialogShow(r,fileName){const el=$('syncDialog');$('syncResult').innerHTML=syncReportMarkup(r,fileName);$('syncApply').disabled=r.status==='BLOCKED';$('syncApproveLabel').textContent=r.status==='REVIEW_REQUIRED'?'Ich habe die Änderungen im Prüfbericht geprüft.':'Ich möchte diese geprüfte Rückexport-Datei übernehmen.';
 $('syncApprove').checked=false;$('syncApply').disabled=true;$('syncImportName').textContent=fileName;el.showModal();}
function beginEditorSync(w,fileName){const r=PMISync.analyze(bundle,w);syncLastReport=r;syncPending=r.status==='BLOCKED'?null:{fileName,source:w,report:r};syncDialogShow(r,fileName);}
function applyEditorSync(){if(!syncPending||!$('syncApprove').checked)return;try{
 const next=PMISync.reconcile(bundle,syncPending.source,syncPending.report);validateViewerBundleStrict(next);
 syncLastAcceptedBundle=JSON.parse(JSON.stringify(bundle));syncLastReport=syncPending.report;prepare(next);void pwaStoreBundle(next);
 $('syncDialog').close();syncPending=null;
 toast('Rückexport übernommen. FAQ-/Quellen-/Qualitätsregister erhalten; Viewer-Paket jetzt exportieren.');
 }catch(e){bundleError('Synchronisierung abgelehnt: '+e.message);$('syncDialog').close();}}
function exportSyncReport(){if(!syncLastReport){toast('Noch keine Synchronisierungsprüfung erfolgt.');return;}
 textDownload(JSON.stringify({...syncLastReport,viewerVersion:'V012',recordedAt:new Date().toISOString(),sourceType:'LOCAL_EDITOR_RETURN_COMPARISON'},null,2),'PMI_V011_EDITOR_SYNC_PRUEFBERICHT.json','application/json;charset=utf-8')}
function exportBackup(){const b=syncLastAcceptedBundle||bundle;textDownload(JSON.stringify(b,null,2),'PMI_V011_BACKUP_VOR_SYNCHRONISIERUNG.json','application/json;charset=utf-8');toast('Lokale Sicherung als vollständiges Viewer-Datenpaket exportiert.')}
/* V023 – lokale Menüpunkte und Teilprozesse. Keine Handler-Ausführung und keine externen Hilfelinks. */
async function pwaReadExtension(){let db=await pwaDb();try{return await new Promise((resolve,reject)=>{let r=db.transaction(PWA_EXT_STORE,'readonly').objectStore(PWA_EXT_STORE).get('active');r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error)})}finally{db.close()}}
async function pwaStoreExtension(next){try{let db=await pwaDb();try{await new Promise((resolve,reject)=>{let t=db.transaction(PWA_EXT_STORE,'readwrite');t.objectStore(PWA_EXT_STORE).put(next,'active');t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error)})}finally{db.close()}}catch(e){console.warn('Menü-/Prozessdaten konnten nicht gespeichert werden',e);toast('Speichern fehlgeschlagen: Bitte Gesamtsicherung exportieren.')}}
async function pwaStorePair(core,ext){try{let db=await pwaDb();try{await new Promise((resolve,reject)=>{let t=db.transaction([PWA_STORE,PWA_EXT_STORE],'readwrite');t.objectStore(PWA_STORE).put(core,'active');t.objectStore(PWA_EXT_STORE).put(ext,'active');t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error)})}finally{db.close()}}catch(e){console.warn('Gesamtdaten konnten nicht gespeichert werden',e);toast('Speichern fehlgeschlagen: Bitte Gesamtsicherung exportieren.')}}
function extensionCompatible(e,b){return !!e&&!!b&&e.sourceArchiveSha256===b.manifest?.sourceArchiveSha256&&e.compatibleDocumentKey===b.faqIndex?.workingSourceDocumentKey;}
function validateExtension(e,b){if(e&&b)validateNetwork(e,b);
 if(!e||e.schema!=='pmi.wissensnavigator.extensions.v1'||!Array.isArray(e.menus)||!Array.isArray(e.processes))throw Error('Ungültiges Menü-/Prozessdaten-Schema.');
 if(!extensionCompatible(e,b))throw Error('Quellversion oder VV4-Dokumentidentität passen nicht zum Viewer-Datenbestand.');
 if(e.menus.length>10000||e.processes.length>2000)throw Error('Register überschreitet die Sicherheitsgrenze.');
 const keys=new Set(),pids=new Set(),faqids=new Set(b.faqIndex.entries.map(x=>x.faqId));
 for(const a of e.menus){if(typeof a.actionKey!=='string'||!a.actionKey||keys.has(a.actionKey)||typeof a.labelStatic!=='string'||!Array.isArray(a.faqLinks)||!Array.isArray(a.processStepRefs))throw Error('Doppelte oder fehlerhafte Menüaktion.');keys.add(a.actionKey);for(const f of a.faqLinks)if(!faqids.has(f))throw Error('Menü verweist auf unbekannte FAQ: '+f)}
 for(const p of e.processes){if(typeof p.processId!=='string'||!p.processId||pids.has(p.processId)||typeof p.title!=='string'||!Array.isArray(p.steps))throw Error('Fehlerhafter Teilprozess.');pids.add(p.processId);const steps=new Set();for(const s of p.steps){if(!s.stepId||steps.has(s.stepId)||!Array.isArray(s.faqRefs)||!Array.isArray(s.menuActionKeys))throw Error('Ungültiger Prozessschritt.');steps.add(s.stepId);for(const f of s.faqRefs)if(!faqids.has(f))throw Error('Prozess enthält unbekannte FAQ: '+f);for(const a of s.menuActionKeys)if(!keys.has(a))throw Error('Prozess enthält unbekannte Menüaktion: '+a)}}
 // V027: vorhandene V023/V025-Register bleiben gültig; optionale V026-Tiefe strikt validieren.
 for(const p of e.processes){const ds=p.processDepthV026?.decisionNodes;if(ds===undefined)continue;
  if(!Array.isArray(ds)||ds.length>100)throw Error('Entscheidungsregister zu groß oder ungültig: '+p.processId);
  const stepIds=new Set(p.steps.map(s=>s.stepId)),dids=new Set();let total=0;
  for(const d of ds){if(typeof d.decisionId!=='string'||!d.decisionId||dids.has(d.decisionId)||typeof d.title!=='string'||typeof d.condition!=='string'||!stepIds.has(d.afterStepId)||!Array.isArray(d.sourceRefs)||!Array.isArray(d.paths)||d.paths.length>12)throw Error('Ungültige Prüfentscheidung: '+(d.decisionId||p.processId));dids.add(d.decisionId);total+=d.paths.length;
   if(d.decisionSemanticsV028!==undefined){const sem=d.decisionSemanticsV028,allowed=['PREREQUISITE_GATE','INDEPENDENT_ASSESSMENT','SEQUENTIAL_CHOICE','SEQUENTIAL_PRIORITY'];if(!sem||!allowed.includes(sem.kind)||!['string','object'].includes(typeof sem.independenceGroup)||(sem.independenceGroup!==null&&typeof sem.independenceGroup!=='string')||typeof sem.independentNotExclusive!=='boolean')throw Error('Ungültige Entscheidungssemantik: '+d.decisionId)}
   for(const x of d.paths){if(typeof x.when!=='string'||typeof x.effectClass!=='string'||typeof x.result!=='string'||!Array.isArray(x.evidenceRefs)||!(x.nextStepId===null||stepIds.has(x.nextStepId)))throw Error('Unbelegter Pfadzielverweis: '+d.decisionId)}
  }
  if(total>500)throw Error('Zu viele Prüfpfade: '+p.processId);
 }
 // V032: optionale redaktionelle Gesamtprozessfamilien mit nur gültigen Teilprozessreferenzen.
 if(e.processFamiliesV030!==undefined){if(!Array.isArray(e.processFamiliesV030)||e.processFamiliesV030.length>100)throw Error('Ungültige Gesamtprozessfamilien.');const famids=new Set();for(const f of e.processFamiliesV030){if(!f||typeof f.processFamilyId!=='string'||!f.processFamilyId||famids.has(f.processFamilyId)||typeof f.title!=='string'||!Array.isArray(f.processRefs)||!Array.isArray(f.links)||f.processRefs.length>100||f.links.length>200)throw Error('Ungültige Gesamtprozessdefinition.');famids.add(f.processFamilyId);const rset=new Set();for(const r of f.processRefs){if(!pids.has(r)||rset.has(r))throw Error('Unbekannter oder doppelter Gesamtprozess-Teilprozess: '+r);rset.add(r)}for(const link of f.links){if(!rset.has(link.fromProcess)||!rset.has(link.toProcess)||typeof link.relation!=='string'||typeof link.proof!=='string')throw Error('Ungültige Gesamtprozess-Verbindung.')}}}
 for(const a of e.menus)for(const ref of a.processStepRefs){if(typeof ref!=='string'||!e.processes.some(p=>p.steps.some(s=>ref===p.processId+'/'+s.stepId)))throw Error('Menü enthält ungültige Prozessreferenz: '+ref)}
 return true;
}
function activateExtension(ext){validateExtension(ext,bundle);menuData=ext;S.menuAction=ext.menus[0]?.actionKey||null;S.processId=ext.processes[0]?.processId||null;S.menuGroup='all';S.processListLevel=processFamilies().length?'families':'parts';S.familyId=processFamilies()[0]?.processFamilyId||null;S.graphFamilyId=S.familyId;const tag=$('sourceTag');if(tag)tag.textContent=(bundle?.manifest?.sourceZip||'lokalem Import')+' · FAQs '+(bundle?.manifest?.knowledgeVersion||'?')+' / Prozesse '+(ext.knowledgeVersion||'?');renderVersionLabels();}
function exportFullBackup(){if(!bundle)return;const b={schema:'pmi.wissensnavigator.full-backup.v023',createdAt:new Date().toISOString(),coreBundle:bundle,extension:menuData};if(!menuData){toast('Keine Menü-/Prozessdaten geladen; nur FAQ-Daten vorhanden.');textDownload(JSON.stringify(bundle,null,2),'PMI_VIEWER_FAQ_BACKUP.json','application/json;charset=utf-8');return}textDownload(JSON.stringify(b,null,2),'PMI_WISSENSNAVIGATOR_GESAMTBACKUP_V027.json','application/json;charset=utf-8');toast('Gesamtsicherung mit FAQs, Graph und Menü-/Prozessregistern exportiert.');}
function chooseMenu(k){if(!menuData?.menus.some(a=>a.actionKey===k))return;S.menuAction=k;S.view='menus';S.mobilePanel='detail';renderAll();}
function chooseProcess(k){if(!menuData?.processes.some(p=>p.processId===k))return;S.processId=k;S.processListLevel='parts';S.view='processes';S.mobilePanel='detail';renderAll();}
function chooseFamily(k){if(!processFamily(k))return;S.familyId=k;S.processListLevel='families';S.view='processes';S.mobilePanel='detail';renderAll();}
function familyMatch(f){return matchQuery([f.processFamilyId,f.title,f.description,...(f.processRefs||[]),...(f.preconditions||[])].join(' '));}
function menuMatch(a){if(S.menuGroup!=='all'&&a.groupStatic!==S.menuGroup)return false;const corpus=[a.actionKey,a.labelStatic,a.groupStatic,a.primaryCallName,a.handlerExpression,a.context?.ruleClass,a.context?.possibleBranchKeys?.join(' '),(a.faqLinks||[]).join(' ')].join(' ');return matchQuery(corpus)}
function processMatch(p){const corpus=[p.processId,p.title,p.trigger,p.scope,JSON.stringify(p.steps?.map(s=>[s.title,s.faqRefs,s.menuActionKeys]))].join(' ');return matchQuery(corpus)}
function wireExtensionLinks(root){root.querySelectorAll('[data-menu]').forEach(x=>x.onclick=()=>chooseMenu(x.dataset.menu));root.querySelectorAll('[data-process]').forEach(x=>x.onclick=()=>chooseProcess(x.dataset.process));root.querySelectorAll('[data-family]').forEach(x=>x.onclick=()=>chooseFamily(x.dataset.family));root.querySelectorAll('[data-family-graph]').forEach(x=>x.onclick=()=>{S.graphKind='family';S.graphFamilyId=x.dataset.familyGraph;S.graphLayout='lr';S.graphMode='visual';S.view='graph';S.mobilePanel='detail';renderAll()});root.querySelectorAll('[data-faq]').forEach(x=>x.onclick=()=>chooseFaq(x.dataset.faq));root.querySelectorAll('[data-graphfaq]').forEach(x=>x.onclick=()=>{const f=faqMap.get(x.dataset.graphfaq);if(!f)return;S.faq=f.faqId;S.view='graph';S.graphKind='knowledge';if(S.graphLayout==='lanes')S.graphLayout='net';S.graphScope='anchor';S.mobilePanel='detail';renderAll()});root.querySelectorAll('[data-process-graph]').forEach(x=>x.onclick=()=>{S.graphKind='process';S.graphProcessId=x.dataset.processGraph;S.graphLayout='lr';S.graphMode='visual';S.view='graph';S.mobilePanel='detail';renderAll()});root.querySelectorAll('[data-decision-graph]').forEach(x=>x.onclick=()=>{S.graphKind='process';S.graphProcessId=x.dataset.processId;S.graphDecisionId=x.dataset.decisionGraph;S.graphLayout='branches';S.graphMode='visual';S.view='graph';S.mobilePanel='detail';renderAll()});}
function extensionFaqButtons(ids){return (ids||[]).filter(id=>faqMap.has(id)).map(id=>'<button type="button" class="ext-ref" data-faq="'+esc(id)+'">'+esc(id)+' · '+esc(faqMap.get(id).question)+'</button>').join('')||'<p class="ext-muted">Noch kein direkt zugeordneter FAQ-Beleg.</p>'}
function renderExtensionView(){
 document.body.classList.add('ext-view');$('faqFilterPanel').hidden=true;$('menuFilters').hidden=S.view!=='menus';const levelHost=$('processLevels');if(levelHost){levelHost.hidden=S.view!=='processes'||!processFamilies().length;levelHost.querySelectorAll('[data-process-level]').forEach(b=>{b.textContent=(b.dataset.processLevel==='families'?'Gesamtprozesse ('+processFamilies().length+')':'Teilprozesse ('+(menuData?.processes?.length||0)+')');b.classList.toggle('active',S.processListLevel===b.dataset.processLevel);b.setAttribute('aria-pressed',String(S.processListLevel===b.dataset.processLevel));b.onclick=()=>{S.processListLevel=b.dataset.processLevel;renderAll()};});}
 const lst=$('resultList'),mid=$('detail'),aside=$('asideBody'),men=S.view==='menus',data=menuData;
 const families=!men&&S.processListLevel==='families'&&processFamilies().length>0;
 $('leftTitle').textContent=men?'Menüpunkte':families?'Gesamtprozesse':'Teilprozesse';$('leftIntro').textContent=men?'Quellcode-Katalog · kein Live-Menü':families?'Übergreifende Prozessfamilien · redaktionell':'Fachlich verknüpfte Ablaufentwürfe';
 lst.replaceChildren();
 if(!data){$('matchCount').textContent='0 Treffer';mid.innerHTML='<div class="empty"><h2>Menü-/Prozessdaten lokal importieren</h2><p>Dieser Bereich benötigt ein privates Menü-/Prozessregister oder ein kompatibles Komplettpaket. Die öffentliche PWA enthält bewusst keine internen Daten.</p><button class="btn primary" id="extQuickImport">Register importieren</button></div>';let btn=$('extQuickImport');btn.onclick=()=>$('fileExtension').click();aside.innerHTML='<div class="aside-card">Interne Wissensdaten werden ausschließlich lokal verarbeitet.</div>';$('statusResult').textContent='Keine Erweiterung';return;}
 if(men){const select=$('menuGroup');const groups=[...new Set(data.menus.map(a=>a.groupStatic||'Ohne Gruppe'))].sort((a,b)=>a.localeCompare(b,'de'));if(select.options.length!==groups.length+1){select.replaceChildren();for(const [v,t] of [['all','Alle Gruppen'],...groups.map(g=>[g,g])]){const opt=document.createElement('option');opt.value=v;opt.textContent=t;select.appendChild(opt)}}select.value=S.menuGroup;if(select.value!==S.menuGroup){S.menuGroup='all';select.value='all'}}
 const list=men?data.menus.filter(menuMatch):families?processFamilies().filter(familyMatch):data.processes.filter(processMatch);S.filtered=list;
 $('matchCount').textContent=list.length+' / '+(men?data.menus.length:families?processFamilies().length:data.processes.length)+' '+(men?'Menüaktionen':families?'Gesamtprozesse':'Teilprozesse');$('statusInfo').textContent=faqMap.size+' FAQs · '+data.menus.length+' Menü-Kandidaten · '+data.processes.length+' Teilprozesse · '+processFamilies().length+' Gesamtprozesse';$('statusResult').textContent=list.length+' Treffer';
 for(const entry of list){const key=men?entry.actionKey:families?entry.processFamilyId:entry.processId,label=men?entry.labelStatic:entry.title,active=men?S.menuAction===key:families?S.familyId===key:S.processId===key;const el=document.createElement('button');el.type='button';el.className='result'+(active?' selected':'');el.innerHTML='<div class="id">'+esc(key)+'</div><h4>'+esc(label)+'</h4><div class="summary">'+esc(men?(entry.groupStatic||'Menüaktion'):families?(entry.description||'Übergreifender Prozess'):(entry.trigger||'Teilprozess-Entwurf'))+'</div><div class="badges"><span class="chip warn">'+(men?'Statisch erfasst':families?'Übergreifend · nicht E2E geprüft':'Nicht End-to-End geprüft')+'</span></div>';el.onclick=()=>men?chooseMenu(key):families?chooseFamily(key):chooseProcess(key);lst.appendChild(el)}
 if(!list.length)lst.innerHTML='<div class="empty">Keine passenden Einträge. Suche oder Gruppe anpassen.</div>';
 if(men){let a=data.menus.find(x=>x.actionKey===S.menuAction);if(!a){a=list[0]||data.menus[0];S.menuAction=a?.actionKey}renderMenuDetail(a,mid,aside)}
 else if(families){let f=processFamily(S.familyId);if(!f){f=list[0]||processFamilies()[0];S.familyId=f?.processFamilyId}renderFamilyDetail(f,mid,aside)}
 else{let p=data.processes.find(x=>x.processId===S.processId);if(!p){p=list[0]||data.processes[0];S.processId=p?.processId}renderProcessDetail(p,mid,aside)}
 wireExtensionLinks(mid);wireExtensionLinks(aside);
}
function renderMenuDetail(a,mid,aside){
 if(!a){mid.innerHTML='<div class="empty">Keine Menüaktion ausgewählt.</div>';aside.replaceChildren();return}
 const context=a.context||{},refs=a.processStepRefs||[],cands=a.implementationCandidates||[];
 mid.innerHTML=detailHead(a.labelStatic,'MENÜAKTION · '+a.actionKey,'Statischer Codebeleg aus '+(menuData?.sourceVersionId||'Quellversion')+' · keine bestätigte Laufzeitsichtbarkeit')+
 '<div class="scroll"><div class="article ext-article"><div class="callout">Im Code vorhanden ≠ tatsächlich angezeigt, ausführbar oder für eine Rolle freigegeben. Der Katalog erfasst noch nicht alle Anwendungen.</div>'+
 '<section><div class="section-kicker">Einordnung</div><p><b>Gruppe:</b> '+esc(a.groupStatic||'–')+' · <b>Seite:</b> '+esc(a.side||'–')+'</p><p><b>Kontextprüfung:</b> '+esc(context.ruleClass||'nicht nachgewiesen')+'</p><p><b>Regelstand:</b> '+esc(context.resolution||'offen')+'</p><p><b>Codebedingung:</b> '+esc(typeof context.declaredVisibleWhen==='string'?context.declaredVisibleWhen:JSON.stringify(context.declaredVisibleWhen??'nicht erfasst'))+'</p><p><b>Nutzer-/Expertenbedingung im Code:</b> '+(context.hasExplicitUserOrExpertPredicate?'vorhanden (nicht live geprüft)':'nicht explizit ermittelt')+'</p>'+(context.possibleBranchKeys?.length?'<p><b>Mögliche Codezweige:</b> '+esc(context.possibleBranchKeys.join(' · '))+'</p>':'<p class="ext-muted">Keine statisch eindeutigen Kontextzweige ermittelt.</p>')+'</section>'+
 '<section><div class="section-kicker">Programmaufruf (nicht ausgeführt)</div><code class="ext-code">'+esc(a.handlerExpression||'Kein direkter Aufruf erfasst')+'</code><p><b>Funktionskandidat:</b> '+esc(a.primaryCallName||'nicht ermittelt')+'</p></section>'+
 '<section><div class="section-kicker">Implementierungsbelege</div>'+(cands.slice(0,8).map(c=>'<div class="ext-proof"><code>'+esc(c.path||'')+(c.line?' : '+esc(c.line):'')+'</code><small>'+esc(c.proofLevel||'statischer Fund')+'</small></div>').join('')||'<p>Keine Implementierungsdeklaration gefunden.</p>')+'</section>'+
 '<section><div class="section-kicker">Verknüpfte FAQs</div>'+extensionFaqButtons(a.faqLinks)+(a.faqLinks?.length?'<button class="ext-ref" data-graphfaq="'+esc(a.faqLinks[0])+'">Graph zur zugeordneten FAQ öffnen</button>':'')+'</section>'+
 '<section><div class="section-kicker">Teilprozesse</div>'+(refs.map(ref=>{const id=ref.split('/')[0];const p=menuData.processes.find(x=>x.processId===id);return p?'<button class="ext-ref" data-process="'+esc(id)+'">'+esc(p.title)+' · Schritt '+esc(ref.split('/')[1]||'')+'</button>':''}).join('')||'<p class="ext-muted">Noch keine Prozessstelle zugeordnet.</p>')+'</section>'+
 '<section><div class="section-kicker">Hilfe / DocWiki</div><div class="callout">Noch keine freigegebene DocWiki-Verknüpfung vorhanden. Lokale FAQs können bereits geöffnet werden; externe Hilfe wird nicht erfunden.</div><button class="btn" id="menuHelp" '+(!(a.faqLinks||[]).length?'disabled':'')+'>Lokale FAQ-Hilfe anzeigen</button></section>'+
 '</div></div>';
 const help=$('menuHelp');if(help)help.onclick=()=>chooseFaq(a.faqLinks[0]);
 aside.innerHTML='<div class="aside-card"><h3>Quellenstand</h3><p><b>'+esc(menuData?.sourceVersionId)+'</b></p><code>'+esc(a.source?.path||'')+':'+esc(a.source?.line||'–')+'</code><p class="ext-muted">SHA-256: <code>'+esc(a.source?.sha256||'–')+'</code></p></div><div class="aside-card"><h3>Prüfgrenzen</h3><p>Rollenberechtigung: offen</p><p>Live-Sichtbarkeit: offen</p><p>Ausführung / Schreibzugriff: nicht getestet</p><p>DocWiki-Freigabe: nicht vorhanden</p></div>';
}
function renderFamilyDetail(f,mid,aside){
 if(!f){mid.innerHTML='<div class="empty">Kein Gesamtprozess vorhanden.</div>';aside.replaceChildren();return}
 const parts=(f.processRefs||[]).map(id=>menuData?.processes?.find(p=>p.processId===id)).filter(Boolean),links=f.links||[];
 mid.innerHTML=detailHead(f.title,'GESAMTPROZESS · '+f.processFamilyId,'Übergreifende Prozessfamilie · redaktionell, nicht End-to-End abgenommen')+
 '<div class="scroll"><div class="article ext-article"><div class="callout">Diese Übersicht verknüpft geprüfte Einzelnachweise zu einem Gesamtbild. Reihenfolge und Verbindungen sind redaktionell, keine automatische Programmausführung oder Produktivfreigabe.</div>'+
 '<section><button type="button" class="ext-ref" data-family-graph="'+esc(f.processFamilyId)+'">◎ Gesamtprozess grafisch öffnen</button></section>'+
 '<section><div class="section-kicker">Zweck und Abgrenzung</div><p>'+esc(f.description||'Nicht beschrieben')+'</p></section>'+
 '<section><div class="section-kicker">Zugehörige Teilprozesse · '+parts.length+'</div><ol class="ext-steps">'+parts.map(p=>'<li><h3>'+esc(p.title)+'</h3><p class="ext-muted">'+esc(p.processId)+'</p><button type="button" class="ext-ref" data-process="'+esc(p.processId)+'">Teilprozess öffnen · '+esc((p.steps||[]).length)+' Schritte</button></li>').join('')+'</ol></section>'+
 '<section><div class="section-kicker">Dokumentierte Übergänge</div>'+(links.map(l=>'<div class="family-connection"><strong>'+esc(menuData.processes.find(p=>p.processId===l.fromProcess)?.title||l.fromProcess)+'</strong> → <strong>'+esc(menuData.processes.find(p=>p.processId===l.toProcess)?.title||l.toProcess)+'</strong><small>'+esc(l.relation)+' · '+esc(l.proof)+'</small></div>').join('')||'<p class="ext-muted">Keine Übergänge nachgewiesen.</p>')+'</section>'+
 '<section><div class="section-kicker">Voraussetzungen</div><ul>'+(f.preconditions||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></section>'+
 '<section><div class="section-kicker">Mögliche Ergebnisse</div><ul>'+(f.deliverables||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></section>'+
 '<section><div class="section-kicker">Offene Abnahmen</div><ul>'+(f.openTests||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></section></div></div>';
 aside.innerHTML='<div class="aside-card"><h3>Gesamtprozess</h3><p>'+parts.length+' Teilprozesse · '+links.length+' dokumentierte Verbindungen</p><p>Quellversion: '+esc(menuData?.sourceVersionId||'offen')+'</p></div><div class="aside-card"><h3>Prüfstatus</h3><span class="chip warn">Nicht End-to-End freigegeben</span><p>Keine automatisierte Durchführung und kein freigegebenes DocWiki-Tutorial.</p></div>';
}
function renderProcessDetail(p,mid,aside){
 if(!p){mid.innerHTML='<div class="empty">Kein Teilprozess ausgewählt.</div>';aside.replaceChildren();return}
 const steps=p.steps||[];
 mid.innerHTML=detailHead(p.title,'TEILPROZESS · '+p.processId,'Quellengebundener Ablaufentwurf · keine End-to-End-Abnahme')+
 '<div class="scroll"><div class="article ext-article"><div class="callout">Die Schritte wurden redaktionell aus PMI und Codebelegen verknüpft. Sie sind kein getestetes Tutorial und lösen keine ERP-Aktion aus.</div>'+
 '<section><div class="section-kicker">Auslöser und Voraussetzungen</div><p><b>Auslöser:</b> '+esc(p.trigger||'nicht erfasst')+'</p><ul>'+(p.preconditions||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></section>'+
 '<section><button class="ext-ref" data-process-graph="'+esc(p.processId)+'">◎ Prozess grafisch anzeigen</button></section>'+
 '<section><div class="section-kicker">Übergeordnete Gesamtprozesse</div>'+(processFamilies().filter(f=>(f.processRefs||[]).includes(p.processId)).map(f=>'<button class="ext-ref" data-family="'+esc(f.processFamilyId)+'">← '+esc(f.title)+'</button>').join('')||'<p class="ext-muted">Noch keinem Gesamtprozess zugeordnet.</p>')+'</section><section><div class="section-kicker">Schrittfolge · '+steps.length+'</div><ol class="ext-steps">'+steps.map(s=>'<li data-process-step="'+esc(s.stepId)+'"><h3>'+esc(s.title)+'</h3><p class="ext-muted">'+esc(s.evidenceStrength||'Belegstatus offen')+'</p><div class="ext-links">'+(s.menuActionKeys||[]).map(k=>{let a=menuData.menus.find(m=>m.actionKey===k);return a?'<button class="ext-ref" data-menu="'+esc(k)+'">Menü: '+esc(a.labelStatic)+'</button>':''}).join('')+extensionFaqButtons(s.faqRefs)+'</div>'+(s.mappingStatusV020?'<p class="ext-muted">'+esc(s.mappingStatusV020)+'</p>':'')+'</li>').join('')+'</ol></section>'+
 '<section><div class="section-kicker">Prüfpfade im Entscheidungsgraphen</div>'+(p.processDepthV026?.decisionNodes?.length?'<p>Redaktionelle Bedingungs- und Zielpfadverweise, keine End-to-End-Ausführung.</p>'+p.processDepthV026.decisionNodes.map(d=>'<button type="button" class="ext-ref" data-decision-graph="'+esc(d.decisionId)+'" data-process-id="'+esc(p.processId)+'">◇ '+esc(d.title)+' · '+d.paths.length+' Varianten</button>').join(''):'<p class="ext-muted">Noch keine einzeln belegten Prüfpfade.</p>')+'</section>'+
 '<section><div class="section-kicker">Entscheidungen und Sonderfälle</div><p><b>Beteiligte Rollen (redaktionell):</b> '+esc((p.roles||[]).join(' · ')||'offen')+'</p><ul>'+(p.decisions||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><p><b>Fehler- und Sonderfälle:</b></p><ul>'+(p.failureScenarios||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></section>'+
 '<section><div class="section-kicker">Ergebnis und Prüfgrenzen</div><p>'+esc(p.result||p.expectedResult||p.outcome||'Ergebnis im Pilot fachlich noch zu verifizieren.')+'</p><p>Produktive Berechtigungs-, Rückmelde- und Schreibtests sind separat erforderlich.</p></section></div></div>';
 let faqCount=[...new Set(steps.flatMap(s=>s.faqRefs||[]))].length,actCount=[...new Set(steps.flatMap(s=>s.menuActionKeys||[]))].length;
 aside.innerHTML='<div class="aside-card"><h3>Teilprozess</h3><p><b>'+steps.length+'</b> dokumentierte Schritte</p><p>'+faqCount+' verknüpfte FAQs · '+actCount+' Menüaktionen</p><p>Quellversion: '+esc(menuData?.sourceVersionId)+'</p></div><div class="aside-card"><h3>Freigabe</h3><span class="chip warn">Redaktioneller Entwurf</span><p>Keine Live-End-to-End-Prüfung und kein freigegebenes Tutorial.</p></div>';
}

function importFile(file){if(!file)return;
 if(file.size>25*1024*1024){bundleError('Datei zu groß: maximal 25 MB JSON.');return}
 const r=new FileReader();r.onerror=()=>bundleError('Datei konnte nicht gelesen werden.');r.onload=()=>{try{
  const b=JSON.parse(r.result);
  if(b?.schema==='pmi.wissensnavigator.full-backup.v023'){
    validateViewerBundleStrict(b.coreBundle);validateExtension(b.extension,b.coreBundle);prepare(b.coreBundle);activateExtension(b.extension);pwaShowWelcome(false);void pwaStorePair(b.coreBundle,b.extension);syncPending=null;renderAll();toast('Wissenspaket mit Menü-/Prozessdaten geladen.');
   }else if(b?.schema==='pmi.wissensnavigator.extensions.v1'){
    if(!bundle)throw Error('Zuerst ein passendes FAQ-Viewer-Datenpaket importieren.');activateExtension(b);void pwaStoreExtension(b);renderAll();toast('Menü- und Prozessregister geladen.');
   }else if(b?.viewerBundleSchema==='pmi.wissensnavigator.bundle.v1'){
   validateViewerBundleStrict(b);prepare(b);pwaShowWelcome(false);void pwaStoreBundle(b);syncPending=null;toast('Vollständiges Viewer-Datenpaket geladen: '+file.name);
  }else if(b?.meta?.workingSource?.schemaVersion==='vv4.annotation-working-source.v1'){
   beginEditorSync(b,file.name);
  }else throw Error('Unbekanntes JSON: benötigt Viewer-Bundle, kompatibles Komplettpaket, Erweiterung oder VV4-Working-Source.');
 }catch(e){bundleError('Import abgelehnt: '+e.message)}};r.readAsText(file,'utf-8')}

function updateNavScroll(){const n=$('mainNavigation');if(!n)return;const back=document.querySelector('.nav-prev'),next=document.querySelector('.nav-next');if(back)back.disabled=n.scrollLeft<=3;if(next)next.disabled=n.scrollLeft+n.clientWidth>=n.scrollWidth-3;}
function wire(){const nav=$('mainNavigation');if(nav){nav.addEventListener('scroll',updateNavScroll,{passive:true});window.addEventListener('resize',updateNavScroll);document.querySelector('.nav-prev')?.addEventListener('click',()=>nav.scrollBy({left:-230,behavior:'smooth'}));document.querySelector('.nav-next')?.addEventListener('click',()=>nav.scrollBy({left:230,behavior:'smooth'}));}document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>chooseView(b.dataset.view));$('query').addEventListener('input',e=>{S.query=e.target.value;renderAll(false)});$('clearQuery').onclick=()=>{S.query='';$('query').value='';renderAll()};$('insertAnd').onclick=()=>{$('query').value+='#';S.query=$('query').value;$('query').focus();renderAll()};$('insertOr').onclick=()=>{$('query').value+='|';S.query=$('query').focus();S.query=$('query').value;renderAll()};for(let key of ['category','proof','scope','sort'])$(key).onchange=e=>{S[key]=e.target.value;renderAll()};$('exact').onchange=e=>{S.exact=e.target.checked;renderAll()};$('advancedJoin').onchange=e=>{S.join=e.target.value;renderAll()};$('addCondition').onclick=()=>{S.advanced.push({field:'all',value:'',not:false,exact:false});renderAll()};$('resetAll').onclick=()=>{S.query='';S.category='all';S.proof='all';S.scope='all';S.advanced=[];S.exact=false;S.join='all';$('query').value='';$('category').value='all';$('proof').value='all';$('scope').value='all';$('exact').checked=false;renderAll()};$('importBtn').onclick=()=>$('fileImport').click();$('syncBtn').onclick=()=>$('syncImport').click();$('fileImport').onchange=e=>{importFile(e.target.files[0]);e.target.value=''};$('syncImport').onchange=e=>{importFile(e.target.files[0]);e.target.value=''};$('syncApprove').onchange=e=>{$('syncApply').disabled=!e.target.checked||!syncPending};$('syncApply').onclick=applyEditorSync;$('syncCancel').onclick=()=>{syncPending=null;$('syncDialog').close()};$('syncExportReport').onclick=exportSyncReport;$('exportSyncAudit').onclick=exportSyncReport;$('exportBackup').onclick=exportBackup;$('exportFullBackup').onclick=exportFullBackup;$('menuGroup').onchange=e=>{S.menuGroup=e.target.value;renderAll();};$('importExtensionBtn').onclick=()=>$('fileExtension').click();$('fileExtension').onchange=e=>{importFile(e.target.files[0]);e.target.value='';};$('exportBundle').onclick=()=>textDownload(JSON.stringify(bundle,null,2),'PMI_VIEWER_DATENPAKET_BACKUP.json','application/json;charset=utf-8');$('exportWorkingSource').onclick=exportWorkingSource;$('exportAudit').onclick=exportIntegrityAudit;$('exportReview').onclick=exportReview;$('printBtn').onclick=()=>window.print();document.querySelectorAll('.utility-menu .top-actions button').forEach(b=>b.addEventListener('click',()=>{document.querySelector('.utility-menu').open=false}));document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelector('.utility-menu').open=false;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();S.mobilePanel='list';S.view='faq';renderAll();$('query').focus();$('query').select()}})}
function setupNetwork(){
 const pane=$('weave'),grid=$('hits'),query=$('seek'),norm=t=>String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim();
 let net,current=null,trail=[];
 const title=k=>net.names[k]||k;
 function row(k){
  if(!Object.hasOwn(net.names,k))return;
  let btn=document.createElement('button');btn.className='hit';btn.dataset.ref=k;
  let sub=document.createElement('small');sub.textContent=k;btn.append(sub,document.createTextNode(title(k)));btn.onclick=()=>focusRef(k);grid.append(btn)
 }
 function results(){
  current=null;trail=[];$('goRef').hidden=true;$('backRef').hidden=true;grid.replaceChildren();
  let q=norm(query.value),hits=new Set();
  if(!q){
    hits.add(net.start);
    for(const k of Object.keys(net.names))if(k.startsWith('Register/'))hits.add(k);
    for(const k of net.related[net.start]||[])if(k.startsWith('FAQ-'))hits.add(k)
  }else{
    let words=q.split(' ');
    for(let [s,v] of Object.entries(net.routes))if(words.every(w=>norm(s).includes(w)))v.forEach(x=>hits.add(x));
    for(let k of Object.keys(net.names)){let n=norm(k+' '+title(k));if(words.every(w=>n.includes(w)))hits.add(k)}
  }
  $('netTitle').textContent=q?hits.size+' Treffer in Titeln und Einstiegen':'Einstiege · '+Object.keys(net.names).length.toLocaleString('de-DE')+' Einträge';
  hits.forEach(row);grid.scrollTop=0
 }
 function focusRef(k,push=true){
  if(!Object.hasOwn(net.related,k))return;
  if(push&&current)trail.push(current);current=k;grid.replaceChildren();
  $('goRef').hidden=['Kategorie','Register','Gruppe'].includes(k.split('/')[0]);$('backRef').hidden=false;
  $('goRef').textContent=k.startsWith('TP-')&&k.includes('/')?'Teilprozess öffnen':'Im Navigator öffnen ↗';
  $('netTitle').textContent=title(k)+' · '+net.related[k].length+' Verbindungen';
  let src=net.menuSource?.[k];
  if(src){let info=document.createElement('p');info.textContent=[src.archive,src.path,src.line?'Zeile '+src.line:''].filter(Boolean).join(' · ');grid.append(info)}
  net.related[k].forEach(row);grid.scrollTop=0
 }
 $('backRef').onclick=()=>trail.length?focusRef(trail.pop(),false):results();
 $('goRef').onclick=()=>{let k=current;pane.close();if(k.startsWith('FAQ-'))chooseFaq(k);else if(k.startsWith('TP-'))chooseProcess(k.split('/')[0]);else if(k.startsWith('GP-'))chooseFamily(k);else if(k.startsWith('Objekt/'))chooseNode(k.slice(7));else chooseMenu(k)};
 query.oninput=results;$('closeNet').onclick=()=>pane.close();$('netHome').onclick=()=>{query.value='';results()};
 $('netOpen').onclick=()=>{
  net=menuData?.knowledgeNetwork;
  if(!net||net.version!==bundle?.manifest?.knowledgeVersion){toast('Bitte ein privates Komplettpaket mit Wissensnetz über „JSON importieren“ laden.');return}
  query.value='';$('netVersion').textContent='Lokal · '+net.version;results();pane.showModal();
  const k=({menus:S.menuAction,processes:S.processListLevel==='parts'?S.processId:S.familyId,faq:S.faq,objects:'Objekt/'+S.node})[S.view];
  if(k&&Object.hasOwn(net.related,k))focusRef(k)
 };
}
function validateNetwork(e,b){
 const net=e.knowledgeNetwork;if(!net)return;
 const valid=k=>typeof k==='string'&&Object.hasOwn(net.names,k)&&Array.isArray(net.related[k]);
 if(net.version!==b.manifest.knowledgeVersion||!net.names||!net.related||!net.routes||!valid(net.start))throw Error('Wissensnetz passt nicht zum Datenstand.');
 const names=Object.keys(net.names);
 if(names.length>100000||names.some(k=>!valid(k)||typeof net.names[k]!=='string'||net.related[k].some(v=>!valid(v)))||Object.values(net.routes).some(a=>!Array.isArray(a)||a.some(v=>!valid(v))))throw Error('Ungültige Verweise im Wissensnetz.');
 const refs=new Map(names.map(k=>[k,new Set(net.related[k])]));
 for(let k of names)for(let v of refs.get(k))if(!refs.get(v).has(k))throw Error('Rückverweis im Wissensnetz fehlt.');
}
setupNetwork();

pwaStart().catch(e=>{console.error(e);$('criticalError').textContent='PWA konnte nicht gestartet werden: '+e.message;$('criticalError').classList.remove('hidden')})
})();

