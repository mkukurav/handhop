/**
 * Webcam + MediaPipe Hand Landmarker. One shared instance for the whole app
 * (see `tracker` at the bottom) so the camera stays on between screens.
 *
 * Everything runs locally in the browser; video never leaves the device.
 */
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { HandFrame } from '../recognition/types';

/** Served from public/ (copied there by scripts/copy-mediapipe-wasm.mjs). */
const WASM_BASE = `${import.meta.env.BASE_URL}mediapipe/wasm`;
/** Google's hosted hand landmark model (~7.5 MB, cached by the browser after first load). */
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export type TrackerStatus = 'idle' | 'starting' | 'running' | 'error';
type FrameListener = (frame: HandFrame | null, now: number) => void;

class HandTracker {
  readonly video: HTMLVideoElement;
  status: TrackerStatus = 'idle';
  error = '';
  /** Detection frames per second (smoothed). */
  fps = 0;

  private landmarker: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private starting: Promise<void> | null = null;
  private frameListeners = new Set<FrameListener>();
  private statusListeners = new Set<() => void>();
  private raf = 0;
  private lastVideoTime = -1;
  private lastFrameAt = 0;

  constructor() {
    this.video = document.createElement('video');
    this.video.className = 'camera-video';
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.autoplay = true;
  }

  /** Ask for the camera and load the model. Safe to call more than once. */
  start(): Promise<void> {
    if (this.status === 'running') return Promise.resolve();
    if (this.starting) return this.starting;
    this.setStatus('starting');
    this.starting = this.doStart().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async doStart() {
    try {
      const [stream, landmarker] = await Promise.all([this.openCamera(), this.loadModel()]);
      this.stream = stream;
      this.landmarker = landmarker;
      this.video.srcObject = stream;
      await this.video.play().catch(() => {});
      this.setStatus('running');
      this.loop();
    } catch (err) {
      this.error = describeError(err);
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.setStatus('error');
    }
  }

  private openCamera(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser does not support webcam access (needs HTTPS or localhost).');
    }
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
  }

  private async loadModel(): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker;
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
    const options = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO' as const,
      numHands: 1,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      return await HandLandmarker.createFromOptions(fileset, options('GPU'));
    } catch {
      return await HandLandmarker.createFromOptions(fileset, options('CPU'));
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;

    const now = performance.now();
    const res = this.landmarker.detectForVideo(v, now);
    if (this.lastFrameAt) this.fps = this.fps * 0.9 + (1000 / (now - this.lastFrameAt)) * 0.1;
    this.lastFrameAt = now;

    let frame: HandFrame | null = null;
    if (res.landmarks.length > 0) {
      frame = {
        t: now,
        image: res.landmarks[0],
        world: res.worldLandmarks[0],
        handedness: res.handedness[0]?.[0]?.categoryName === 'Left' ? 'Left' : 'Right',
        aspect: v.videoWidth / v.videoHeight || 4 / 3,
      };
    }
    this.frameListeners.forEach((fn) => fn(frame, now));
  };

  stop() {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.setStatus('idle');
  }

  onFrame(fn: FrameListener): () => void {
    this.frameListeners.add(fn);
    return () => this.frameListeners.delete(fn);
  }

  onStatus(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private setStatus(s: TrackerStatus) {
    this.status = s;
    this.statusListeners.forEach((fn) => fn());
  }
}

function describeError(err: unknown): string {
  const e = err as { name?: string; message?: string };
  switch (e?.name) {
    case 'NotAllowedError':
      return 'Camera permission was denied. Allow camera access in your browser and try again.';
    case 'NotFoundError':
      return 'No camera was found.';
    case 'NotReadableError':
      return 'The camera is being used by another app.';
    default:
      return e?.message || 'Could not start the camera or load the hand model.';
  }
}

export const tracker = new HandTracker();
