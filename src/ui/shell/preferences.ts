import type { RenderSettings } from '../../core/api';
import { seasonOf } from '../../core/util';
import { h } from '../dom';
import type { BattleCue } from './battle-report';
import type { Hud } from './env';

interface Preferences extends RenderSettings {
  performance: boolean;
  sound: boolean;
  music: boolean;
}

const STORE = 'worldstruct.presentation.v1';

export function readPreferences(): Preferences {
  const prefs: Preferences = {
    quality: 'balanced', labels: true, shadows: true, motion: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    performance: false, sound: false, music: false,
  };
  try {
    const stored = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    if (['fast', 'balanced', 'fine'].includes(stored.quality)) prefs.quality = stored.quality;
    for (const k of ['motion', 'labels', 'shadows', 'performance', 'sound', 'music'] as const) {
      if (typeof stored[k] === 'boolean') prefs[k] = stored[k];
    }
  } catch { /* A blocked storage API shouldn't prevent play. */ }
  return prefs;
}

export interface Presentation {
  settings(body: HTMLElement): void;
  labels(visible: boolean): void;
  battleCue(cue: BattleCue): void;
  tick(): void;
}

export function setupPresentation(hud: Hud): Presentation {
  const prefs = readPreferences();
  let audio: AudioContext | null = null;
  let nextNote = 0, noteIdx = 0, lastEffect = -1;
  let lastCue = -1;
  let showLabels = true;
  function apply(): void {
    hud.renderer.configure({ ...prefs, labels: prefs.labels && showLabels });
    hud.root.classList.toggle('with-performance', prefs.performance);
    hud.root.classList.toggle('reduced-motion', !prefs.motion);
  }
  function change(): void {
    apply();
    try { localStorage.setItem(STORE, JSON.stringify(prefs)); } catch { /* session only */ }
  }
  // Only start audio after a player gesture, including when a previous session opted in.
  function unlock(): void {
    if ((!prefs.sound && !prefs.music) || !window.AudioContext) return;
    if (!audio) audio = new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
  }
  function bell(freq: number, volume: number, duration: number, delay = 0,
    wave: OscillatorType = 'sine', end = freq): void {
    if (!audio || audio.state !== 'running' || document.hidden) return;
    const osc = audio.createOscillator(), envelope = audio.createGain();
    const start = audio.currentTime + delay;
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, start);
    if (end !== freq) osc.frequency.exponentialRampToValueAtTime(end, start + duration * 0.75);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(volume, start + (end === freq ? Math.min(0.035, duration / 5) : 0.004));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(envelope).connect(audio.destination);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  }
  hud.listen(window, 'pointerdown', unlock, true);
  hud.listen(window, 'keydown', unlock, true);
  hud.listen(hud.root, 'click', (e: MouseEvent) => {
    if (prefs.sound && (e.target as Element)?.closest('button')) bell(620, 0.035, 0.105);
  });
  hud.onDispose(hud.ctx.events.on('effect', e => {
    if (!prefs.sound || !audio || document.hidden || audio.currentTime < lastEffect + 0.28) return;
    const note = e.kind === 'founding' || e.kind === 'levelup' ? 523.25 : e.kind === 'terraform' ? 329.63 : 220;
    if (!hud.renderer.tileToScreen(e.x, e.y)) return;
    lastEffect = audio.currentTime;
    bell(note, 0.055, 0.43);
    bell(note * 1.5, 0.028, 0.48, 0.07);
  }));
  hud.listen(document, 'visibilitychange', () => {
    if (document.hidden && audio) void audio.suspend().catch(() => {});
    else if (audio) unlock();
  });
  hud.onDispose(() => { if (audio) void audio.close().catch(() => {}); });
  apply();
  return {
    labels(visible) { showLabels = visible; apply(); },
    battleCue(cue) {
      if (!prefs.sound || !audio || audio.state !== 'running' || document.hidden) return;
      // Low, short percussion under the report. A single signal per change,
      // even when several regiments act on the same frame during fast playback.
      if (cue !== 'draw' && cue !== 'victory' && audio.currentTime - lastCue < 0.36) return;
      lastCue = audio.currentTime;
      if (cue === 'contact' || cue === 'clash' || cue === 'charge') {
        const beats = cue === 'contact' ? 1 : cue === 'clash' ? 2 : 3;
        for (let i = 0; i < beats; i++) bell(i ? 154 : 183, 0.082 - i * 0.014, 0.21, i * 0.105, 'triangle', 56);
        if (cue === 'clash') bell(987.77, 0.018, 0.32, 0.1);
      } else {
        const notes = cue === 'victory' ? [293.66, 369.99, 440, 587.33]
          : cue === 'rally' ? [246.94, 369.99] : cue === 'retreat' ? [220, 164.81] : [220, 220];
        notes.forEach((hz, i) => bell(hz, 0.045, 0.46, i * 0.125, 'triangle'));
      }
    },
    tick() {
      if (!prefs.music || !audio || audio.state !== 'running' || document.hidden || audio.currentTime < nextNote) return;
      // A sparse four-bar phrase. Each season changes the tonal centre.
      const root = [196, 220, 174.61, 164.81][seasonOf(hud.world.tick)];
      const steps = [0, 7, 12, 14, 9, 7, 4, 7, 2, 9, 14, 12, 7, 4, 2, 7];
      const i = noteIdx++ % steps.length;
      const freq = root * 2 ** (steps[i] / 12);
      if (i % 4 === 0) bell(root * [0.5, 2 / 3, 3 / 4, 2 / 3][i / 4], 0.045, 5.8);
      bell(freq, 0.031, 2.8);
      bell(freq * 2, 0.011, 1.15, 0.012);
      nextNote = audio.currentTime + (i % 4 === 3 ? 2.3 : i % 2 ? 0.65 : 1.07);
    },
    settings(body) {
      const choices = h('div', { class: 'ws-quality' });
      for (const [value, name] of [['fast', 'Performance'], ['balanced', 'Balanced'], ['fine', 'Fine detail']] as const) {
        const b = h('button', { class: 'ws-btn', text: name, dataset: { quality: value } });
        b.addEventListener('click', () => { prefs.quality = value; change(); update(); });
        choices.append(b);
      }
      const note = h('p', { class: 'ws-dim' });
      body.append(h('div', { class: 'ws-label ws-gold', text: 'Graphics' }), choices, note);
      const toggle = (key: Exclude<keyof Preferences, 'quality'>, title: string, detail: string): HTMLInputElement => {
        const check = h('input', { attrs: { type: 'checkbox', 'aria-label': title } });
        check.checked = prefs[key];
        check.addEventListener('change', () => {
          prefs[key] = check.checked;
          if (key === 'sound' || key === 'music') unlock();
          change();
          if (key === 'sound' && prefs.sound) bell(494, 0.055, 0.45);
          if (audio && !prefs.sound && !prefs.music) void audio.suspend().catch(() => {});
        });
        body.append(h('label', { class: 'ws-check ws-option' }, check, h('span', null, h('b', { text: title }), h('small', { text: detail }))));
        return check;
      };
      const shadows = toggle('shadows', 'Contact shadows', 'Buildings, trees and cliffs cast short shadows.');
      toggle('labels', 'Map labels', 'Show settlement, realm and battle names.');
      toggle('motion', 'Extra motion', 'Camera easing, flashes, water, village life and seasonal colour.');
      toggle('performance', 'Performance counter', 'Show frame rate and simulated days per second.');
      body.append(h('div', { class: 'ws-divider' }), h('div', { class: 'ws-label ws-gold', text: 'Audio' }));
      toggle('sound', 'Sound effects', 'Quiet tones for controls, events and watched battles.');
      toggle('music', 'Seasonal music', 'A changing melody that follows the world calendar.');
      function update(): void {
        for (const b of choices.querySelectorAll('button')) {
          const active = b.dataset.quality === prefs.quality;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        }
        shadows.disabled = prefs.quality === 'fast';
        note.textContent = {
          fast: 'Larger pixels, no moving villagers or contact shadows. Best for slower devices.',
          balanced: 'Crisp pixel art and village detail at a moderate resolution.',
          fine: 'Sharper models and small details. Uses more graphics power.',
        }[prefs.quality];
      }
      update();
    },
  };
}
