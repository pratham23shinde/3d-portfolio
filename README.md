# Prathamesh Shinde · Portfolio

A one-page portfolio with a 3D presenter, Pratham (built on Mixamo's "Joe" character),
who lives on top of the page.
He drops in from above, walks along headings, climbs cards, sits wherever you click,
and falls off when he's poked too often or dragged and dropped. Built with Vite, plain
JavaScript and three.js.

## Commands

```sh
npm install
npm run dev          # local server with hot reload
npm run build        # production build into dist/
npm run preview      # serve dist/ to check the build
npm run pack-clips   # rebuild the animation clips from model-source/clips (see below)
```

`dist/` is a static site (about 7 MB, most of it the model and clips) and can be hosted
anywhere at the domain root: Vercel, Netlify, or a `username.github.io` repository. The
asset paths start with `/`, so hosting under a sub-path (a project GitHub Pages site)
would need Vite's `base` option and those paths updated.

## Layout

```
index.html                 the page: hero, about, platform, projects, tools, experience, contact
src/
  main.js                  the presenter: model loading, route finding over the page,
                           animation, drag and fall physics, the silk pull effect,
                           and the project cards (PROJECTS)
  motion.js                page motion: reveals, count-ups, active nav, card spotlight
  style.css                all styles
public/
  models/presenter/joe.glb       the character (3 MB, converted from Mixamo's 55 MB FBX)
  models/presenter/clips/*.clip  animation clips, keyframes only (about 3 MB in all)
  icons/                         tool and social icons
  photo.jpg, photo-800.jpg       portrait
  favicon.svg
scripts/
  pack-clips.mjs           turns Mixamo FBX clips into .clip files
  recolor-suit.py          dyes Joe's navy suit plum to match the photo (Python, Pillow)
model-source/              source files, not shipped and not in git
  joe.fbx                  the original Mixamo character
  joe-navy.glb             joe.glb before the suit was recoloured
  clips/*.fbx              the original Mixamo animations
```

## Interacting with Pratham

- **Click** a heading, card, tile or the portrait: he walks, hops or climbs there and sits
  where you clicked. He stays 10 seconds after you stop moving, then wanders.
- **Nav and sidebar links**: he rides along with the page as it scrolls. Going down the
  page he is carried off the top, then drops in onto the section's heading, lands flat
  (Fall Flat), gets up (Hard Landing) and sits down. Going up he is carried off the
  bottom and climbs back up onto the heading. If the section is
  already on screen, he just walks or climbs over to its heading.
- **Poke him** 4 times quickly: he falls off the screen and climbs back up.
- **Drag and drop him**: he dives; landing on something, he falls flat and gets up.
- **Leave him alone** for a few seconds and he plays with the page: he stomps on the
  card he stands on, kneels and tugs or presses it, or (with the kick clip) kicks the
  one next to him. Cards and text are on springs, so they give and bounce back. His
  landings dent whatever he lands on too.
- **Leave the page idle for 25 seconds** and he gives a tour: he goes to the
  statement, the platform, the projects, the tools, the experience and the contact
  buttons. Going down to the next stop he jumps down into it (Jumping Down) instead of
  falling; going up he climbs, as with the sidebar. He highlights each one and says a line about it. Scrolling, clicking, a key
  or the *End tour* button stops it; he won't start another for 3 minutes.
- **The avatar switch** (top right) sends him away or brings him back; the choice is remembered. Visitors whose system
  asks for reduced motion start with him hidden.

## Adding or changing an animation

1. Download the clip from Mixamo as FBX (*With Skin* is fine; the mesh is stripped).
2. Put it in `model-source/clips/`, e.g. `wave.fbx`.
3. Run `npm run pack-clips`; it writes `public/models/presenter/clips/wave.clip`.
4. Add it to `ANIMATION_FILES` or `OPTIONAL_FILES` in `src/main.js`
   (`wave: "wave.clip"`), and map a mode to it in `ACTION_FOR`.

Three slots are already wired up and used as soon as their file exists:
`wave.clip` (greets you at tour stops), `talk.clip` (while he explains a stop) and
`kick.clip` (unlocks the kick during play). Without them he uses idle and the other moves.

A `.clip` file is a small binary: a JSON header (clip name, duration, track names and
sizes) followed by the keyframes as Float32. Tracks that never change are kept as a
single key.

## Credits

- Character and animations: [Mixamo](https://www.mixamo.com) (Adobe).
- 3D: [three.js](https://threejs.org). Fonts: Bricolage Grotesque and Inter (Google Fonts).
