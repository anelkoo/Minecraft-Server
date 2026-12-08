// From 21st.dev, Background Snippets by Julien Thibeaut (@ibelick): "Background Grid Masked Dark Gray"
// with a soft top glow like "Background Radial Dark Purple", tinted in the theme's green.
// Static CSS gradients only: painted once, no JS, no animation.
export function BackgroundGrid() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[32rem]">
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f2e_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f2e_1px,transparent_1px)] bg-[size:14px_24px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_75%,transparent_110%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,oklch(0.723_0.192_149.6/0.15),transparent)]" />
    </div>
  )
}
