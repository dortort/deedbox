/** Starts a module worker that inherits this page's content security policy, which a worker loaded from a URL does not. */
export function spawnWorker(url: string | URL): Worker {
  const target = JSON.stringify(new URL(url, document.baseURI).href);
  const source = `import ${target};\nURL.revokeObjectURL(location.href);`;
  const start = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  return new Worker(start, { type: 'module' });
}
