# agentation-extension

Private Chrome/Brave extension that mounts the Agentation toolbar and inspect
panel on the local Holistics app (`http://localhost:3000` or
`http://127.0.0.1:3000`). Not published: it's loaded unpacked from `dist/`.

It renders `AgentationWithInspectPanel` from `packages/vue-agentation`, the
same component the prototype app uses, so a change to the package shows up in
both.

## Run

Develop in a checkout of the Agentation repository (`thangkimle/agentation`):

```sh
pnpm dev:extension    # from the repository root; rebuilds on every save, keep running
```

Then, once per browser:

1. Open `chrome://extensions` (Brave: `brave://extensions`).
2. Turn on **Developer mode**.
3. **Load unpacked** → pick `packages/agentation-extension/dist` in that checkout.

The BB `agentation-draw` plugin loads the same `dist/page.js`. Its default path is
`~/agentation/packages/agentation-extension/dist/page.js`; set its bundle path to this checkout.

While `dev` runs, saving a file in `src/` or in `vue-agentation` rebuilds
`dist/`, and the open localhost:3000 tab reloads itself within about a second
with the new build. Edits to `public/` (manifest, bridge, background) need one
click on **Reload** in the extensions page.

`pnpm build:extension` makes a one-off production build
(smaller, no auto-reload).

## Use

- On localhost:3000, the extension's toolbar button turns Agentation on or off.
- On any other http(s) site, click the button to enable Agentation for that
  site only: Chrome asks for access to that site, then the toolbar mounts and
  stays on for it across visits. Click again to remove it. The badge shows
  `on` on enabled sites.
- On the page: **Shift+Option+A** opens or closes the toolbar, **E** opens
  the inspect panel, **D** enters Draw mode. Copy the output and paste it into
  Claude Code in `~/holistics`.
- Draw mode freezes the page as a screenshot and docks a layers panel on the
  left. Pick a tool (**V** select, **M** marquee, **D**/**P** pen, **R**
  rectangle, **O** ellipse, **L** line, **A** arrow, **T** text, **Z** zoom),
  draw, then Copy from the toolbar: the clipboard gets a PNG of the drawing and
  a list naming the page element under each mark. Space-drag pans, Cmd+wheel
  zooms. Leaving with marks asks to keep, discard or copy them.
- **M** draws a pixel selection on the selected raster layer (the screenshot if
  none is selected). Drag inside to move it, drag a handle to resize it, click
  outside to clear it; each change undoes. With **V**, dragging while a
  selection exists lifts its pixels into a new layer and leaves a hole behind.
  **Cmd+J** copies the area to a new layer in place, **Cmd+D** deselects,
  **Delete** leaves a hole, **Cmd+X/C/V** cut, copy and paste the area.

## Markdown files

Agentation renders a Markdown file before it mounts. Each note then names the
file and lines it came from, for example `**Source:** /path/plan.md:7-9`, so an
agent edits the right part of the `.md` file.

- **Chrome or Brave:** open the file as `file:///…/plan.md`. The extension
  matches `.md`, `.markdown` and `.mdx`. Once, turn on **Allow access to file
  URLs** in the extension's details page; Chrome gives no file access without it.
- **BB Browser tab or file preview:** the `agentation-draw` plugin serves the
  page from `/api/v1/plugins/agentation-draw/http/markdown?path=<absolute path>`.
  Pick **Markdown (Agentation)** as the opener for `.md` in Settings → Files, or
  right-click a file link → Open with. The page reloads when the file changes.
- Images with relative paths do not show yet.

## How it's built

| File | Runs in | Does |
|---|---|---|
| `src/page.ts` → `dist/page.js` | page main world | mounts the toolbar; main world is required to read Vue's `__vueParentComponent` |
| `public/site-bridge.js` | isolated content script | on/off state only, registered per site on demand |
| `public/bridge.js` | isolated content script | injects `page.js` as a `<script>`; on/off state from `chrome.storage`; dev auto-reload |
| `public/frame-agent.js` | isolated content script, every frame | describes a sandboxed iframe's DOM to the toolbar over `postMessage` |
| `public/background.js` | service worker | toolbar button |

`page.js` is injected rather than listed as a content script on purpose:
Chrome reads an unpacked extension's files from disk, so a tab reload always
runs the latest build and the extension never has to reload itself.

All toolbar CSS is inlined into `page.js` and injected on mount. There's no
shadow root: the toolbar teleports tooltips, dropdowns and its click shield to
`<body>`, the same as in the prototype app.

Pages that mount their own Agentation (the prototype app in dev, on
localhost:3000) would show a second toolbar on top of this one. While the
extension is on, `page.ts` hides that copy and makes it inert, and swallows its
Cmd/Ctrl+Shift+F toggle, so the extension's toolbar is the only one in use.
Turning the extension off brings the page's copy back.

Sandboxed iframes (`sandbox` without `allow-same-origin`, for example a
`srcdoc` preview) have an opaque origin, so the page cannot read them. Chrome
still injects `frame-agent.js` into them, because it is registered with
`match_origin_as_fallback` (static in `manifest.json`, `matchOriginAsFallback`
in `background.js` for enabled sites), and an isolated-world script ignores the
frame's CSP and sandbox. The agent sends the frame's tags, attributes, text,
layout flags and rects; the toolbar rebuilds them as an inert mirror document
(`vue-agentation/src/utils/remote-frame.ts`), so hover, click, marquee and
saved selectors (`iframe >>> button`) work on elements inside the frame. The
sandbox is untouched, and a script inside the frame can send the same
messages, so the toolbar treats them as untrusted. Limits: only iframes
directly in the top document, no screenshot for those elements, and the
inspect panel's style edits change the mirror, not the frame.

Not available here: the Cloudflare feedback overlay and the open-in-editor
link, which need the prototype app's server.

Draw's screenshot, like the other screenshot paths, fetches cross-origin images
through the host app's `/api/img-proxy`. Where that route is missing, cross-origin
images may not appear in the capture.
