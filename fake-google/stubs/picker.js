// Served as https://apis.google.com/js/api.js. gapi.load and the part of google.picker the app uses.
(() => {
  const HOME = 'https://docs.google.com/picker';

  const enums = {
    Action: { CANCEL: 'cancel', ERROR: 'error', LOADED: 'loaded', PICKED: 'picked' },
    DocsViewMode: { GRID: 'grid', LIST: 'list' },
    Document: {
      ICON_URL: 'iconUrl',
      ID: 'id',
      LAST_EDITED_UTC: 'lastEditedUtc',
      MIME_TYPE: 'mimeType',
      NAME: 'name',
      PARENT_ID: 'parentId',
      SERVICE_ID: 'serviceId',
      TYPE: 'type',
      URL: 'url',
    },
    Feature: {
      MINE_ONLY: 'mineOnly',
      MULTISELECT_ENABLED: 'multiselectEnabled',
      NAV_HIDDEN: 'navHidden',
      SUPPORT_DRIVES: 'sdr',
    },
    Response: { ACTION: 'action', DOCUMENTS: 'docs', VIEW: 'viewToken' },
    ViewId: { DOCS: 'all', DOCS_IMAGES: 'docs-images', FOLDERS: 'folders', PDFS: 'pdfs' },
  };

  class DocsView {
    constructor(id = enums.ViewId.DOCS) {
      this.id = id;
      this.options = {};
    }
    #set(name, value) {
      this.options[name] = value;
      return this;
    }
    getId() {
      return this.id;
    }
    setEnableDrives(on) {
      return this.#set('drives', on);
    }
    setFileIds(ids) {
      // The real library keeps only the later of the two.
      delete this.options.parent;
      return this.#set('fileIds', ids);
    }
    setIncludeFolders(on) {
      return this.#set('folders', on);
    }
    setLabel(label) {
      return this.#set('label', label);
    }
    setMimeTypes(types) {
      return this.#set('mimeTypes', types);
    }
    setMode() {
      return this;
    }
    setOwnedByMe(on) {
      return this.#set('mine', on);
    }
    setParent(id) {
      delete this.options.fileIds;
      return this.#set('parent', id);
    }
    setSelectFolderEnabled(on) {
      return this.#set('selectFolders', on);
    }
  }

  class Picker {
    #background = document.createElement('div');
    #dialog = document.createElement('div');
    #receive;

    constructor(settings) {
      // The class names are the real ones, because the app's stylesheet places the dialog by them.
      this.#background.className = 'picker picker-dialog-bg';
      this.#dialog.className = 'picker picker-dialog';
      this.#dialog.setAttribute('role', 'dialog');
      const content = document.createElement('div');
      content.className = 'picker picker-dialog-content';
      const frame = document.createElement('iframe');
      frame.className = 'picker picker-frame picker-dialog-frame';
      frame.title = 'Google Picker';
      const channel = crypto.randomUUID();
      const query = new URLSearchParams({
        channel,
        origin: settings.origin ?? location.origin,
        oauth_token: settings.token ?? '',
        appId: settings.appId ?? '',
        title: settings.title ?? '',
        views: JSON.stringify(settings.views.map((v) => ({ id: v.id, ...v.options }))),
        types: settings.types ?? '',
        multi: String(settings.features.has(enums.Feature.MULTISELECT_ENABLED)),
        max: String(settings.max ?? 0),
      });
      frame.src = `${HOME}?${query}`;
      content.append(frame);
      this.#dialog.append(content);
      // Set by script, as the real library does, because it depends on the size of the window.
      Object.assign(this.#dialog.style, { left: '5%', top: '5%', width: '90%', height: '90%' });
      this.#background.style.opacity = '0.75';
      this.#background.hidden = true;
      this.#dialog.hidden = true;
      document.body.append(this.#background, this.#dialog);
      this.#receive = (event) => {
        if (event.origin !== 'https://docs.google.com' || event.data?.channel !== channel) return;
        if (event.data.response.action !== enums.Action.LOADED) this.setVisible(false);
        settings.callback?.(event.data.response);
      };
      addEventListener('message', this.#receive);
    }
    isVisible() {
      return !this.#dialog.hidden;
    }
    setVisible(visible) {
      this.#background.hidden = !visible;
      this.#dialog.hidden = !visible;
      return this;
    }
    dispose() {
      removeEventListener('message', this.#receive);
      this.#background.remove();
      this.#dialog.remove();
    }
  }

  class PickerBuilder {
    #settings = { views: [], features: new Set() };
    #set(name, value) {
      this.#settings[name] = value;
      return this;
    }
    addView(view) {
      this.#settings.views.push(typeof view === 'string' ? new DocsView(view) : view);
      return this;
    }
    build() {
      return new Picker(this.#settings);
    }
    disableFeature(feature) {
      this.#settings.features.delete(feature);
      return this;
    }
    enableFeature(feature) {
      this.#settings.features.add(feature);
      return this;
    }
    hideTitleBar() {
      return this;
    }
    setAppId(id) {
      return this.#set('appId', id);
    }
    setCallback(callback) {
      return this.#set('callback', callback);
    }
    setDeveloperKey() {
      return this;
    }
    setLocale() {
      return this;
    }
    setMaxItems(max) {
      return this.#set('max', max);
    }
    setOAuthToken(token) {
      return this.#set('token', token);
    }
    setOrigin(origin) {
      return this.#set('origin', origin);
    }
    setSelectableMimeTypes(types) {
      return this.#set('types', types);
    }
    setSize() {
      return this;
    }
    setTitle(title) {
      return this.#set('title', title);
    }
  }

  window.gapi = {
    load(names, options) {
      if (names !== 'picker') throw new Error(`gapi.load("${names}") is not modelled by the fake`);
      window.google ??= {};
      window.google.picker = { ...enums, DocsView, Picker, PickerBuilder };
      setTimeout(() => {
        if (typeof options === 'function') options();
        else options?.callback?.();
      }, 0);
    },
  };
})();
