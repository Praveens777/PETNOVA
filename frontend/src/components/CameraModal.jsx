import { useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, SwitchCamera, Upload, X } from 'lucide-react';

/**
 * Live camera capture modal using getUserMedia with front/rear camera switching,
 * snapshot preview, retake, and native camera-file fallback if blocked.
 */
export default function CameraModal({ open, onClose, onCapture, title = 'Take Live Photo' }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [facing, setFacing] = useState('environment');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [captured, setCaptured] = useState(null); // { file, url }

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      setCaptured((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return null;
      });
      setError('');
      return;
    }
    if (captured) {
      stopStream();
      return;
    }

    let active = true;
    async function start() {
      setError('');
      setStarting(true);
      stopStream();
      if (!navigator.mediaDevices?.getUserMedia) {
        setStarting(false);
        setError('Live browser camera is not supported here. Use your device camera or upload a photo below.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        if (!active) return;
        const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
        setError(
          denied
            ? 'Camera permission was denied. Allow camera access in your browser settings, or upload a photo below.'
            : 'Could not open the live camera (no camera detected or in use by another app). You can still upload a photo below.'
        );
      } finally {
        if (active) setStarting(false);
      }
    }
    start();

    return () => {
      active = false;
      stopStream();
    };
  }, [open, facing, captured]);

  if (!open) return null;

  function takeSnapshot() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `live-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
        const url = URL.createObjectURL(blob);
        setCaptured({ file, url });
      },
      'image/jpeg',
      0.92
    );
  }

  function retake() {
    if (captured?.url) URL.revokeObjectURL(captured.url);
    setCaptured(null);
  }

  function confirmPhoto() {
    if (!captured?.file) return;
    const file = captured.file;
    if (captured.url) URL.revokeObjectURL(captured.url);
    setCaptured(null);
    stopStream();
    onCapture(file);
    onClose();
  }

  function handleFallbackFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    stopStream();
    onCapture(file);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-cocoa/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title}>
      <div className="card relative w-full max-w-lg space-y-4 !p-5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-extrabold">
            <Camera className="h-5 w-5 text-nova" /> {title}
          </h3>
          <button
            type="button"
            onClick={() => { stopStream(); onClose(); }}
            aria-label="Close camera"
            className="rounded-full bg-sand p-2 hover:bg-nova hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error ? (
          <div className="space-y-4 rounded-2xl bg-cream p-5 text-center">
            <p className="text-sm text-red-700">{error}</p>
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} className="btn-ghost !py-2 text-sm">
                <RefreshCw className="h-4 w-4" /> Retry Camera
              </button>
              <label className="btn-primary cursor-pointer !py-2 text-sm">
                <Upload className="h-4 w-4" /> Device Camera / Upload
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFallbackFile} />
              </label>
            </div>
          </div>
        ) : captured ? (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl bg-cocoa/10">
              <img src={captured.url} alt="Captured preview" className="max-h-80 w-full object-contain" />
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={retake} className="btn-ghost flex-1">
                <RefreshCw className="h-4 w-4" /> Retake
              </button>
              <button type="button" onClick={confirmPhoto} className="btn-primary flex-1">
                <Check className="h-4 w-4" /> Use This Photo
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="relative overflow-hidden rounded-2xl bg-cocoa">
              <video ref={videoRef} playsInline muted autoPlay className="max-h-80 w-full object-cover" />
              {starting && (
                <div className="absolute inset-0 grid place-items-center bg-cocoa/60 text-sm font-bold text-white">
                  Starting camera…
                </div>
              )}
              <button
                type="button"
                onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
                title="Switch front/rear camera"
                className="absolute right-3 top-3 rounded-full bg-cocoa/70 p-2.5 text-white hover:bg-nova"
              >
                <SwitchCamera className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={takeSnapshot} disabled={starting} className="btn-primary flex-1">
                <Camera className="h-5 w-5" /> Click Photo
              </button>
              <label className="btn-ghost cursor-pointer !px-4 text-sm">
                <Upload className="h-4 w-4" /> Upload Instead
                <input type="file" accept="image/*" className="hidden" onChange={handleFallbackFile} />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
