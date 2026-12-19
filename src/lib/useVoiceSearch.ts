import { useCallback, useEffect, useRef, useState } from 'react';
import { readLocal } from './readLocal';

/**
 * Voice search with the browser's own speech recognition (Web Speech API).
 * StockLoop never records, uploads, stores or logs audio: the browser turns the
 * speech into text (Chrome and Edge do this with their online speech service),
 * and only that text is used, exactly like typed text.
 *
 * One tap = one session = at most one search, sent as soon as the speaker stops.
 * Events from a cancelled or older session are ignored.
 */

export type VoiceLang = 'en-IN' | 'te-IN' | 'hi-IN';

export type VoiceError = 'unsupported' | 'insecure' | 'offline' | 'blocked' | 'no-mic' | 'no-speech' | 'language' | 'failed';

export type VoiceState = { kind: 'idle' } | { kind: 'listening'; heard: string; interim: string } | { kind: 'error'; reason: VoiceError };

/** After the last final words, search this soon. */
const SETTLE_MS = 700;
/** Only a quantity so far ("8 packs of ..."): wait a little longer for the item. */
const SETTLE_INCOMPLETE_MS = 2200;
/** Stop listening this long after the last words... */
const MAX_LISTEN_MS = 15000;
/** ...and never more than this long after the tap (steady noise keeps "hearing" words). */
const HARD_LIMIT_MS = 30000;

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function recognitionClass(): (new () => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Can this browser do voice search at all (before any tap)? */
export function voiceAvailability(): 'ok' | 'unsupported' | 'insecure' {
  if (!recognitionClass()) return 'unsupported';
  if (!window.isSecureContext) return 'insecure';
  return 'ok';
}

/**
 * Final pieces, joined. Android Chrome sometimes repeats earlier words in each
 * new final piece ("8 packs", "8 packs of takeaway boxes"); keep the longest.
 */
export function joinFinals(pieces: string[]): string {
  const out: string[] = [];
  for (const raw of pieces) {
    const p = raw.trim();
    if (!p) continue;
    const prev = out[out.length - 1];
    if (prev && (p === prev || p.toLowerCase().startsWith(prev.toLowerCase()))) out[out.length - 1] = p;
    else if (prev && prev.toLowerCase().startsWith(p.toLowerCase())) continue;
    else out.push(p);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

export function useVoiceSearch(onSend: (text: string) => void) {
  const [state, setState] = useState<VoiceState>({ kind: 'idle' });
  const session = useRef(0);
  const rec = useRef<Recognition | null>(null);
  const doneNow = useRef<(() => void) | null>(null);
  const timers = useRef<number[]>([]);
  const send = useRef(onSend);
  send.current = onSend;

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  /** Stop everything; late events from this session are ignored from now on. */
  const cancel = useCallback(() => {
    session.current += 1;
    clearTimers();
    doneNow.current = null;
    const r = rec.current;
    rec.current = null;
    if (r) {
      r.onresult = r.onerror = r.onend = null;
      try {
        r.abort();
      } catch {
        /* already stopped */
      }
    }
    setState({ kind: 'idle' });
  }, []);

  const start = useCallback(
    (lang: VoiceLang) => {
      if (rec.current) return; // already listening: a quick second tap does nothing
      cancel();
      const Cls = recognitionClass();
      if (!Cls) return setState({ kind: 'error', reason: 'unsupported' });
      if (!window.isSecureContext) return setState({ kind: 'error', reason: 'insecure' });
      if (navigator.onLine === false) return setState({ kind: 'error', reason: 'offline' });

      const id = ++session.current;
      const r = new Cls();
      rec.current = r;
      r.lang = lang;
      r.continuous = true; // keeps listening through a short pause after the quantity
      r.interimResults = true;
      r.maxAlternatives = 1;
      let heard = '';
      let interim = '';
      let finished = false;
      const startedAt = Date.now();
      const limit = () => Math.max(0, Math.min(MAX_LISTEN_MS, startedAt + HARD_LIMIT_MS - Date.now()));

      const end = () => {
        finished = true;
        clearTimers();
        doneNow.current = null;
        rec.current = null;
        r.onresult = r.onerror = r.onend = null;
      };
      /** End the session; search `text` (once) if there is any, else offer Try again. */
      const finish = (text: string) => {
        if (id !== session.current || finished) return;
        end();
        try {
          r.stop();
        } catch {
          /* already stopped */
        }
        const words = text.trim();
        if (!words) return setState({ kind: 'error', reason: 'no-speech' });
        setState({ kind: 'idle' });
        send.current(words);
      };
      const fail = (reason: VoiceError) => {
        if (id !== session.current || finished) return;
        end();
        try {
          r.abort();
        } catch {
          /* already stopped */
        }
        setState({ kind: 'error', reason });
      };
      /** Ask the browser to stop; if it never says it ended, end it ourselves. */
      const stopNow = () => {
        try {
          r.stop();
        } catch {
          /* already stopped */
        }
        later(() => finish(heard), 2500);
      };
      // "Done": search what is on screen now, including words not yet final.
      doneNow.current = () => finish(joinFinals([heard, interim]));

      r.onresult = (e) => {
        if (id !== session.current || finished) return;
        const finals: string[] = [];
        let open = '';
        for (let i = 0; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) finals.push(res[0].transcript);
          else open += ' ' + res[0].transcript;
        }
        heard = joinFinals(finals);
        interim = open.trim();
        setState({ kind: 'listening', heard, interim });
        clearTimers();
        later(stopNow, limit());
        if (heard && !interim) {
          // Speaker stopped: search now, or a little later if only a quantity was said.
          later(() => finish(heard), readLocal(heard).query ? SETTLE_MS : SETTLE_INCOMPLETE_MS);
        }
      };
      r.onerror = (e) => {
        if (id !== session.current || finished) return;
        const reason: VoiceError =
          e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'blocked'
          : e.error === 'audio-capture' ? 'no-mic'
          : e.error === 'no-speech' || e.error === 'aborted' ? 'no-speech'
          : e.error === 'network' ? 'offline'
          : e.error === 'language-not-supported' ? 'language'
          : 'failed';
        // Words already final are not lost if the mic stops on a pause or a dropped connection.
        if (heard && (reason === 'no-speech' || reason === 'offline')) return finish(heard);
        fail(reason);
      };
      // The browser stopped. Only final words are searched: nothing final, nothing sent.
      r.onend = () => finish(heard);

      setState({ kind: 'listening', heard: '', interim: '' });
      later(stopNow, limit());
      try {
        r.start();
      } catch {
        fail('failed');
      }
    },
    [cancel],
  );

  const done = useCallback(() => doneNow.current?.(), []);

  // Leaving the tab cancels listening; so does closing the panel.
  useEffect(() => {
    const onHide = () => document.hidden && cancel();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      cancel();
    };
  }, [cancel]);

  return { state, start, cancel, done };
}
