import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Camera,
  ImagePlus,
  RotateCcw,
  ScanEye,
  SwitchCamera,
  Volume2,
  X,
} from 'lucide-react';
import type { UltronSettings } from '../types';

interface VisionViewProps {
  settings: UltronSettings;
  onSpeakText: (text: string) => void;
}

const PRESETS = [
  { id: 'identify', label: 'Identify', prompt: 'What is in this frame? Identify the main object and give key practical details.' },
  { id: 'ocr', label: 'Read text', prompt: 'Extract and summarize all clearly readable text from this image.' },
  { id: 'food', label: 'Food check', prompt: 'Identify the food or drink shown and estimate approximate nutritional profile.' },
  { id: 'explain', label: 'Explain', prompt: 'Explain what is happening on this screen, page, or diagram step by step.' },
];

export function VisionView({ settings, onSpeakText }: VisionViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedBase64, setCapturedBase64] = useState<string | null>(null);
  const [capturedMime, setCapturedMime] = useState<string>('image/jpeg');
  const [prompt, setPrompt] = useState(PRESETS[0].prompt);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  const startCamera = async (mode: 'environment' | 'user' = facingMode) => {
    setError(null);
    stopCamera();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera access is unavailable here. Use Upload Photo to analyze a frame.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCapturedUrl(null);
      setCapturedBase64(null);
      setResult(null);
      setCameraActive(true);
    } catch {
      setError('Could not open camera. Check permission or upload a photo instead.');
    }
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    setCapturedUrl(dataUrl);
    setCapturedBase64(dataUrl.split(',')[1] ?? '');
    setCapturedMime('image/jpeg');
    setResult(null);
    stopCamera();
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please pick a JPEG, PNG, or WebP image.');
      return;
    }
    setError(null);
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.split(',')[1] ?? '';
      setCapturedUrl(dataUrl);
      setCapturedBase64(base64);
      setCapturedMime(file.type);
      setResult(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSwitchCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) {
      startCamera(next);
    }
  };

  const analyzeFrame = async () => {
    if (!capturedBase64) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/ultron/vision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: capturedBase64,
          mimeType: capturedMime,
          prompt,
          language: settings.language,
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok) {
        setError(data.error || 'Vision analysis failed.');
        return;
      }
      const replyText = data.reply || 'No response received.';
      setResult(replyText);
      if (settings.autoSpeak) {
        onSpeakText(replyText);
      }
    } catch {
      setError('Network error while analyzing frame. Check your connection and retry.');
    } finally {
      setLoading(false);
    }
  };

  const resetFrame = () => {
    setCapturedUrl(null);
    setCapturedBase64(null);
    setResult(null);
    setError(null);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-2 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-display font-semibold text-white">Vision</h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Single-frame analysis only · Video is never recorded or saved
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileUpload}
          className="hidden"
          aria-label="Upload image for analysis"
        />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Viewfinder / Frame Area */}
        <section className="lg:col-span-7">
          <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-3xl border border-white/10 bg-[#111117]">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />

            {capturedUrl && !cameraActive && (
              <img
                src={capturedUrl}
                alt="Captured frame preview"
                className="h-full w-full object-contain bg-black/50"
              />
            )}

            {!cameraActive && !capturedUrl && (
              <div className="flex flex-col items-center px-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-400">
                  <ScanEye className="h-7 w-7" />
                </div>
                <p className="mt-4 text-sm font-medium text-zinc-200">
                  Point your camera or upload a photo
                </p>
                <p className="mt-1 max-w-xs text-xs text-zinc-500">
                  Read labels, translate documents, inspect food, or explain diagrams with one frame.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-medium text-white hover:bg-rose-500 transition-colors cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                    <span>Open camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-sm font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors cursor-pointer"
                  >
                    <ImagePlus className="h-4 w-4" />
                    <span>Upload photo</span>
                  </button>
                </div>
              </div>
            )}

            {cameraActive && (
              <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  aria-label="Switch camera"
                  className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md hover:bg-black/80 cursor-pointer"
                >
                  <SwitchCamera className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={captureFrame}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-rose-600 px-6 text-sm font-semibold text-white shadow-lg hover:bg-rose-500 cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  <span>Capture</span>
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  aria-label="Close camera"
                  className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md hover:bg-black/80 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>

          {capturedUrl && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={resetFrame}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Clear frame</span>
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>Replace photo</span>
              </button>
            </div>
          )}
        </section>

        {/* Prompt & Result Column */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
            <h2 className="text-sm font-display font-semibold text-white">Inspection mode</h2>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setPrompt(preset.prompt)}
                  className={`min-h-[44px] rounded-xl px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    prompt === preset.prompt
                      ? 'bg-rose-600 text-white'
                      : 'border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <label htmlFor="vision-prompt" className="mt-4 block text-xs text-zinc-400">
              Question for this frame
            </label>
            <textarea
              id="vision-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#0C0C11] p-3 text-sm text-white placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />

            <button
              type="button"
              disabled={!capturedBase64 || loading}
              onClick={analyzeFrame}
              className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-medium text-white hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ScanEye className="h-4 w-4" />
              <span>{loading ? 'Analyzing frame…' : 'Analyze frame'}</span>
            </button>

            {error && (
              <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {error}
              </p>
            )}
          </div>

          {result && (
            <div className="rounded-3xl border border-white/[0.08] bg-[#14141B] p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-display font-semibold text-white">Analysis</h2>
                <button
                  type="button"
                  onClick={() => onSpeakText(result)}
                  aria-label="Read analysis aloud"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-zinc-200 whitespace-pre-wrap">
                {result}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
