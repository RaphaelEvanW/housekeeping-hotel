"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const INK_PIXEL_MIN = 40;

type Props = {
  /** Receives a PNG blob after each stroke, or null when cleared / empty. */
  onChange: (png: Blob | null) => void;
  label?: string;
  error?: string;
  disabled?: boolean;
};

/** Hand-drawn signature (pointer events, no dependency). "Layar penuh" gives a larger surface on tablets. */
export function SignaturePad({ onChange, label = "Tanda tangan tamu", error, disabled = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [hasInk, setHasInk] = useState(false);
  const inkRef = useRef(false);
  const mark = useCallback((value: boolean) => { inkRef.current = value; setHasInk(value); }, []);

  const paintBackground = useCallback(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, element.width, element.height);
  }, []);

  const resize = useCallback(() => {
    const element = canvas.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * ratio));
    const height = Math.max(1, Math.round(rect.height * ratio));
    if (element.width === width && element.height === height) return;
    // Keep what was drawn (e.g. when entering or leaving full screen): redraw it scaled to fit.
    let snapshot: HTMLCanvasElement | null = null;
    if (inkRef.current && element.width > 1) {
      snapshot = document.createElement("canvas");
      snapshot.width = element.width;
      snapshot.height = element.height;
      snapshot.getContext("2d")?.drawImage(element, 0, 0);
    }
    element.width = width;
    element.height = height;
    paintBackground();
    if (snapshot) {
      const scale = Math.min(width / snapshot.width, height / snapshot.height);
      const drawnWidth = snapshot.width * scale;
      const drawnHeight = snapshot.height * scale;
      element.getContext("2d")?.drawImage(snapshot, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
      element.toBlob((blob) => onChange(blob), "image/png");
      return;
    }
    mark(false);
    onChange(null);
  }, [mark, onChange, paintBackground]);

  useEffect(() => {
    resize();
    const observer = new ResizeObserver(resize);
    if (canvas.current) observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [resize, fullscreen]);

  useEffect(() => {
    if (!fullscreen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setFullscreen(false); } };
    window.addEventListener("keydown", close, true);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", close, true); };
  }, [fullscreen]);

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const element = canvas.current!;
    const rect = element.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * element.width,
      y: ((event.clientY - rect.top) / rect.height) * element.height,
    };
  }

  function start(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const { x, y } = point(event);
    context.lineWidth = Math.max(2, canvas.current!.width / 320);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#111111";
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 0.01, y + 0.01);
    context.stroke();
  }

  function move(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const { x, y } = point(event);
    context.lineTo(x, y);
    context.stroke();
  }

  function end() {
    if (!drawing.current) return;
    drawing.current = false;
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const { data } = context.getImageData(0, 0, element.width, element.height);
    let ink = 0;
    for (let index = 0; index < data.length; index += 4) if (data[index] < 160) ink += 1;
    if (ink < INK_PIXEL_MIN) { mark(false); onChange(null); return; }
    mark(true);
    element.toBlob((blob) => onChange(blob), "image/png");
  }

  function clear() {
    paintBackground();
    mark(false);
    onChange(null);
  }

  const surface = (
    <div className={fullscreen ? "fixed inset-0 z-[100] flex flex-col gap-3 bg-ws-surface p-4" : "space-y-2"}>
      <div className="flex items-center justify-between gap-3">
        <p id="signature-label" className="text-sm font-medium text-ws-strong">{label} <span aria-hidden="true">*</span></p>
        <div className="flex gap-2">
          <button type="button" onClick={clear} disabled={disabled || !hasInk} className="ws-button-secondary">Hapus ulang</button>
          <button type="button" onClick={() => setFullscreen((value) => !value)} className="ws-button-secondary">{fullscreen ? "Selesai" : "Layar penuh"}</button>
        </div>
      </div>
      <canvas
        ref={canvas}
        role="img"
        aria-labelledby="signature-label"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        className={`w-full touch-none rounded-lg border bg-white ${error ? "border-ws-danger" : "border-ws-divider"} ${fullscreen ? "min-h-0 flex-1" : "h-40 sm:h-48"}`}
      />
      <p className="text-xs">{hasInk ? "Tanda tangan terisi." : "Tanda tangan di dalam kotak dengan jari atau mouse."}</p>
      {error ? <p role="alert" className="text-sm text-ws-danger">{error}</p> : null}
    </div>
  );

  return surface;
}
