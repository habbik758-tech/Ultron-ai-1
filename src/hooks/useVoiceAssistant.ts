import { useCallback, useEffect, useRef, useState } from 'react';
import type { Language, UltronVoiceName, VoiceEngine } from '../types';
import { extractWakeWordCommand } from '../utils/ultronLogic';
import { cleanTextForSpeech, splitSpeechChunks } from '../utils/ultronVoiceFx';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function isAndroidMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

function getLangCode(language: Language): string {
  if (language === 'Hindi') return 'hi-IN';
  if (language === 'Hinglish') return 'en-IN';
  return 'en-US';
}

function detectChunkLang(chunkText: string, defaultLanguage: Language): string {
  // Devanagari script must always use hi-IN so words are not spelled or butchered by an English voice
  if (/[\u0900-\u097f]/.test(chunkText)) return 'hi-IN';
  if (defaultLanguage === 'Hindi') return 'hi-IN';
  if (defaultLanguage === 'Hinglish') return 'en-IN';
  return 'en-US';
}

function scoreSpeechVoice(voice: SpeechSynthesisVoice, targetLocale: string): number {
  const lang = voice.lang.toLowerCase();
  const target = targetLocale.toLowerCase();
  const prefix = target.split('-')[0];
  const name = voice.name.toLowerCase();

  if (!lang.startsWith(prefix)) return -1000;

  let score = 0;
  // Locale match
  if (lang === target) score += 60;
  else if (prefix === 'en' && lang === 'en-in') score += 45;
  else score += 20;

  // Strongly prefer natural / neural / cloud voices over robotic offline compact voices
  if (/natural|neural|wavenet|online|premium|enhanced|studio/i.test(name)) score += 90;
  if (/google/i.test(name)) score += 65;
  if (/microsoft/i.test(name) && /online|natural/i.test(name)) score += 50;
  if (/rishi|lekha|veena|saman|daniel|samantha|arjun|priya|aditi/i.test(name)) score += 25;
  if (!voice.localService) score += 25;

  // Penalize classic robotic synthesizers
  if (/espeak|festival|eloquence|pico|compact|rhvoice|flite/i.test(name)) score -= 120;
  return score;
}

function pickBestSpeechVoice(language: Language, chunkText = ''): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const target = detectChunkLang(chunkText, language);
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -999;

  for (const v of voices) {
    const s = scoreSpeechVoice(v, target);
    if (s > bestScore) {
      bestScore = s;
      best = v;
    }
  }
  return bestScore > -500 ? best : null;
}

interface UseVoiceAssistantOptions {
  language: Language;
  wakeWord: string;
  voiceEngine?: VoiceEngine;
  ultronVoice?: UltronVoiceName;
  ultronFx?: number;
  rate?: number;
  onFinalTranscript: (text: string) => void;
  onSpeakEnd?: () => void;
}

export function useVoiceAssistant({
  language,
  wakeWord,
  voiceEngine = 'ultron',
  ultronVoice = 'Charon',
  ultronFx = 0,
  rate = 1.0,
  onFinalTranscript,
  onSpeakEnd,
}: UseVoiceAssistantOptions) {
  const [supported] = useState(() => Boolean(getSpeechCtor()));
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSynthLoading, setIsSynthLoading] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const meterPulseTimerRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const browserStartTimerRef = useRef<number | null>(null);
  const browserWatchdogRef = useRef<number | null>(null);
  const noSpeechRetriesRef = useRef(0);
  const autoRestartRef = useRef(false);

  const onFinalRef = useRef(onFinalTranscript);
  const onSpeakEndRef = useRef(onSpeakEnd);
  const wakeWordRef = useRef(wakeWord);
  const wakeModeRef = useRef(false);
  const speakSessionRef = useRef(0);

  onFinalRef.current = onFinalTranscript;
  onSpeakEndRef.current = onSpeakEnd;
  wakeWordRef.current = wakeWord;

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (meterPulseTimerRef.current !== null) {
      window.clearInterval(meterPulseTimerRef.current);
      meterPulseTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startMeter = useCallback(async () => {
    // On Android Chrome, opening a competing getUserMedia stream alongside SpeechRecognition
    // triggers OS audio-focus switching that causes choppy mic capture and ducked/cut speaker audio.
    if (isAndroidMobile()) {
      if (meterPulseTimerRef.current !== null) window.clearInterval(meterPulseTimerRef.current);
      let phase = 0;
      meterPulseTimerRef.current = window.setInterval(() => {
        phase += 0.35;
        setAudioLevel(0.18 + Math.abs(Math.sin(phase)) * 0.28);
      }, 90);
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setAudioLevel(Math.min(1, avg / 90));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // SpeechRecognition can still run without visual meter
    }
  }, []);

  const stopListening = useCallback(() => {
    wakeModeRef.current = false;
    autoRestartRef.current = false;
    noSpeechRetriesRef.current = 0;
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    stopMeter();
    setIsListening(false);
    setInterimText('');
  }, [stopMeter]);

  const startListening = useCallback(
    (wakeMode = false, retryOnSilence = false) => {
      const Ctor = getSpeechCtor();
      if (!Ctor) {
        setVoiceError(
          'Voice recognition is not supported in this browser. Chrome on Android works best.'
        );
        return;
      }
      setVoiceError(null);
      if (recognitionRef.current) {
        stopListening();
      }
      wakeModeRef.current = wakeMode;
      autoRestartRef.current = retryOnSilence;
      noSpeechRetriesRef.current = 0;

      const rec = new Ctor();
      rec.continuous = wakeMode;
      rec.interimResults = true;
      rec.lang = getLangCode(language);

      rec.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) {
            finalChunk += text + ' ';
          } else {
            interim += text;
          }
        }
        if (interim.trim()) {
          noSpeechRetriesRef.current = 0;
          setInterimText(interim.trim());
        }

        const finalized = finalChunk.trim();
        if (finalized) {
          noSpeechRetriesRef.current = 0;
          setInterimText('');
          if (wakeModeRef.current) {
            const parsed = extractWakeWordCommand(finalized, wakeWordRef.current);
            if (parsed.matched && parsed.command) {
              onFinalRef.current(parsed.command);
            }
          } else {
            // Pause mic cleanly while Ultron thinks and speaks to avoid echo feedback
            const current = recognitionRef.current;
            recognitionRef.current = null;
            autoRestartRef.current = false;
            try {
              current?.stop();
            } catch {
              // ignore
            }
            stopMeter();
            setIsListening(false);
            onFinalRef.current(finalized);
          }
        }
      };

      rec.onerror = (ev) => {
        const code = ev.error ?? 'unknown';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          autoRestartRef.current = false;
          setVoiceError('Microphone permission was denied. Allow mic access in browser settings.');
        } else if (code === 'no-speech') {
          if (autoRestartRef.current && noSpeechRetriesRef.current < 3) {
            noSpeechRetriesRef.current += 1;
            return;
          }
          if (!wakeModeRef.current) {
            autoRestartRef.current = false;
            setVoiceError('No speech detected. Tap the orb or Voice chat to continue.');
          }
        } else if (code !== 'aborted') {
          autoRestartRef.current = false;
          setVoiceError('Voice input paused. Tap the core to retry.');
        }
        if (!wakeModeRef.current && !autoRestartRef.current) {
          stopMeter();
          setIsListening(false);
        }
      };

      rec.onend = () => {
        if ((wakeModeRef.current || autoRestartRef.current) && recognitionRef.current === rec) {
          try {
            rec.start();
            return;
          } catch {
            // fall through to clean stop
          }
        }
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        stopMeter();
        setIsListening(false);
        setInterimText('');
      };

      try {
        recognitionRef.current = rec;
        rec.start();
        setIsListening(true);
        void startMeter();
      } catch {
        setVoiceError('Could not start microphone listening.');
        stopListening();
      }
    },
    [language, startMeter, stopListening, stopMeter]
  );

  const stopSpeaking = useCallback(() => {
    speakSessionRef.current += 1;
    if (browserStartTimerRef.current !== null) {
      window.clearTimeout(browserStartTimerRef.current);
      browserStartTimerRef.current = null;
    }
    if (browserWatchdogRef.current !== null) {
      window.clearTimeout(browserWatchdogRef.current);
      browserWatchdogRef.current = null;
    }
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.onplay = null;
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current.removeAttribute('src');
      audioElRef.current.load();
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSynthLoading(false);
    setIsSpeaking(false);
  }, []);

  /**
   * Reliable chunked browser SpeechSynthesis fallback (prevents Android Chrome 15s cutoff & stall).
   */
  const speakBrowserFallback = useCallback(
    (rawText: string, sessionId: number) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        if (speakSessionRef.current === sessionId) {
          setIsSynthLoading(false);
          setIsSpeaking(false);
          onSpeakEndRef.current?.();
        }
        return;
      }

      const chunks = splitSpeechChunks(rawText, 150);
      if (chunks.length === 0) {
        if (speakSessionRef.current === sessionId) {
          setIsSynthLoading(false);
          setIsSpeaking(false);
          onSpeakEndRef.current?.();
        }
        return;
      }

      window.speechSynthesis.cancel();

      const clearWatchdog = () => {
        if (browserWatchdogRef.current !== null) {
          window.clearTimeout(browserWatchdogRef.current);
          browserWatchdogRef.current = null;
        }
      };

      const speakChunk = (index: number) => {
        if (speakSessionRef.current !== sessionId) return;
        clearWatchdog();

        if (index >= chunks.length) {
          setIsSynthLoading(false);
          setIsSpeaking(false);
          onSpeakEndRef.current?.();
          return;
        }

        const chunk = chunks[index];
        const utter = new SpeechSynthesisUtterance(chunk);
        const targetLang = detectChunkLang(chunk, language);
        const preferred = pickBestSpeechVoice(language, chunk);
        if (preferred) utter.voice = preferred;
        utter.lang = preferred?.lang || targetLang;
        // Avoid pitch/rate warping that makes browser voices sound robotic
        const clampedRate = Math.max(0.85, Math.min(1.3, rate));
        utter.rate = Math.abs(clampedRate - 1) <= 0.06 ? 1.0 : clampedRate;
        utter.pitch = 1.0;

        let settled = false;
        const next = () => {
          if (settled || speakSessionRef.current !== sessionId) return;
          settled = true;
          clearWatchdog();
          speakChunk(index + 1);
        };

        utter.onstart = () => {
          if (speakSessionRef.current !== sessionId) return;
          setIsSynthLoading(false);
          setIsSpeaking(true);
        };
        utter.onend = next;
        utter.onerror = next;

        // Safety watchdog in case Android Chrome forgets to fire `onend`
        const estMs = Math.max(4500, Math.min(18000, chunk.length * 115 + 3000));
        browserWatchdogRef.current = window.setTimeout(next, estMs);

        window.speechSynthesis.speak(utter);
      };

      // Small delay after cancel() avoids Android Chrome swallowing/stuttering the first word
      browserStartTimerRef.current = window.setTimeout(() => {
        browserStartTimerRef.current = null;
        speakChunk(0);
      }, 65);
    },
    [language, rate]
  );

  const speak = useCallback(
    (text: string, override?: { engine?: VoiceEngine; voice?: UltronVoiceName; fx?: number }) => {
      const clean = cleanTextForSpeech(text);
      if (!clean) {
        onSpeakEndRef.current?.();
        return;
      }

      // Release mic/audio-focus BEFORE playback so Android doesn't duck or chop Ultron's voice
      stopListening();
      stopSpeaking();
      const sessionId = speakSessionRef.current;

      const useEngine = override?.engine ?? voiceEngine;
      if (useEngine === 'browser') {
        speakBrowserFallback(clean, sessionId);
        return;
      }

      // Split into natural sentence chunks with prefetching so long replies never cut off mid-word
      const chunks = splitSpeechChunks(clean, 280);
      if (chunks.length === 0) {
        onSpeakEndRef.current?.();
        return;
      }

      const ac = new AbortController();
      ttsAbortRef.current = ac;
      setIsSynthLoading(true);
      setVoiceError(null);

      const voiceName = override?.voice ?? ultronVoice;
      const fxVal = override?.fx ?? ultronFx;

      const fetchChunkBlob = async (chunkText: string): Promise<Blob> => {
        const res = await fetch('/api/ultron/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ac.signal,
          body: JSON.stringify({
            text: chunkText,
            voice: voiceName,
            fxAmount: fxVal,
          }),
        });
        if (!res.ok) {
          throw new Error(`TTS HTTP ${res.status}`);
        }
        return res.blob();
      };

      const playBlob = (blob: Blob): Promise<void> =>
        new Promise((resolve, reject) => {
          if (ac.signal.aborted || speakSessionRef.current !== sessionId) {
            resolve();
            return;
          }
          const url = URL.createObjectURL(blob);
          audioUrlRef.current = url;
          const audio = new Audio();
          audio.preload = 'auto';
          audio.src = url;
          // Avoid glitchy mobile resampling when speed is near 1.0x
          const clampedRate = Math.max(0.8, Math.min(1.35, rate));
          if (Math.abs(clampedRate - 1) > 0.08) {
            audio.playbackRate = clampedRate;
            if ('preservesPitch' in audio) {
              audio.preservesPitch = true;
            }
          } else {
            audio.playbackRate = 1;
          }
          audioElRef.current = audio;

          const cleanup = () => {
            audio.onplay = null;
            audio.onended = null;
            audio.onerror = null;
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioUrlRef.current = null;
            }
            if (audioElRef.current === audio) {
              audioElRef.current = null;
            }
          };

          audio.onplay = () => {
            if (speakSessionRef.current !== sessionId) return;
            setIsSynthLoading(false);
            setIsSpeaking(true);
          };
          audio.onended = () => {
            cleanup();
            resolve();
          };
          audio.onerror = () => {
            cleanup();
            reject(new Error('Audio element playback failed'));
          };

          audio.play().catch((err) => {
            cleanup();
            reject(err);
          });
        });

      void (async () => {
        try {
          // Prefetch next chunk while current chunk is playing for gapless sentence transitions
          let nextPromise: Promise<Blob> | null = fetchChunkBlob(chunks[0]);

          for (let i = 0; i < chunks.length; i++) {
            if (ac.signal.aborted || speakSessionRef.current !== sessionId) return;
            const currentBlob = await (nextPromise ?? fetchChunkBlob(chunks[i]));
            nextPromise = i + 1 < chunks.length ? fetchChunkBlob(chunks[i + 1]) : null;
            await playBlob(currentBlob);
          }

          if (speakSessionRef.current === sessionId) {
            setIsSynthLoading(false);
            setIsSpeaking(false);
            onSpeakEndRef.current?.();
          }
        } catch (err) {
          if (ac.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
            return;
          }
          if (speakSessionRef.current !== sessionId) return;
          setIsSynthLoading(false);
          // Graceful fallback to chunked browser speech if offline or TTS quota exhausted
          speakBrowserFallback(clean, sessionId);
        }
      })();
    },
    [rate, speakBrowserFallback, stopListening, stopSpeaking, ultronFx, ultronVoice, voiceEngine]
  );

  // Warm up browser SpeechSynthesis voice list on mount so natural/online voices are ready immediately
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const warm = () => {
      window.speechSynthesis.getVoices();
    };
    warm();
    window.speechSynthesis.addEventListener?.('voiceschanged', warm);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', warm);
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  return {
    supported,
    isListening,
    isSpeaking,
    isSynthLoading,
    interimText,
    voiceError,
    audioLevel,
    setVoiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
