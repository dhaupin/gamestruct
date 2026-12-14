/**
 * site.config.js - THE site identity, authored once, read everywhere.
 *
 * Follows the coreforge house template: this is the one file an adopter edits
 * for identity. The docs rig derives `docs/_config.yml` + the nav from it.
 *
 * Named site.config.js, not gamestruct.config.js, on purpose: the config is
 * named for the CONCERN (the site), never the tool.
 */
import pkg from './package.json' with { type: 'json' }

export default {
  // --- identity -----------------------------------------------------------
  name: 'gamestruct',
  wordmark: { accent: 'game', rest: 'struct' },
  // The badge DERIVES from package.json (the one version truth), so it can
  // never drift on a cut. `npm run sync:check` + tests/version-truth.mjs hold it.
  badge: 'v' + pkg.version,
  tagline: 'One semantic tree. Two lanes. Four primitives.',
  description:
    'The lane bridge: one semantic tree serves both a human\'s assistive technology and a machine agent. Accessibility for people and for agents, from one contract. Born in games; any surface with a door qualifies.',
  url: 'https://gamestruct.creadev.org',
  docsOnly: false,
  npm: 'https://www.npmjs.com/package/gamestruct',
  repo: 'https://github.com/dhaupin/gamestruct',
  author: 'dhaupin',
  license: 'MIT',
  keywords:
    'accessibility, a11y, agents, mcp, aria, screen-reader, game, bridge, contract',

  // AI-crawler policy: prestruct writes dist/robots.txt from this block.
  robots: { aeo: { aiBots: 'allow' } },

  // The maker line + org (footer + the docs layout's provenance row).
  maker: { label: 'Creadev.org', url: 'https://creadev.org' },
  org: { name: 'Creadev.org', url: 'https://creadev.org' },

  // --- docs ---------------------------------------------------------------
  docs: {
    title: 'gamestruct docs',
    url: 'https://docs.creadev.org/gamestruct',
    host: 'https://docs.creadev.org',
    baseurl: '/gamestruct',
  },

  // --- theme --------------------------------------------------------------
  theme: {
    pack: 'default',
    themeKey: 'site-theme',
    schemeKey: 'site-paint-scheme',
    // The shipped default (a first visit, no stored preference): jade light.
    // A visitor's stored choice always wins; these only set the first paint.
    defaultMode: 'light',
    defaultScheme: 'jade',
  },

  // --- nav vocabulary -----------------------------------------------------
  nav: [
    { label: 'Home', to: '/', end: true, group: 'site' },
    { label: 'Start', to: '/start', group: 'site' },
    { label: 'Why', to: '/why', group: 'site' },
    { label: 'What', to: '/what', group: 'site' },
    { label: 'About', to: '/about', group: 'site', header: false },
    { label: 'Status', to: '/status', group: 'site' },
    { label: 'Docs', href: 'https://docs.creadev.org/gamestruct/', group: 'out' },
    { label: 'npm', href: 'https://www.npmjs.com/package/gamestruct', group: 'out' },
    { label: 'GitHub', href: 'https://github.com/dhaupin/gamestruct', group: 'out' },
  ],
  footerExtras: [
    { label: 'Terms', href: '/terms' },
    { label: 'Privacy', href: '/privacy' },
  ],

  apps: [
    { id: "vant", name: "Vant", url: "https://vant.creadev.org", blurb: "The agent OS that remembers its own work: a git-backed brain served over MCP, governed like any member." },
    { id: "coreforge", name: "Coreforge", url: "https://coreforge.creadev.org", blurb: "The site rig: one config file, four verbs, two surfaces, zero hand-editing of brand data." },
    { id: "monoforge", name: "Monoforge", url: "https://monoforge.creadev.org", blurb: "The stamp: new, cut, doctor, and lock, so a repo is born from proven blocks with its truth slots filled." },
    { id: "crashtest", name: "Crashtest", url: "https://crashtest.creadev.org", blurb: "Adversarial in-process QA: seeded campaigns whose verdicts refuse new exploits by name." },
    { id: "eyestruct", name: "Eyestruct", url: "https://eyestruct.creadev.org", blurb: "Deterministic look and diff over the rendered surface, with committed visual memory in labs/.eyes/." },
    { id: "poststruct", name: "Poststruct", url: "https://poststruct.creadev.org", blurb: "Audit over what shipped: baked HTML, links, i18n, and feeds, plus the family voice module." },
    { id: "govstruct", name: "Govstruct", url: "https://govstruct.creadev.org", blurb: "The controller layer: one manifest of members, one render surface per shape, one doctor that verifies suite truth." },
    { id: "memstruct", name: "Memstruct", url: "https://memstruct.creadev.org", blurb: "The memory interchange: one record format and one merge contract, so any two memory systems exchange memory without a rewrite." },
    { id: "gamestruct", name: "Gamestruct", url: "https://gamestruct.creadev.org", blurb: "One semantic tree, two lanes: the same named, role-tagged nodes serve a human on a screen reader and a machine agent, with one event stream." },
    { id: "prestruct", name: "Prestruct", url: "https://prestruct.creadev.org", blurb: "Build-time prerendering and structured-data injection: one index.html per route, one sitemap." },
    { id: "freestruct", name: "Freestruct", url: "https://freestruct.creadev.org", blurb: "The after-build SEO layer: runs and injects over the baked output, basePath aware." },
    { id: "gistory", name: "Gistory", url: "https://gistory.creadev.org", blurb: "The prompt keeper and the prototype factory: staging trees plus the ferry that lands proven blocks." },
    { id: "stegoframe", name: "Stegoframe", url: "https://stegoframe.creadev.org", blurb: "A steganography frame for carrying payloads inside images." },
    { id: "audithole", name: "Audithole", url: "https://audithole.creadev.org", blurb: "A hole to drop an audit through: inspect what a build shipped." },
    { id: "migrare", name: "Migrare", url: "https://migrare.creadev.org", blurb: "A migration tool, parked: the work is on hold and the rebrand is deferred, so it stays a status, not a removal." },
    { id: "packstruct", name: "Packstruct", url: "https://packstruct.creadev.org", blurb: "The shared /packs spec and its zero-dependency lint CLI; one manifest, entry, and lifecycle contract." },
    { id: "creadev", name: "Creadev.org", url: "https://creadev.org", blurb: "The shop and the home site: the reference deployment every other member is proven against." },
    { id: "synmergia", name: "Synmergia", url: "https://synmergia.com", blurb: "The reference deployment: 55 families, 344 edges; the runtime loader, the authoring baseline and the public Codex all read the declaration." },
    { id: "tresridge", name: "Tresridge", url: "https://tresridge.creadev.org", blurb: "The .tres relation standard: one edge grammar, one resolution contract, many hosts. Speaks packstruct v1 as both host and producer." },
    { id: "railyard", name: "Railyard", url: "https://railyard.creadev.org", blurb: "The composer and the real factory: declares the suite, holds the mount registry, dispatches work across it." },
  ],

  // --- routes -------------------------------------------------------------
  routes: [
    {
      path: '/',
      priority: '1.0',
      changefreq: 'monthly',
      meta: {
        title: 'gamestruct - one tree, two lanes, every player and agent',
        description:
          'Accessibility for people and for agents, from one contract. Auto a11y and an MCP agent surface fall out of one semantic tree - zero dependencies, MIT, born in games.',
      },
    },
    {
      path: '/start',
      priority: '0.9',
      changefreq: 'monthly',
      meta: {
        title: 'Start here | gamestruct',
        description:
          'New to gamestruct? Build one semantic tree, wire a handler, and read it through both lanes - the beginner on-ramp, no prior knowledge assumed.',
      },
    },
    {
      path: '/why',
      priority: '0.7',
      changefreq: 'monthly',
      meta: {
        title: 'Why | gamestruct',
        description:
          'A screen reader and a machine agent fail on the same UI. Why one semantic tree serves both lanes - accessibility and an agent surface are one absence.',
      },
    },
    {
      path: '/what',
      priority: '0.7',
      changefreq: 'monthly',
      meta: {
        title: 'What | gamestruct',
        description:
          'One zero-dependency library, four primitives (plus optional eyes), two lanes, one tree. What ships in the box, and the smallest surface a door and a client share.',
      },
    },
    {
      path: '/about',
      priority: '0.5',
      changefreq: 'monthly',
      meta: {
        title: 'About | gamestruct',
        description:
          'Who builds gamestruct, the struct family it belongs to, the MIT license, and the provenance terms.',
      },
    },
    {
      path: '/status',
      priority: '0.5',
      changefreq: 'weekly',
      meta: {
        title: 'Live status | gamestruct',
        description:
          'The bridgeworks verdicts on main, read straight from the committed battery - the same files a fresh agent session owns. No server, no hidden state.',
      },
    },
    {
      path: '/terms',
      priority: '0.3',
      changefreq: 'yearly',
      meta: {
        title: 'Terms | gamestruct',
        description:
          'Terms of use for gamestruct, the open-source lane bridge, and for this documentation site. MIT licensed, provided as-is.',
      },
    },
    {
      path: '/privacy',
      priority: '0.3',
      changefreq: 'yearly',
      meta: {
        title: 'Privacy | gamestruct',
        description:
          'What this site collects: nothing hidden. No analytics, no tracking, no cookies beyond your local theme choice, which never leaves your browser.',
      },
    },
  ],

  notFound: {
    heading: '404',
    body: 'That page does not exist here.',
    primaryCta: { label: 'Back home', href: '/' },
  },
  profile: '',
  mount: {
    path: '/',
    mode: 'root',
  },
  layout: {
    kit: '',
  },
  build: {
    prebuild: [],
    check: [],
    verify: [],
  },

  // --- performance budget (gzip KB) ----------------------------------------
  performance: {
    jsKb: 200,
    cssKb: 30,
  },

  // --- nav vocabulary -----------------------------------------------------
  // ONE list the header, the burger sidebar, and the footer all render from.
  // 'site' = internal route (NavLink-active); 'out' = external surface (the
  // header GitHub icon replaces this entry's label there; the footer still
  // renders the text link).
}
