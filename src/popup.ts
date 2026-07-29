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
  private readonly contentScript: { js: string[]; matches: string[] } | null;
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
    this.refreshStatus().catch((e) => console.error('refreshStatus failed', e));
  }
  async refreshStatus() {
    let grantable = false;
    let status: string;
    if (this.contentScript == null) {
      status = `Extension not supported for ${this.origin}`;
    } else {
      grantable = !(await chrome.permissions.contains({ origins: this.contentScript.matches }));
      status = grantable ? 'Access not granted' : 'Access granted';
    }
    this.statusElement.textContent = status;
    this.grantButton.style.display = grantable ? 'block' : 'none';
  }
  async handleGrantClick() {
    if (this.contentScript == null) {
      console.warn(`grantButton accidentally enabled for ${this.origin}`);
      await this.refreshStatus();
      return;
    }
    this.grantButton.disabled = true;
    try {
      const granted = await chrome.permissions.request({ origins: this.contentScript.matches });
      if (!granted) return;
      const id = `content-${this.origin}`;
      const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
      if (existing.length > 0) {
        await chrome.scripting.updateContentScripts([
          { id, matches: this.contentScript.matches, js: this.contentScript.js },
        ]);
      } else {
        await chrome.scripting.registerContentScripts([
          { id, matches: this.contentScript.matches, js: this.contentScript.js },
        ]);
      }
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        files: this.contentScript.js,
      });
    } catch (e) {
      console.error('Problem granting access', e);
      this.statusElement.textContent = `Problem granting access: ${(e as Error).message}`;
    } finally {
      this.grantButton.disabled = false;
      await this.refreshStatus();
    }
  }
}

async function createPopup() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return new Popup(tab);
}
createPopup();
