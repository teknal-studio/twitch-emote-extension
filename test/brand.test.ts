import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Read from disk: the test runner does not hand stylesheets to tests as text.
const css = readFileSync('src/popup/styles.css', 'utf8');
const entry = readFileSync('src/popup/main.tsx', 'utf8');
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = withoutComments.match(new RegExp(`(?:^|})\\s*${escaped}\\s*{([^}]*)}`));
  if (!match) throw new Error(`No rule for ${selector}`);
  return match[1];
}

const darkTokens = rule(':root');
const lightTokens = withoutComments.match(/prefers-color-scheme:\s*light\)\s*{\s*:root\s*{([^}]*)}/)![1];

// The TEKNAL STUDIO brand guide, as far as a stylesheet can be held to it.
describe('brand: palette', () => {
  it('defines the four brand colours with the guide\'s values', () => {
    expect(darkTokens).toMatch(/--violet:\s*#6d24ee;/i);
    expect(darkTokens).toMatch(/--aqua:\s*#12eedb;/i);
    expect(darkTokens).toMatch(/--ink:\s*#0b0b12;/i);
    expect(darkTokens).toMatch(/--off-white:\s*#f4f4f8;/i);
  });

  it('uses the gradient stops from the guide, violet to aqua', () => {
    const gradient = darkTokens.match(/--gradient:\s*([^;]+);/)![1].toLowerCase().replace(/\s+/g, ' ');
    expect(gradient).toContain('#6d24ee 0%, #682ded 10%, #5c48ea 27%, #4874e6 50%, #2eafe0 76%, #12eedb 100%');
  });

  it('dark is Off-white on Ink with aqua accents; light is Ink on Off-white with violet accents', () => {
    expect(darkTokens).toMatch(/--surface:\s*var\(--ink\);/);
    expect(darkTokens).toMatch(/--text:\s*var\(--off-white\);/);
    expect(darkTokens).toMatch(/--highlight:\s*var\(--aqua\);/);
    expect(lightTokens).toMatch(/--surface:\s*var\(--off-white\);/);
    expect(lightTokens).toMatch(/--text:\s*var\(--ink\);/);
    expect(lightTokens).toMatch(/--highlight:\s*var\(--violet\);/);
  });

  it('never sets text in violet directly: violet on Ink is below 3:1', () => {
    // Text accents go through --highlight, which is aqua on Ink. Violet is for fills.
    expect(withoutComments).not.toMatch(/(?:^|[;{\s])color:\s*var\(--(?:violet|accent|accent-strong)\)/);
    expect(withoutComments).not.toMatch(/(?:^|[;{\s])color:\s*#6d24ee/i);
  });

  it('never puts white text on aqua (1.5:1): the flash is Ink on Aqua', () => {
    const flash = rule('.row-flash');
    expect(flash).toMatch(/background:\s*var\(--aqua\);/);
    expect(flash).toMatch(/(?:^|[;\s])color:\s*var\(--ink\);/);
  });

  it('filled buttons are violet with white text (6.7:1)', () => {
    expect(darkTokens).toMatch(/--accent:\s*var\(--violet\);/);
    expect(darkTokens).toMatch(/--on-accent:\s*#ffffff;/i);
    expect(rule('.btn-primary')).toMatch(/background:\s*var\(--accent\);\s*color:\s*var\(--on-accent\);/);
  });
});

describe('brand: type', () => {
  it('sets body text in Atkinson Hyperlegible Next at 0.01em and display text in Chakra Petch', () => {
    expect(darkTokens).toMatch(/--font-body:\s*"Atkinson Hyperlegible Next"/);
    expect(darkTokens).toMatch(/--font-display:\s*"Chakra Petch"/);
    const base = rule('html, body');
    expect(base).toMatch(/var\(--font-body\)/);
    expect(base).toMatch(/letter-spacing:\s*0\.01em;/);
  });

  it('sets titles and section headings as the guide\'s subheading: medium, uppercase, 0.16em', () => {
    for (const selector of ['.title', '.grid-heading']) {
      const declarations = rule(selector);
      expect(declarations).toMatch(/font:\s*500 [^;]*var\(--font-display\)/);
      expect(declarations).toMatch(/letter-spacing:\s*0\.16em;/);
      expect(declarations).toMatch(/text-transform:\s*uppercase;/);
    }
  });

  it('bundles the fonts with the extension and loads nothing from the network', () => {
    for (const file of [
      '@fontsource/chakra-petch/latin-500.css',
      '@fontsource/chakra-petch/latin-600.css',
      '@fontsource/atkinson-hyperlegible-next/latin-400.css',
      '@fontsource/atkinson-hyperlegible-next/latin-600.css',
    ]) {
      expect(entry).toContain(`import '${file}';`);
      // The file exists in the installed package, so the import cannot silently break.
      expect(readFileSync(`node_modules/${file}`, 'utf8')).toContain('@font-face');
    }
    expect(css).not.toMatch(/@import|url\(\s*["']?(?:https?:)?\/\//i);
  });

  it('does not use Bicubik, whose web licence the guide calls unclear', () => {
    expect(css.toLowerCase()).not.toContain('bicubik');
  });
});

describe('brand: layout rules the popup depends on', () => {
  it('draws the gradient rule under every header', () => {
    expect(rule('.header::after')).toMatch(/background:\s*var\(--gradient\);/);
  });

  it('keeps the popup at the size Chrome is told to open', () => {
    expect(rule('body')).toMatch(/width:\s*380px;\s*height:\s*560px;/);
    expect(rule('.popup')).toMatch(/width:\s*380px;\s*height:\s*560px;/);
  });

  it('floats the flash over the row instead of placing it in the layout, and lets clicks through', () => {
    const flash = rule('.row-flash');
    expect(flash).toMatch(/position:\s*absolute;/);
    expect(flash).toMatch(/top:\s*50%;\s*left:\s*50%;/);
    expect(flash).toMatch(/pointer-events:\s*none;/);
    expect(rule('.row')).toMatch(/position:\s*relative;/);
  });

  it('stills the flash for people who ask for reduced motion', () => {
    expect(withoutComments).toMatch(/prefers-reduced-motion:\s*reduce\)\s*{\s*\.row-flash\s*{\s*animation:\s*none;/);
  });

  it('centres a full-height drag handle with a grip larger than the icons', () => {
    const handle = rule('.row-handle');
    expect(handle).toMatch(/align-items:\s*center;/);
    expect(handle).toMatch(/justify-content:\s*center;/);
    expect(rule('.row')).toMatch(/align-items:\s*stretch;/);
    const size = Number(rule('.row-handle svg').match(/width:\s*(\d+)px/)![1]);
    expect(size).toBeGreaterThan(16);
  });

  it('opens a visible landing slot before or after the row under the pointer', () => {
    const slot = withoutComments.match(/\.row\.drop-before::before,\s*\.row\.drop-after::after\s*{([^}]*)}/)![1];
    expect(slot).toMatch(/border:\s*2px dashed var\(--highlight\);/);
    expect(Number(slot.match(/height:\s*(\d+)px/)![1])).toBeGreaterThanOrEqual(28);
    expect(rule('.row.drop-before::before')).toMatch(/order:\s*-1;/);
    expect(rule('.row.drop-after::after')).toMatch(/order:\s*1;/);
  });

  it('shows keyboard focus on every control', () => {
    expect(rule(':focus-visible')).toMatch(/outline:\s*2px solid var\(--highlight\);/);
  });
});
