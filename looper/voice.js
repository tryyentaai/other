// The caddie's mouth and ears. Speaks from a pre-recorded clip pack so it mixes over music. Listens through the native shell when present, else the browser.
const native = globalThis.webkit?.messageHandlers?.looper ?? null;
export const isNative = !!native;
export const canListen = isNative || !!(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export class Caddie {
  constructor(){ this.packs = {}; this.cache = new Map(); this.queue = Promise.resolve(); this.speaking = false; this.gen = 0; this.utt = 0; this.vol = 1; this.voice = 'michael'; this.onheard = this.onmic = () => {}; this.want = false;
    if (native) globalThis.LooperNative = { event: e => this.#native(e) }; }
  unlock(){ // must run inside a tap
    if (native) return; try { if (navigator.audioSession && !this.want) navigator.audioSession.type = 'ambient'; } catch {}
    if (!this.ac) { const A = globalThis.AudioContext || globalThis.webkitAudioContext; if (!A) return; this.ac = new A(); const lim = this.ac.createDynamicsCompressor(); lim.threshold.value = -4; lim.ratio.value = 12; lim.attack.value = .002; lim.release.value = .12; this.out = this.ac.createGain(); this.out.connect(lim).connect(this.ac.destination); }
    if (this.ac.state !== 'running') this.ac.resume().catch(() => {});
  }
  async load(voice = this.voice){
    this.voice = voice; if (native) return true;
    return this.packs[voice] ??= (async () => { const [ix, bin] = await Promise.all([fetch(`voice/${voice}.json`).then(r => { if (!r.ok) throw 0; return r.json(); }), fetch(`voice/${voice}.bin`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); })]); return {ix, bin}; })().catch(() => { delete this.packs[voice]; return null; });
  }
  async #buf(key, voice){ const k = voice + key; if (this.cache.has(k)) return this.cache.get(k); const p = await this.load(voice), e = p?.ix[key]; if (!e) return null; const b = await this.ac.decodeAudioData(p.bin.slice(e[0], e[0] + e[1])); this.cache.set(k, b); if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value); return b; }
  // keys: clip names, numbers are pauses in ms. Resolves when finished.
  say(keys, {interrupt = false} = {}){
    if (interrupt) this.hush(); const g = this.gen;
    const run = () => g !== this.gen ? null : native ? this.#sayNative(keys) : this.#sayWeb(keys, g); this.queue = this.queue.then(run, run); return this.queue;
  }
  async #sayWeb(keys, g){
    if (!this.ac) return; if (this.ac.state !== 'running') await Promise.race([this.ac.resume().catch(() => {}), new Promise(r => setTimeout(r, 400))]);
    if (this.ac.state !== 'running') return; this.out.gain.value = this.vol; const items = []; for (const k of keys) items.push(typeof k === 'number' ? k : await this.#buf(k, this.voice)); if (g !== this.gen) return;
    let t = this.ac.currentTime + .05; this.speaking = true; const u = ++this.utt; this.nodes = [];
    for (const b of items) { if (typeof b === 'number') { t += b / 1000; continue; } if (!b) continue; const n = this.ac.createBufferSource(); n.buffer = b; n.connect(this.out); n.start(t); this.nodes.push(n); t += b.duration + .04; }
    await new Promise(r => { this.stopWait = r; setTimeout(r, Math.max(0, (t - this.ac.currentTime) * 1000)); }); setTimeout(() => { if (u === this.utt) this.speaking = false; }, 250);
  }
  #sayNative(keys){ this.speaking = true; return new Promise(r => { const done = () => { clearTimeout(this.nt); this.speaking = false; r(); }; this.spoken = done; this.nt = setTimeout(done, 12000); native.postMessage({op:'say', keys: keys.map(String), voice: this.voice, volume: this.vol}); }); }
  hush(){ this.gen++; this.nodes?.forEach(n => { try { n.stop(); } catch {} }); this.nodes = []; this.stopWait?.(); this.speaking = false; if (native) { native.postMessage({op:'hush'}); this.spoken?.(); } }

  listen(on, mic = 'airpods'){
    this.want = on; if (native) { native.postMessage({op:'listen', on, mic}); return; }
    const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition; if (!SR) return;
    if (!on) { try { this.rec?.abort(); } catch {} this.rec = null; this.onmic('off'); try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch {} return; }
    if (this.rec) return; try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
    const r = this.rec = new SR(); r.continuous = true; r.interimResults = false; r.lang = 'en-US'; r.maxAlternatives = 3; let t0 = Date.now();
    r.onstart = () => { t0 = Date.now(); this.onmic('on'); }; r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) this.#heard([...e.results[i]].map(a => a.transcript)); };
    r.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { this.want = false; this.rec = null; this.onmic('denied'); } };
    r.onend = () => { if (this.rec !== r) return; if (this.want) setTimeout(() => { if (this.want && this.rec === r) try { r.start(); } catch {} }, Date.now() - t0 < 1500 ? 1500 : 150); };
    try { r.start(); } catch { this.onmic('denied'); }
  }
  #heard(alts){ if (!this.speaking) this.onheard(alts); }
  #native(e){ if (e.type === 'spoken') this.spoken?.(); else if (e.type === 'heard') this.#heard([e.text]); else if (e.type === 'mic') this.onmic(e.state); }
}
