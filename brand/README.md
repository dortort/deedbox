# Deedbox brand

The logo is the "Drop-in d": a lowercase d whose bowl is a sturdy rounded box and whose stem is a dog-eared page sliding into it, beside the word "deedbox" drawn to match. These files are the originals. Copy them; never recolour, redraw, stretch, outline or rearrange them.

## Which file goes where

| File | Use | In this repository |
|---|---|---|
| `logo.svg` | Horizontal lockup. The ink is `currentColor`, the page is gold. | Inlined in the website header (`site/layout.ts`), the app's plain pages (`app/src/ui/Logo.tsx`) and the extension's popup, so the ink follows the theme. At the top of `README.md` on a light background. |
| `logo-reversed.svg` | Lockup with light ink, for dark backgrounds. | `README.md` in GitHub's dark mode. |
| `logo-mono.svg` | One colour, for one-ink printing, embossing and places that forbid an accent. | Not used yet. |
| `logo-stacked.svg` | Mark above the word, for square-ish spaces. | Not used yet. |
| `mark.svg` | The symbol alone, one colour (`currentColor`), inside the central 60%. Source for app icons. | Not used yet. |
| `favicon.svg` | Gold tile, paper page, ink box, drawn for 16 to 32 px. | `app/public/icon.svg`, beside the household's name in the app, and the extension's icons. |
| `avatar.svg` | Square avatar with its own background, safe for a round crop. | Its 512 px render is the website's social picture (`site/public/avatar.png`) and the app's 512 px and maskable icons: the art stays inside the circle Android keeps. |
| `colors.tokens.json` | The brand colours as Design Tokens (DTCG 2025.10). | The source of the palette in `app/src/ui/tokens.css`. |

Rendered files from the same kit: `app/public/icon-180.png`, `icon-192.png`, `icon-512.png` and `icon-maskable-512.png`; `app/public/favicon.ico` and `site/public/favicon.ico`; `extension/icons/*.png`, rendered from `favicon.svg`, with the 128 px icon drawn at 96 px inside a transparent border as the Chrome Web Store asks.

## Clear space and size

- Keep clear space of a quarter of the logo's height on every side. Nothing else enters it.
- The horizontal logo is at least 24 px tall on a screen and 8 mm in print.
- The mark is at least 16 px. Below 32 px, use `favicon.svg`, which is drawn for small sizes.
- Use `logo-mono.svg` where only one colour is possible, and `logo-reversed.svg` on a dark background.

## Colours

| Name | Hex | Where |
|---|---|---|
| Ink | `#1F1B16` | The box of the mark, the word, and text: `--text` in the light theme. |
| Gold | `#E2B352` | Tiles and avatars, and `--accent` in the dark theme. |
| Deep gold | `#D9A036` | The page in the lockup. |
| Fold | `#A87619` | The folded corner of the page. |
| Paper | `#FBF4E4` | The page on the tile, and the warm neutrals of the interface. |

Gold is too light to be text on paper. In the light theme a deep gold-brown, `#835A0E`, carries links, selected items and the main buttons as `--accent`; in the dark theme the brand gold itself does, with ink on it. The neutrals (`--bg`, `--surface`, `--sunken`, `--line`, `--outline`, `--muted`) are paper and ink mixed. Warnings are burnt orange, not amber, so that they never look like the accent. `app/src/ui/tokens.css` has every value, and `site/styles/site.css` copies the ones the website uses.

## Provenance

- Concept 5 of round 1 of a logo exploration (`r1-c-b-drop-in`), drawn on 24 December 2026 by Claude (claude-fable-5-2, high effort).
- Finished by the same model on 26 December 2026, and exported as a kit the same day.
- The letters are drawn outlines. No font is used, so no font licence applies.

## Legal note

This logo was made by AI models. In the US, purely AI-generated artwork has weak or no copyright protection (US Copyright Office, _Copyright and Artificial Intelligence, Part 2: Copyrightability_, January 2025; the Supreme Court denied certiorari in _Thaler v. Perlmutter_ on 2 March 2026). Before relying on copyright, have a person make meaningful creative changes and keep a record of them. Trademark rights are separate: run a trademark clearance search for the name and the mark in your markets before filing or launch.

This folder states no licence for the logo.
