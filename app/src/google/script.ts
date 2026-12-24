import { GoogleError } from './http.ts';

const loaded = new Map<string, Promise<void>>();

/** Loads each address once; a failed load can be tried again. */
export function loadScript(src: string): Promise<void> {
  let loading = loaded.get(src);
  if (!loading) {
    loading = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.addEventListener('load', () => resolve());
      script.addEventListener('error', () => {
        script.remove();
        loaded.delete(src);
        reject(new GoogleError('offline', 0, 'script'));
      });
      document.head.append(script);
    });
    loaded.set(src, loading);
  }
  return loading;
}
