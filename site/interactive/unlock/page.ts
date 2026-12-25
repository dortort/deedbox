import type { InteractivePage } from '../../layout.ts';

export default {
  title: 'Unlock a document',
  policy: 'offline',
  body: `<h1>Unlock a document</h1>
<p>Somebody has sent you a document that Deedbox has locked. Its name starts with “Deedbox share” and ends in “.dbx”. Download it first, then choose it here.</p>
<p class="muted">Everything happens in this browser. This page cannot send anything, so neither the document nor the passphrase leaves your device. It also works without a connection.</p>
<noscript><p>This page needs JavaScript to unlock the document.</p></noscript>
<form class="unlock" data-unlock hidden novalidate>
<div class="drop" data-drop>
<label for="file">Locked file</label>
<input id="file" type="file" required aria-describedby="file-help file-error">
<p id="file-help" class="muted">Choose the file, or drop it here.</p>
<p id="file-error" class="error" role="alert"></p>
</div>
<div>
<label for="passphrase">Passphrase</label>
<input id="passphrase" type="text" required autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="passphrase-help passphrase-error">
<p id="passphrase-help" class="muted">You get it from the person who sent the link. Small letters and missing hyphens do not matter.</p>
<p id="passphrase-error" class="error" role="alert"></p>
</div>
<button class="button" type="submit">Unlock and save</button>
<div data-progress hidden><label for="progress">Unlocking the document</label><progress id="progress"></progress></div>
<div class="done" role="status" data-done></div>
</form>
<p data-framed hidden>Another site shows this page inside its own. <a href="/unlock/" target="_blank" rel="noopener">Open it by itself</a> to unlock a document.</p>`,
} satisfies InteractivePage;
