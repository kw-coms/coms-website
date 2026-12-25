// One lock for every layer that covers the page. Layers overlap (a confirmation over a photo), so the page
// scrolls again only when the last one closes, in whatever order they close.
let holders = 0
let before = { overflow: '', gutter: '' }

/** Stops the page behind a dialog from scrolling. Returns the release, which is safe to call twice. */
export function lockPageScroll(): () => void {
  const root = document.documentElement
  if (holders === 0) {
    before = { overflow: document.body.style.overflow, gutter: root.style.scrollbarGutter }
    // Where the scrollbar takes up width, keep that width: the page would jump sideways otherwise.
    if (window.innerWidth > root.clientWidth) root.style.scrollbarGutter = 'stable'
    document.body.style.overflow = 'hidden'
  }
  holders += 1
  let held = true
  return () => {
    if (!held) return
    held = false
    holders -= 1
    if (holders > 0) return
    document.body.style.overflow = before.overflow
    root.style.scrollbarGutter = before.gutter
  }
}
