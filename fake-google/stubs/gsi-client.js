// Served as https://accounts.google.com/gsi/client. The token client part of Google Identity Services.
const granted = (response, scopes) => {
  const have = new Set((response?.scope ?? '').split(' '));
  return scopes.map((scope) => have.has(scope));
};

(() => {
  const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';

  class TokenClient {
    #config;
    #pending = null;

    constructor(config) {
      for (const name of ['client_id', 'scope', 'callback']) {
        if (!config[name]) throw new Error(`Missing required parameter: ${name}.`);
      }
      this.#config = config;
    }

    requestAccessToken(overrides = {}) {
      const config = { prompt: 'select_account', include_granted_scopes: true, ...this.#config };
      for (const [name, value] of Object.entries(overrides)) {
        if (value !== undefined) config[name] = value;
      }
      this.#pending?.();
      const channel = crypto.randomUUID();
      const query = new URLSearchParams({
        channel,
        origin: location.origin,
        client_id: config.client_id,
        scope: config.scope,
        prompt: config.prompt,
        login_hint: config.login_hint ?? '',
        include_granted_scopes: String(config.include_granted_scopes),
        state: config.state ?? '',
      });
      const popup = window.open(`${AUTH}?${query}`, `g_auth_${channel}`, 'width=500,height=600');
      const fail = (type, message) => config.error_callback?.({ type, message });
      if (!popup || popup.closed) {
        fail('popup_failed_to_open', 'Failed to open popup window on url');
        return;
      }
      const receive = (event) => {
        if (event.origin !== 'https://accounts.google.com' || event.data?.channel !== channel)
          return;
        this.#pending();
        config.callback(event.data.response);
      };
      let wasClosed = false;
      const watch = setInterval(() => {
        if (!popup.closed) return;
        // The answer of a window that closed itself can still be on its way.
        if (!wasClosed) {
          wasClosed = true;
          return;
        }
        this.#pending();
        fail('popup_closed', 'Popup window closed');
      }, 200);
      this.#pending = () => {
        clearInterval(watch);
        removeEventListener('message', receive);
        this.#pending = null;
      };
      addEventListener('message', receive);
    }
  }

  async function requestRevoke(token) {
    try {
      const response = await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        body: new URLSearchParams({ token }),
      });
      return response.ok ? { successful: true } : { successful: false, ...(await response.json()) };
    } catch {
      // The real library reports success here as well, even when a CSP blocked the request.
      return { successful: true };
    }
  }

  window.google ??= {};
  window.google.accounts = {
    oauth2: {
      initTokenClient: (config) => new TokenClient(config),
      hasGrantedAllScopes: (response, ...scopes) => granted(response, scopes).every(Boolean),
      hasGrantedAnyScope: (response, ...scopes) => granted(response, scopes).some(Boolean),
      revoke(token, done = () => {}) {
        void (async () => done(await requestRevoke(token)))();
      },
    },
  };
})();
