type ContentScript = { js: string[]; matches: string[] };
const SCRIPT_FILE_RULES = [
  {
    regex: /^https:\/\/secure\.chase\.com$/,
    contentScript: { js: ['chaseContent.js'], matches: ['https://secure.chase.com/*'] },
  },
  {
    regex: /^https:\/\/www\.amazon\.com$/,
    contentScript: { js: ['amazonContent.js'], matches: ['https://www.amazon.com/*'] },
  },
];

class Popup {
  private readonly origin: string;
  private readonly tabId: number;
  private readonly contentScript: ContentScript | null;
  private readonly statusElement: HTMLDivElement;
  private readonly grantButton: HTMLButtonElement;
  constructor(tab: chrome.tabs.Tab | undefined) {
    function fail(): never {
      throw new Error('Failure initializing popup');
    }
    const url = tab?.url || fail();
    this.origin = new URL(url).origin;
    this.tabId = tab?.id ?? fail();
    this.statusElement = (document.getElementById('status') ?? fail()) as HTMLDivElement;
    this.grantButton = (document.getElementById('grant') ?? fail()) as HTMLButtonElement;
    this.grantButton.addEventListener('click', () => {
      this.handleGrantClick().catch((e) => console.error('handleGrantClick failed', e));
    });
    this.contentScript =
      SCRIPT_FILE_RULES.find((r) => r.regex.test(this.origin))?.contentScript ?? null;
    this.init().catch((e) => console.error('init failed', e));
  }
  private async init(): Promise<void> {
    const granted = await this.refreshStatus();
    if (granted) {
      await this.toggleUiAndClose();
    }
  }

  // Pure status reflection. No side effects beyond updating the DOM. Returns whether granted.
  private async refreshStatus(): Promise<boolean> {
    if (this.contentScript == null) {
      this.statusElement.textContent = `Extension not supported for ${this.origin}`;
      this.grantButton.style.display = 'none';
      return false;
    }
    const granted = await chrome.permissions.contains({ origins: this.contentScript.matches });
    this.statusElement.textContent = granted ? 'Access granted' : 'Access not granted';
    this.grantButton.style.display = granted ? 'none' : 'block';
    return granted;
  }

  private async toggleUiAndClose(): Promise<void> {
    try {
      await chrome.tabs.sendMessage(this.tabId, { type: 'TOGGLE_UI' });
    } catch {
      // Tab not listening, ok to swallow exception.
    }
    window.close();
  }
  private async handleGrantClick() {
    if (this.contentScript == null) {
      console.warn(`grantButton accidentally enabled for ${this.origin}`);
      await this.refreshStatus();
      return;
    }
    this.grantButton.disabled = true;
    let success = false;
    try {
      success = await this.doGrant(this.contentScript);
    } catch (e) {
      console.error('Problem granting access', e);
      this.statusElement.textContent = `Problem granting access: ${(e as Error).message}`;
    }
    this.grantButton.disabled = false;
    if (success) {
      await this.toggleUiAndClose();
    } else {
      await this.refreshStatus();
    }
  }
  private async doGrant(contentScript: ContentScript): Promise<boolean> {
    const granted = await chrome.permissions.request({ origins: contentScript.matches });
    if (!granted) return false;
    const id = `content-${this.origin}`;
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    if (existing.length > 0) {
      await chrome.scripting.updateContentScripts([
        { id, matches: contentScript.matches, js: contentScript.js },
      ]);
    } else {
      await chrome.scripting.registerContentScripts([
        { id, matches: contentScript.matches, js: contentScript.js },
      ]);
    }
    await chrome.scripting.executeScript({
      target: { tabId: this.tabId },
      files: contentScript.js,
    });
    return true;
  }
}

async function createPopup() {
  console.log(JSON.stringify(chrome.tabs.query({})));
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return new Popup(tab);
}
createPopup();
