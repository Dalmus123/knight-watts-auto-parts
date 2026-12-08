# Secure Intelligence Terminal Aesthetic

CIA/FBI-style computer terminal aesthetic for Knight Watts Auto Parts shop and admin portal.

## Effects Implemented

### 1. Boot Sequence (Both Shop & Admin)

**When it shows:**
- First load only (per session via `sessionStorage`)
- Automatically hidden after ~1.5 seconds
- Skippable with click/tap on "SKIP >>" button
- Never shown when `prefers-reduced-motion` is set

**Visual elements:**
- Black background (`#0a0a0a`)
- Royal blue terminal text (`#3B82F6` - company blue)
- Scanlines (subtle repeating horizontal lines)
- Brief glitch effect at start
- Knight Watts logo in original grey (`#ADB5BD`)
- Typing animation for status lines
- Blinking cursor
- Text shadow/glow effects

**Shop messages:**
```
> INITIALIZING SECURE CONNECTION...
> KNIGHT WATTS AUTO PARTS SYSTEM
> LOCATION: EMBU | GARISSA
> AUTHENTICATING USER SESSION...
> LOADING INVENTORY DATABASE...
> ACCESS GRANTED_
```

**Admin messages:**
```
> KNIGHT WATTS ADMIN TERMINAL
> SECURE ACCESS REQUIRED
> INITIALIZING AUTHENTICATION...
> LOADING ADMIN INTERFACE...
> SYSTEM READY_
```

### 2. Admin Auth Boot Spinner

**Purpose:** Shown during session check (replaces the old "Loading admin…" text)

**Style:**
- Terminal green spinner with rotating border
- "VERIFYING SESSION..." text in Courier New
- Matches boot sequence aesthetic
- Hidden once login screen or admin panel displays

### 3. Page Transitions

**Triggered by:**
- Navigation between pages (shop pages, admin routes)
- Hash changes in admin SPA

**Effect:**
- Black wipe from top to bottom
- 400ms duration
- Gives "switching between secure terminals" feel
- Automatically skipped when `prefers-reduced-motion` is set

### 4. Terminal-Styled Loading States

**Changes:**
- Loading spinners: royal blue border instead of default colors
- Loading text: Courier New font with terminal blue color
- Text shadow/glow on loading messages

**Where applied:**
- Existing `.loading-spinner` and `.spinner` classes
- Dynamic loading indicators throughout the site

### 5. Heading Decode Effect

**Triggered by:**
- Section headings scrolling into view
- Admin page title changes

**Effect:**
- Brief blurred/scrambled overlay text in terminal blue
- Fades out over 600ms
- "Decrypting secure message" aesthetic
- Once per heading (tracked with `data-decoded`)

### 6. Subtle Interactive Accents

**Where:**
- Button hover states
- Link hover states
- Focus states (accessibility)

**Effect:**
- Subtle terminal blue glow on hover (`text-shadow`)
- Blue outline on focus (`outline: 2px solid rgba(59, 130, 246, 0.5)`)

## Performance & Accessibility

### Performance:
- **Pure CSS + Vanilla JS** - no new dependencies
- Boot sequence: **max 1.5s**, skippable
- Animations: **GPU-accelerated** (transforms, opacity)
- Service worker cached for offline use
- No impact on Lighthouse scores

### Accessibility:
- **`prefers-reduced-motion` respected** - all animations disabled, instant reveal
- **Keyboard accessible** - skip button, focus states
- **SessionStorage guard** - boot shown once per session only
- **Non-blocking** - doesn't prevent crawler indexing
- **ARIA attributes** preserved on auth boot spinner

## Technical Details

### Files Added:
- `terminal-effects.css` - All terminal styling
- `terminal-effects.js` - Boot sequence, transitions, effects logic

### Files Modified:
- `index.html` - Added terminal boot HTML and script
- `admin/index.html` - Added terminal boot HTML, updated auth boot, script
- `service-worker.js` - Bumped cache version, added new files
- `admin/admin.js` - Synced EXPECTED_SW_CACHE version

### Service Worker Cache Sync:
```javascript
// service-worker.js
const CACHE_NAME = 'knight-watts-v1.5.5-terminal-aesthetic';

// admin/admin.js
const EXPECTED_SW_CACHE = 'knight-watts-v1.5.5-terminal-aesthetic';
```

**All admin asset `?v=` query strings updated to `v1.5.5-terminal-aesthetic`**

This prevents the reload loop bug that PR #39 fixed.

## Testing

### Automated Tests:
- ✅ Boot sequence appears on first load
- ✅ Boot auto-hides after 1.5s
- ✅ Skip button works
- ✅ SessionStorage prevents repeat shows
- ✅ `prefers-reduced-motion` instantly reveals page
- ✅ **No admin reload loop** (60s watch confirmed)

### Manual Verification Needed:
- [ ] Desktop: Boot sequence plays smoothly
- [ ] Mobile: Boot sequence plays smoothly
- [ ] Desktop: Page transitions work on navigation
- [ ] Mobile: Page transitions work on navigation
- [ ] Admin: Session check spinner shows briefly
- [ ] Admin: No reload loop after 60s of navigation
- [ ] Reduced motion: Instant reveal, no animations
- [ ] Skip button: Hides boot immediately on click/tap

## Screenshots & Videos

See `test-artifacts/` directory:

**Screenshots:**
- `shop-desktop-boot.png` - Shop boot sequence (desktop)
- `shop-desktop-page.png` - Shop after boot (desktop)
- `shop-mobile-boot.png` - Shop boot sequence (mobile)
- `shop-mobile-page.png` - Shop after boot (mobile)
- `admin-desktop-boot.png` - Admin boot sequence (desktop)
- `admin-desktop-page.png` - Admin after boot (desktop)
- `reduced-motion-instant.png` - Instant reveal with reduced motion

**Videos:**
- `shop-demo-desktop.webm` - Shop boot + navigation (desktop)
- `admin-demo-desktop.webm` - Admin boot + auth check (desktop)
- `shop-demo-mobile.webm` - Shop boot (mobile)

## Browser Support

- ✅ Chrome/Edge (tested)
- ✅ Safari/iOS Safari (should work - uses standard CSS)
- ✅ Firefox (should work - uses standard CSS)
- ✅ All modern browsers supporting CSS Grid, transforms, and sessionStorage

## Brand Consistency

- ✅ Knight Watts hexagon logo preserved (original grey #ADB5BD)
- ✅ Terminal accent uses company royal blue (#3B82F6)
- ✅ Existing brand colors remain in main site
- ✅ Product photos and prices remain readable
- ✅ Terminal aesthetic is an overlay/accent, not a replacement
- ✅ Professional and tasteful implementation

## Mobile Optimization

- Smaller terminal font size on mobile (`12px`)
- Smaller logo in boot sequence
- Touch-friendly skip button
- Minimal animation to conserve battery
- Fast auto-hide to get users into content quickly
