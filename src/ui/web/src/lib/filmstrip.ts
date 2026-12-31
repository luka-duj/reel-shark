/** Limit competing decoder processes and discard off-screen work before it starts. */
export function observeFilmstrip(viewport: HTMLElement) {
  const pending = new Set<HTMLImageElement>();
  const active = new Set<HTMLImageElement>();
  const finish = (event: Event) => {
    const image = event.currentTarget as HTMLImageElement;
    image.removeEventListener('load', finish);
    image.removeEventListener('error', finish);
    active.delete(image);
    pump();
  };
  function pump() {
    for (const image of pending) {
      if (active.size >= 2) break;
      pending.delete(image);
      const src = image.dataset.thumb;
      if (!src || image.getAttribute('src') === src) continue;
      active.add(image);
      image.addEventListener('load', finish);
      image.addEventListener('error', finish);
      image.src = src;
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const image = entry.target as HTMLImageElement;
        if (entry.isIntersecting) pending.add(image);
        else pending.delete(image);
      }
      pump();
    },
    { root: viewport, rootMargin: '0px 72px' },
  );
  for (const image of viewport.querySelectorAll<HTMLImageElement>('img[data-thumb]')) {
    observer.observe(image);
  }
  return () => {
    observer.disconnect();
    pending.clear();
    for (const image of active) {
      image.removeEventListener('load', finish);
      image.removeEventListener('error', finish);
    }
  };
}
