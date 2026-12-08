import {staticFile} from 'remotion';

export function mediaDuration(src: string, type: 'video' | 'audio', signal: AbortSignal): Promise<number> {
  const {promise, resolve, reject} = Promise.withResolvers<number>();
  const media = document.createElement(type);
  const cleanup = () => {
    media.onloadedmetadata = null;
    media.onerror = null;
    signal.removeEventListener('abort', aborted);
    media.removeAttribute('src');
    media.load();
  };
  const aborted = () => { cleanup(); reject(new Error('Media probe cancelled')); };
  media.onloadedmetadata = () => { const seconds = media.duration; cleanup(); resolve(seconds); };
  media.onerror = () => { cleanup(); reject(new Error(`Cannot load public/${src}; supply a finalized supported local asset`)); };
  if (signal.aborted) { aborted(); return promise; }
  signal.addEventListener('abort', aborted, {once: true});
  media.preload = 'metadata';
  media.src = staticFile(src);
  return promise;
}
