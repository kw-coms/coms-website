export default function PageShell({ children, wide = false, full = false, transition = true, frame = wide }: {
  children: React.ReactNode
  wide?: boolean
  full?: boolean
  transition?: boolean
  /** The shared page frame (styles/page-frame.css). Off for the narrow cards (login, gates) and screens with a layout of their own. */
  frame?: boolean
}) {
  return (
    <div className="apple-route relative min-h-screen bg-[var(--app-bg)] text-[var(--app-text)] selection:bg-[var(--app-accent-soft)] selection:text-[var(--app-text)]">
      <div className="coms-page-backdrop pointer-events-none absolute inset-0" />
      <main className={`apple-page-shell-main ${frame ? 'page-frame' : ''} ${full ? 'apple-page-shell-main-full' : ''} relative mx-auto flex min-h-screen min-w-0 px-4 sm:px-6 ${full ? 'items-start pt-20 pb-16' : 'items-center justify-center py-24'} ${wide ? 'max-w-7xl' : 'max-w-4xl'}`}>
        <div className={`${transition ? 'page-transition' : ''} mx-auto w-full min-w-0 ${wide ? 'max-w-6xl' : 'max-w-xl'}`}>{children}</div>
      </main>
    </div>
  )
}
