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
    pipWin = await docPiP.requestWindow({ width: 220, height: 266 });
  } catch {
    return null;
  }

  const doc = pipWin.document;
  doc.title = 'YouCap';
  doc.head.innerHTML = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: 100%;
        height: 100%;
        background: #161616;
        color: #ededed;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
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
        width: 164px;
        height: 164px;
        border-radius: 50%;
        overflow: hidden;
        border: 2px solid #383838;
        background: #121212;
        display: flex;
        align-items: center;
        justify-content: center;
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
        color: #6e6e6e;
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 10px;
        background: #1c1c1c;
        border: 1px solid #2a2a2a;
        border-radius: 6px;
        padding: 5px 8px 5px 10px;
      }
      .rec-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #e5484d;
        animation: blink 1.2s ease-in-out infinite;
      }
      @keyframes blink {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.35; }
      }
      .timer {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-variant-numeric: tabular-nums;
        font-size: 12px;
        font-weight: 600;
        min-width: 38px;
      }
      .stop-btn {
        background: #4c1d20;
        color: #fecaca;
        border: 1px solid #7f2b30;
        border-radius: 5px;
        padding: 4px 10px;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .stop-btn:hover { background: #612226; border-color: #e5484d; }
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
