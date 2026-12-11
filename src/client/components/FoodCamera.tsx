import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { CLOSE, GALLERY, Icon } from './icons.tsx';

/** A computer (mouse, no touch): its webcam is no use for a plate, so photos come from files, picked or dropped. */
export const FILES_ONLY = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/** The file picker for one photo. */
export function pickPhoto(onPhoto: (file: File) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) onPhoto(file);
  };
  input.click();
}

/** The first image among dropped files. */
export const droppedPhoto = (e: DragEvent) => [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));

/**
 * A camera in the app: the back camera full screen, a shutter, and the photo library for a shot you already took.
 * Where there's no camera to use (a laptop, or permission refused) it says so and the library still works.
 */
export function FoodCamera({ onPhoto, onClose }: { onPhoto: (file: File) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
        if (gone) return stream.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = stream;
        await video.current!.play();
        setLive(true);
      } catch {
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    // Ahead of a drawer's own Esc, when the camera opens from one.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const snap = () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')!.drawImage(v, 0, 0);
    canvas.toBlob((b) => b && onPhoto(new File([b], 'meal.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92);
  };
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onPhoto(file);
  };

  return (
    <div className="camera" role="dialog" aria-modal="true" aria-label="Camera">
      <video ref={video} playsInline muted />
      {failed && <p className="camera-off">No camera here. Pick a photo instead.</p>}
      <button className="camera-close" onClick={onClose} aria-label="Close camera"><Icon d={CLOSE} /></button>
      <div className="camera-bar">
        <input ref={library} type="file" accept="image/*" onChange={pick} hidden />
        <button className="camera-side" onClick={() => library.current?.click()} aria-label="Pick a photo"><Icon d={GALLERY} /></button>
        <button className="shutter" onClick={snap} disabled={!live} aria-label="Take photo" />
        <span className="camera-side" />
      </div>
    </div>
  );
}
