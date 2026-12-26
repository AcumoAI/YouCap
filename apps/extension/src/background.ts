chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    void chrome.runtime.openOptionsPage();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'OPEN_RECORDER') {
    void openOrFocusRecorder().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message?.type === 'SET_RECORDING_BADGE') {
    const active = Boolean(message.active);
    void chrome.action.setBadgeText({ text: active ? 'REC' : '' });
    if (active) {
      void chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

async function openOrFocusRecorder(): Promise<void> {
  const recorderUrl = chrome.runtime.getURL('recorder.html');
  const existing = await chrome.tabs.query({ url: recorderUrl });
  const firstTab = existing[0];
  if (firstTab?.id !== undefined) {
    await chrome.tabs.update(firstTab.id, { active: true });
    if (firstTab.windowId !== undefined) {
      await chrome.windows.update(firstTab.windowId, { focused: true });
    }
    return;
  }

  await chrome.tabs.create({ url: recorderUrl, active: true });
}
