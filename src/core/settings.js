// Quality tier and saved options. ?q=low|medium|high in a test page's URL forces a tier.
const touch = matchMedia('(pointer: coarse)').matches;
const forced = new URLSearchParams(location.search).get('q');
const store = { get: k => { try { return JSON.parse(localStorage.getItem('devgarh.' + k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem('devgarh.' + k) : localStorage.setItem('devgarh.' + k, JSON.stringify(v)); } catch {} } };
const tiers = {
  low:    { tier: 'low',    pixelRatio: 0.8, shadowSize: 512,  dust: 120, rain: false, post: 'lite', drawDist: 22 },
  medium: { tier: 'medium', pixelRatio: 1.1, shadowSize: 1024, dust: 260, rain: true,  post: 'lite', drawDist: 30 },
  high:   { tier: 'high',   pixelRatio: 1.5, shadowSize: 2048, dust: 500, rain: true,  post: 'full', drawDist: 45 },
};
export const isTouch = touch;
export const options = { sensitivity: 1, volume: 0.9, brightness: 1, quality: touch ? 'medium' : 'high', subtitles: true, reduceShake: matchMedia('(prefers-reduced-motion: reduce)').matches, ...store.get('options') };
export const saveOptions = () => store.set('options', options);
export const quality = { ...tiers[forced in tiers ? forced : options.quality] ?? tiers.medium };
export const setQuality = t => { Object.assign(quality, tiers[t] ?? tiers.medium); options.quality = quality.tier; saveOptions(); };
export { store };
