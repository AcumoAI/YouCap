interface DocumentPiPApi {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

export interface FloatingBubbleHandle {
  updateTimer(formatted: string): void;
  setCameraStream(stream: MediaStream | null): void;
  close(): void;
}

/**
 * Opens an always-on-top Chrome Document Picture-in-Picture window containing
 * a circular live webcam preview, live REC timer, and a Stop button that floats
 * over Chrome tabs and desktop apps (VS Code, Terminal, Figma, etc.).
 *
 * Must be invoked directly inside a user gesture (e.g. clicking "Start Recording").
 */
export async function openFloatingBubble(options: {
  cameraStream: MediaStream | null;
  onStop: () => void;
}): Promise<FloatingBubbleHandle | null> {
  const docPiP = (window as unknown as { documentPictureInPicture?: DocumentPiPApi })
    .documentPictureInPicture;
  if (!docPiP?.requestWindow) return null;

  let pipWin: Window;
  try {
    pipWin = await docPiP.requestWindow({ width: 220, height: 268 });
  } catch {
    return null;
  }

  const doc = pipWin.document;
  doc.title = 'OpenReel';
  doc.head.innerHTML = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: 100%;
        height: 100%;
        background: #09090b;
        color: #f4f4f5;
        font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 12px;
        overflow: hidden;
        user-select: none;
      }
      .bubble {
        width: 168px;
        height: 168px;
        border-radius: 50%;
        overflow: hidden;
        border: 3px solid rgba(255, 255, 255, 0.88);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
        background: #18181b;
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
      }
      video {
        width: 100%;
        height: 100%;
        object-fit: cover;
        transform: scaleX(-1);
        display: block;
      }
      .no-cam {
        font-size: 12px;
        color: #a1a1aa;
        text-align: center;
        padding: 12px;
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 10px;
        background: #121216;
        border: 1px solid #27272f;
        border-radius: 999px;
        padding: 6px 10px 6px 12px;
      }
      .rec-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #ef4444;
        box-shadow: 0 0 8px #ef4444;
      }
      .timer {
        font-variant-numeric: tabular-nums;
        font-size: 13px;
        font-weight: 700;
        min-width: 42px;
      }
      .stop-btn {
        background: #ef4444;
        color: #fff;
        border: none;
        border-radius: 999px;
        padding: 5px 12px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .stop-btn:hover { background: #dc2626; }
    </style>
  `;

  const bubble = doc.createElement('div');
  bubble.className = 'bubble';

  const video = doc.createElement('video');
  video.muted = true;
  video.autoplay = true;
  video.playsInline = true;

  const noCam = doc.createElement('div');
  noCam.className = 'no-cam';
  noCam.textContent = 'Camera off';

  bubble.appendChild(video);
  bubble.appendChild(noCam);

  const bar = doc.createElement('div');
  bar.className = 'bar';

  const dot = doc.createElement('span');
  dot.className = 'rec-dot';

  const timer = doc.createElement('span');
  timer.className = 'timer';
  timer.textContent = '00:00';

  const stopBtn = doc.createElement('button');
  stopBtn.className = 'stop-btn';
  stopBtn.textContent = '■ Stop';
  stopBtn.addEventListener('click', () => {
    stopBtn.disabled = true;
    stopBtn.textContent = 'Saving…';
    options.onStop();
  });

  bar.append(dot, timer, stopBtn);
  doc.body.append(bubble, bar);

  const attachCamera = (stream: MediaStream | null) => {
    if (stream && stream.getVideoTracks().length > 0) {
      video.srcObject = stream;
      video.style.display = 'block';
      noCam.style.display = 'none';
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
      video.style.display = 'none';
      noCam.style.display = 'block';
    }
  };

  attachCamera(options.cameraStream);

  return {
    updateTimer(formatted: string) {
      if (!pipWin.closed) {
        timer.textContent = formatted;
      }
    },
    setCameraStream(stream: MediaStream | null) {
      if (!pipWin.closed) {
        attachCamera(stream);
      }
    },
    close() {
      try {
        video.srcObject = null;
        if (!pipWin.closed) pipWin.close();
      } catch {
        // Ignore already-closed PiP window
      }
    },
  };
}
