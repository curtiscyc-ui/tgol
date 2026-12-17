# The Game of Life

Open index.html in a recent browser. The launch page and downloads.html are static files. No build step, external fonts, analytics, or network connection is needed to view them. GitHub links and binary downloads require internet access.

## Guided tour

The hero introduces the offline planner. The title fades with its period as the clock counts up to 09:20 and the dashboard comes into view. FILM-3 then travels between the three project views. Study shows how to revisit a mistake. The download action is at the end of the page.

- Edit the story text and cinema tickets in index.html. tour.css styles the scroll cue, progress indicator, focus label, tickets, and animated annotations.
- main.js passes scroll progress to story.js. FILM-3 uses the card regions in frames, measured on 1000-pixel-wide versions of the three captures. Update those regions and the Timeline path in index.html if the screenshots change.
- story.css and story.js handle responsive positioning, reduced motion, contrast, and keyboard focus. Off-stage controls become inert during animated transitions. Use Page Down or Space to scroll between scenes. The Mac chooser is a native disclosure in downloads.html.
- finale.js enables the download link when the final scene settles. With reduced motion the link sits in the static final section. The downloads page remains directly accessible by URL.

## Scroll pacing

The six distances in prism.css control the clock, dashboard transition, project views, flight into Study, Study hold and finale. Each 100svh adds one small viewport of native scrolling. Changing the distances does not change the wheel, touch or keyboard behavior. The reduced-motion layout skips the extra scroll distance.

## Rendering

- main.js skips unchanged animation stages and pauses offscreen layers. Frame geometry is refreshed after font load, resize and motion preference changes.
- prism.css uses a sliding crop, and flight.js moves fixed-size surfaces with transforms. The finale limits the size of the effect canvases. The full-resolution images in the screenshot viewer are unchanged.
- style.css uses simpler shadows and glass effects on small controls. The downloads background stays still.

## Editing

- index.html contains the launch sequence and image viewer.
- downloads.html links directly to the three v0.1.0-beta.4 ZIPs and their matching SHA-256 files. Check the public release when changing versions, sizes, requirements, and warnings.
- main.js drives the scroll sequence, controls, and glass displacement. style.css contains the layouts, animation, and reduced-motion rules. Chromium uses an SVG displacement field on the focus label and download panel. Other engines fall back to translucent blur.
- media contains original SVG artwork and lossless WebP captures of the public TGOL interface rendered at 4× pixel density with the fictional demo workspace and the class timetable. The open-day history was matched to the published dashboard. The full-view links open those 4× captures. Smaller displays can load the 2× variants. The project views crop out the title bar.
- DM Sans and DM Mono are self-hosted. Their licenses are in media.

Product source and release
https://github.com/curtiscyc-ui/tgol
https://github.com/curtiscyc-ui/tgol/releases/tag/v0.1.0-beta.4

The screenshot scenes use scenes.css and flow.css, three additional crops of the product images, and a procedural chrome coil rendered as coil.webp. The loupe follows scroll position or the mouse.

The section transitions use normal scroll positions. The handoff function in main.js sends the reveal radius and positions to flow.css. The reduced-motion layout shows the full sequence without pinning. Images come from TGOL revision cede364.


## Dashboard to Board
The first handoff uses two overlapping sticky sections in prism.css. The prism function in main.js measures their image boxes and drives the shared window, moving light and magnifier. Scroll down from the dashboard to see the transition, or back up to reverse it. The reduced-motion layout keeps the background colours continuous without the tilt or light sweep.

## Timeline to Study
Open index.html#timeline and scroll down. flight.js maps the nine bars from the timeline capture to a parabola, then animates the lens, contact points, and Study headline. flight.css and media/marble.webp provide the appearance. The motion reverses with scrolling and is bypassed when reduced motion is enabled.

## Study to All yours

Open index.html#study and scroll down. The period leaves the Study headline, draws a check against the opening clock, then joins the four plates. Click or tap the finished icon for a short second celebration. The reduced-motion layout shows the completed stack and the download link directly.

- finale.js paints the dial, marble, mark and particles, and sets the poses of the four SVG plates and the letters.
- finale.css controls the pinned section, the end frame and its responsive layout.
- media/cap.svg is the transparent top plate without the check. At the end of the sequence it gives way to media/glass.svg.


## Screenshot finale

Scroll from Study to see the six app views fan out from the checkmark. The screenshots are decorative and reuse existing media. Their angles, crops, and responsive spacing are in the .fanout rules in finale.css. The fan function in finale.js controls the stagger and spring as you scroll. Click the icon or focus it and press Enter to replay the celebration. Reduced motion uses a static composition.

## TGOL signature

The masthead and footer use the official TGOL lockup. The masthead retains the vector layer animation on hover and keyboard focus unless reduced motion is enabled. The favicon uses the official stacked checkmark.
