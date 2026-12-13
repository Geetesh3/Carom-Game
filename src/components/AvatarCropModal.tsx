import { useCallback, useEffect, useRef, useState } from 'react';

interface AvatarCropModalProps {
  file: File | null;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => Promise<void>;
}

const PREVIEW_SIZE = 240;
const EXPORT_SIZE = 128;

export function AvatarCropModal({
  file,
  onCancel,
  onConfirm,
}: AvatarCropModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const [imgReady, setImgReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);

  // Load selected image file safely via FileReader
  useEffect(() => {
    if (!file) {
      imgRef.current = null;
      setImgReady(false);
      setLoadError('');
      return;
    }

    let cancelled = false;
    setImgReady(false);
    setLoadError('');
    setZoom(1);
    setRotationDeg(0);
    setOffset({ x: 0, y: 0 });

    const reader = new FileReader();
    reader.onload = () => {
      if (cancelled) return;
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        setLoadError('Could not read the selected image.');
        return;
      }
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        imgRef.current = img;
        setImgReady(true);
      };
      img.onerror = () => {
        if (cancelled) return;
        setLoadError('Unsupported image format. Please try a JPG, PNG, or WebP photo.');
      };
      img.src = result;
    };
    reader.onerror = () => {
      if (!cancelled) {
        setLoadError('Failed to load the image file.');
      }
    };
    reader.readAsDataURL(file);

    return () => {
      cancelled = true;
    };
  }, [file]);

  const computeDrawMetrics = useCallback(
    (img: HTMLImageElement, targetSize: number, rotDeg: number, z: number) => {
      const swapped = rotDeg % 180 !== 0;
      const srcW = swapped ? img.naturalHeight : img.naturalWidth;
      const srcH = swapped ? img.naturalWidth : img.naturalHeight;
      const baseScale = Math.max(targetSize / srcW, targetSize / srcH);
      const scale = baseScale * z;
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const boxW = srcW * scale;
      const boxH = srcH * scale;
      const maxOffsetX = Math.max(0, (boxW - targetSize) / 2);
      const maxOffsetY = Math.max(0, (boxH - targetSize) / 2);
      return { drawW, drawH, maxOffsetX, maxOffsetY };
    },
    []
  );

  const clampOffset = useCallback(
    (nextX: number, nextY: number, z: number, rotDeg: number) => {
      const img = imgRef.current;
      if (!img) return { x: nextX, y: nextY };
      const { maxOffsetX, maxOffsetY } = computeDrawMetrics(
        img,
        PREVIEW_SIZE,
        rotDeg,
        z
      );
      return {
        x: Math.max(-maxOffsetX, Math.min(maxOffsetX, nextX)),
        y: Math.max(-maxOffsetY, Math.min(maxOffsetY, nextY)),
      };
    },
    [computeDrawMetrics]
  );

  // Redraw interactive preview canvas whenever transform changes
  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !imgReady) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { drawW, drawH } = computeDrawMetrics(
      img,
      PREVIEW_SIZE,
      rotationDeg,
      zoom
    );

    ctx.clearRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
    ctx.fillStyle = '#181D1A';
    ctx.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);

    ctx.save();
    ctx.translate(PREVIEW_SIZE / 2 + offset.x, PREVIEW_SIZE / 2 + offset.y);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Circular mask vignette to show final round avatar bounds
    ctx.save();
    ctx.fillStyle = 'rgba(18, 22, 20, 0.56)';
    ctx.beginPath();
    ctx.rect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
    ctx.arc(PREVIEW_SIZE / 2, PREVIEW_SIZE / 2, PREVIEW_SIZE / 2 - 4, 0, Math.PI * 2, true);
    ctx.fill('evenodd');

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(PREVIEW_SIZE / 2, PREVIEW_SIZE / 2, PREVIEW_SIZE / 2 - 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [computeDrawMetrics, imgReady, offset, rotationDeg, zoom]);

  if (!file) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imgReady || saving) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.pointerX;
    const dy = e.clientY - start.pointerY;
    setOffset(clampOffset(start.offsetX + dx, start.offsetY + dy, zoom, rotationDeg));
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  const handleZoomChange = (nextZoom: number) => {
    setZoom(nextZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom, rotationDeg));
  };

  const handleRotate = () => {
    const nextRot = (rotationDeg + 90) % 360;
    setRotationDeg(nextRot);
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom, nextRot));
  };

  const handleSave = async () => {
    const img = imgRef.current;
    if (!img || !imgReady || saving) return;
    setSaving(true);
    setLoadError('');

    try {
      const out = document.createElement('canvas');
      out.width = EXPORT_SIZE;
      out.height = EXPORT_SIZE;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');

      const ratio = EXPORT_SIZE / PREVIEW_SIZE;
      const { drawW, drawH } = computeDrawMetrics(
        img,
        EXPORT_SIZE,
        rotationDeg,
        zoom
      );

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      ctx.save();
      ctx.translate(
        EXPORT_SIZE / 2 + offset.x * ratio,
        EXPORT_SIZE / 2 + offset.y * ratio
      );
      ctx.rotate((rotationDeg * Math.PI) / 180);
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      let dataUrl = out.toDataURL('image/jpeg', 0.8);
      if (dataUrl.length > 28000) {
        dataUrl = out.toDataURL('image/jpeg', 0.62);
      }
      if (dataUrl.length > 28000) {
        dataUrl = out.toDataURL('image/jpeg', 0.45);
      }
      if (dataUrl.length > 32000) {
        throw new Error('Image is still too large after compression. Try another photo.');
      }

      await onConfirm(dataUrl);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to save cropped photo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-crop-title"
    >
      <div className="w-full max-w-[clamp(19rem,92vw,24rem)] rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface shadow-lg border border-light-outline-variant/40 dark:border-dark-outline-variant/40 overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-gutter-md py-gutter-sm border-b border-light-outline-variant/30 dark:border-dark-outline-variant/40">
          <h2 id="avatar-crop-title" className="font-headline text-title-md">
            Crop Profile Picture
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            aria-label="Cancel crop"
            className="stitch-icon-btn rounded-full flex items-center justify-center hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="p-gutter-md flex flex-col items-center gap-gutter-md">
          {loadError ? (
            <div
              role="alert"
              className="w-full rounded-lg bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container px-3 py-2 text-body-sm"
            >
              {loadError}
            </div>
          ) : null}

          <div className="relative rounded-xl overflow-hidden shadow-inner border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <canvas
              ref={canvasRef}
              width={PREVIEW_SIZE}
              height={PREVIEW_SIZE}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="block w-[240px] h-[240px] touch-none cursor-grab active:cursor-grabbing"
              aria-label="Drag to reposition profile photo inside the circle"
            />
            {!imgReady && !loadError && (
              <div className="absolute inset-0 flex items-center justify-center bg-light-surface-container-low/80 dark:bg-dark-surface-container-low/80 font-label text-label-sm">
                Loading image...
              </div>
            )}
          </div>

          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center">
            Drag photo to center, then adjust zoom or rotate.
          </p>

          <div className="w-full flex items-center gap-gutter-sm">
            <span
              className="material-symbols-outlined text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
              aria-hidden="true"
            >
              zoom_in
            </span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              disabled={!imgReady || saving}
              onChange={(e) => handleZoomChange(Number(e.target.value))}
              aria-label="Zoom image"
              className="w-full accent-light-primary cursor-pointer"
            />
            <span className="font-mono text-label-sm text-light-primary dark:text-dark-primary tabular-nums w-11 text-right">
              {zoom.toFixed(1)}x
            </span>
          </div>

          <div className="w-full flex items-center justify-between gap-gutter-sm">
            <button
              type="button"
              disabled={!imgReady || saving}
              onClick={handleRotate}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                rotate_90_degrees_cw
              </span>
              <span>Rotate 90°</span>
            </button>

            <button
              type="button"
              disabled={!imgReady || saving}
              onClick={() => {
                setZoom(1);
                setRotationDeg(0);
                setOffset({ x: 0, y: 0 });
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-50"
            >
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="px-gutter-md py-gutter-sm bg-light-surface-container-low dark:bg-dark-surface-container-low flex items-center justify-end gap-gutter-sm">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-4 py-2 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:opacity-90 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!imgReady || saving}
            onClick={handleSave}
            className="px-4 py-2 rounded-md bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Photo'}
          </button>
        </div>
      </div>
    </div>
  );
}
