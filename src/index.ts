// @ts-nocheck
// ORK VAR oda sunucusu. Yalnız mesaj taşır, oyunu bilmez.
import { DurableObject } from "cloudflare:workers";

const KOD = /^[A-HJ-NP-Z2-9]{4}$/;
const EN_COK = 4, BOY = 65536, SANIYEDE = 60, OMUR = 2 * 60 * 60 * 1000;

export class MyDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.hiz = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("p", "q"));
  }
  bagli() {
    return this.ctx.getWebSockets().filter((w) => w.readyState === 1 && w.deserializeAttachment());
  }
  bul(no) {
    return this.bagli().find((w) => w.deserializeAttachment().no === no);
  }
  yolla(w, m) {
    try { w.send(m); } catch (e) {}
  }
  herkese(m, haric) {
    for (const w of this.bagli()) if (w !== haric) this.yolla(w, m);
  }
  async fetch(istek) {
    const q = new URL(istek.url).searchParams, kur = q.get("rol") === "kur";
    const jeton = (q.get("jeton") || "").slice(0, 40), ad = (q.get("ad") || "").slice(0, 20);
    const [bizim, onun] = Object.values(new WebSocketPair());
    const hata = (n) => {
      onun.accept();
      onun.send(JSON.stringify({ s: "hata", n }));
      onun.close(4000, n);
      return new Response(null, { status: 101, webSocket: bizim });
    };
    if (jeton.length < 8) return hata("jeton");
    const yer = (await this.ctx.storage.get("yer")) || {};
    let no = Object.keys(yer).map(Number).find((n) => yer[n] === jeton);
    if (no === undefined) {
      if (kur) {
        if (yer[0]) return hata("kod-dolu");
        no = 0;
      } else {
        if (!yer[0]) return hata("oda-yok");
        for (let n = 1; n < EN_COK; n++) if (!yer[n]) { no = n; break; }
        // yer kalmadiysa kopmus birinin yerini ver
        if (no === undefined) for (let n = 1; n < EN_COK; n++) if (!this.bul(n)) { no = n; break; }
        if (no === undefined) return hata("oda-dolu");
      }
      yer[no] = jeton;
      await this.ctx.storage.put("yer", yer);
    }
    const eski = this.bul(no);
    if (eski) {
      eski.serializeAttachment(null);
      try { eski.close(4001, "baska-baglanti"); } catch (e) {}
    }
    await this.ctx.storage.setAlarm(Date.now() + OMUR);
    this.ctx.acceptWebSocket(onun);
    onun.serializeAttachment({ no, ad });
    const kim = this.bagli().map((w) => w.deserializeAttachment());
    this.yolla(onun, JSON.stringify({ s: "hos", no, kim }));
    this.herkese(JSON.stringify({ s: "geldi", no, ad }), onun);
    return new Response(null, { status: 101, webSocket: bizim });
  }
  // Ev sahibi (0) -> herkes, "@2|..." -> yalnız 2. Diğerleri -> ev sahibi, başına numarası eklenir.
  webSocketMessage(w, m) {
    const k = w.deserializeAttachment();
    if (!k || typeof m !== "string" || m.length > BOY) return;
    const an = Math.floor(Date.now() / 1000), h = this.hiz.get(k.no);
    if (!h || h.an !== an) this.hiz.set(k.no, { an, n: 1 });
    else if (++h.n > SANIYEDE) return;
    if (k.no !== 0) {
      const ev = this.bul(0);
      if (ev) this.yolla(ev, k.no + "|" + m);
    } else if (m[0] === "@") {
      const o = this.bul(+m[1]);
      if (o && o !== w) this.yolla(o, m.slice(3));
    } else this.herkese(m, w);
  }
  async webSocketClose(w, kod) {
    const k = w.deserializeAttachment();
    if (!k) return;
    w.serializeAttachment(null);
    try { w.close(); } catch (e) {}
    this.herkese(JSON.stringify({ s: "gitti", no: k.no }), w);
    // 4100: bilerek ayrildi, yerini birak. Ev sahibi ayrilirsa oda kapanir.
    if (kod !== 4100) return;
    if (k.no === 0) {
      await this.kapat();
    } else {
      const yer = (await this.ctx.storage.get("yer")) || {};
      delete yer[k.no];
      await this.ctx.storage.put("yer", yer);
    }
  }
  async webSocketError(w) {
    await this.webSocketClose(w, 1006);
  }
  async kapat() {
    for (const o of this.bagli()) {
      o.serializeAttachment(null);
      this.yolla(o, JSON.stringify({ s: "kapandi" }));
      try { o.close(4002, "kapandi"); } catch (e) {}
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
  async alarm() {
    if (this.bagli().length) await this.ctx.storage.setAlarm(Date.now() + OMUR);
    else await this.ctx.storage.deleteAll();
  }
}

const SAYFA = `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ork Var sunucusu</title>
<body style="background:#14101c;color:#f3ead6;font:22px Georgia,serif;text-align:center;padding:18vh 20px"><h1 style="color:#e9c46a">ORK VAR</h1><p id="d">Sunucu deneniyor…</p>
<script>
var h='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',k='',i;for(i=0;i<4;i++)k+=h[Math.random()*h.length|0];
var u=location.origin.replace('http','ws')+'/oda?kod='+k,d=document.getElementById('d'),t0,bit=0;
function yaz(s){if(!bit){bit=1;d.textContent=s}}
var a=new WebSocket(u+'&rol=kur&jeton=deneme-ev-'+Math.random()),b;
a.onmessage=function(e){if(e.data.indexOf('"hos"')>0){b=new WebSocket(u+'&rol=gir&jeton=deneme-mi-'+Math.random());b.onmessage=function(e){if(e.data.indexOf('"hos"')>0){t0=Date.now();b.send('merhaba')}else if(e.data==='selam'){yaz('✅ Sunucu hazır. Gecikme: '+(Date.now()-t0)+' ms');a.close(4100)}}}else if(e.data==='1|merhaba')a.send('selam')};
a.onerror=function(){yaz('❌ Bağlanamadı')};setTimeout(function(){yaz('❌ Cevap gelmedi')},9000);
</script></body></html>`;

export default {
  async fetch(istek, env) {
    const u = new URL(istek.url);
    if (u.pathname === "/") return new Response(SAYFA, { headers: { "content-type": "text/html; charset=utf-8" } });
    const kod = u.searchParams.get("kod") || "";
    if (u.pathname !== "/oda" || !KOD.test(kod)) return new Response("yok", { status: 404 });
    if (istek.headers.get("Upgrade") !== "websocket") return new Response("websocket gerekli", { status: 426 });
    return env.MY_DURABLE_OBJECT.get(env.MY_DURABLE_OBJECT.idFromName(kod)).fetch(istek);
  },
}; 
