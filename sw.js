// Service worker de la version web: el juego esta publicado cifrado (carpeta d) y aqui se descifra al vuelo con la clave que puso el jugador.
// Todo lo que cuelga de ./juego/ sale de aqui; en el servidor esa carpeta no existe. Los archivos se guardan en el navegador: solo se bajan una vez.
const RAIZ = new URL('./', self.location).pathname, J = RAIZ + 'juego/', CACHE = 'jg-datos';
let indice = null, llave = null, mano = null, cargando = null, motivo = '';   // mano: la clave que da la pagina de entrada directamente
// Safari (iPad, iPhone) puede no dejar leer aqui una CryptoKey guardada o enviada por la pagina: por eso la clave viaja en bytes y se importa aqui. Se busca en tres sitios.
const importar = v => (!v || v instanceof CryptoKey ? v : crypto.subtle.importKey('raw', v, { name: 'AES-GCM' }, false, ['decrypt']));
const leerCopia = async () => { const r = await (await caches.open('jg-llave')).match(RAIZ + '_llave'); return r ? r.arrayBuffer() : null; };
const db = () => new Promise((ok, no) => { const r = indexedDB.open('jg-web', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const leerLlave = async () => { const d = await db(); return new Promise((ok, no) => { const r = d.transaction('k').objectStore('k').get('llave'); r.onsuccess = () => { d.close(); ok(r.result || null); }; r.onerror = () => no(r.error); }); };
const abrir = async (k, buf) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, k, buf.slice(12));
const bajar = async (url, intentos = 3) => { for (let i = 1; ; i++) try { const r = await fetch(url); if (r.ok) return r; if (r.status === 404 || i === intentos) throw Error(url + ' ' + r.status); } catch (e) { if (i === intentos) throw e; await new Promise(z => setTimeout(z, 600 * i)); } };

const cargarIndice = nuevo => (indice && !nuevo ? Promise.resolve(indice) : cargando ||= leerIndice().finally(() => { cargando = null; }));
async function leerIndice() {
  const c = await caches.open(CACHE), u = RAIZ + 'indice.bin'; let r = null, fresco = false;
  try { r = await fetch(u, { cache: 'no-cache' }); if (r.ok) fresco = true; else r = null; } catch (e) { }
  if (!r) r = await c.match(u); if (!r) throw Error('sin indice');
  const buf = await r.arrayBuffer(), por = []; let m = null;
  for (const [n, f] of [['mano', () => mano], ['base', leerLlave], ['copia', leerCopia]]) try { const k = await importar(await f()); if (!k) { por.push(n + ' no'); continue; } m = JSON.parse(new TextDecoder().decode(await abrir(k, buf))); llave = k; break; } catch (e) { por.push(n + ' ' + e.name); }
  if (!m) { motivo = por.join(', '); return indice = null; }
  if (fresco) { await c.put(u, new Response(buf)).catch(() => { }); const vivos = new Set(Object.values(m).map(x => RAIZ + 'd/' + x[0])); for (const q of await c.keys()) { const p = new URL(q.url).pathname; if (p !== u && !vivos.has(p)) await c.delete(q); } }
  return indice = m;
}
async function servir(rel, nav) {
  const m = await cargarIndice(nav); if (!m) return nav ? Response.redirect(RAIZ, 302) : new Response('sin clave: ' + motivo, { status: 503 });
  const e = m[rel || 'index.html']; if (!e) return new Response('no', { status: 404 });
  const u = RAIZ + 'd/' + e[0], c = await caches.open(CACHE); let r = await c.match(u);
  if (!r) { r = await bajar(u); const copia = r.clone(); c.put(u, copia).catch(() => { }); }
  const claro = await abrir(llave, await r.arrayBuffer()), h = { 'Content-Type': e[1], 'Cache-Control': 'no-store' };
  return new Response(e[2] ? new Blob([claro]).stream().pipeThrough(new DecompressionStream('gzip')) : claro, { headers: h });
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => { if (e.data === 'olvida') { indice = llave = null; } else if (e.data?.llave) { mano = e.data.llave; indice = null; } if (e.ports[0]) e.ports[0].postMessage({ v: 2 }); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin || !u.pathname.startsWith(J) || e.request.method !== 'GET') return;
  e.respondWith(servir(decodeURIComponent(u.pathname.slice(J.length)), e.request.mode === 'navigate').catch(x => new Response('Error: ' + x.message, { status: 503 })));
});
