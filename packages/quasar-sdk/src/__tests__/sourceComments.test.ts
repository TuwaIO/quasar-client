import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/*
 * A comment says what the code does and why, in its own words. One that says a lawyer checked something, points at an
 * item of a review or says the owner confirmed something on a date claims a check the code cannot show: a reader takes
 * it as done, and it stays in place when the text it was about changes. The reason goes into the sentence itself. A
 * condition that waits for a lawyer ("until the lawyer approves a translation", "ask your lawyer") claims nothing and
 * stays.
 */
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
/** The pages typedoc writes from the JSDoc of the packages: a mark there is found in the JSDoc it was written from. */
const GENERATED = 'apps/docs/src/packages/';
const SOURCES = [
  ...readdirSync(join(ROOT, 'packages')).map((name) => join('packages', name, 'src')),
  'apps/docs/src',
].filter((dir) => existsSync(join(ROOT, dir)));
/** Every source file and test of the packages and of the docs site, the pages typedoc writes left out. */
const CODE = SOURCES.flatMap((dir) =>
  (readdirSync(join(ROOT, dir), { recursive: true }) as string[])
    .filter((file) => /\.(?:[cm]?[jt]sx?|css|mdx)$/.test(file))
    .map((file) => join(dir, file)),
).filter((file) => !file.startsWith(GENERATED));
const TESTS = /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/;
/** Every source file of the packages and of the docs site; tests stay out. */
const FILES = CODE.filter((file) => !TESTS.test(file));

/*
 * Comments live outside the sources too, and the same rules hold there: the Storybook of the docs site, its
 * translations, its typedoc plugins and its tests, the scripts of the repository and its instructions. A folder of
 * them that moves or goes fails the guard as it starts, so that it never reads less without a word.
 */
/** Every file of a folder, in all its folders. */
const filesIn = (dir: string): string[] =>
  (readdirSync(join(ROOT, dir), { recursive: true }) as string[]).map((file) => join(dir, file));
const isFolder = (path: string) => statSync(join(ROOT, path)).isDirectory();
const OUTSIDE = [
  ...['apps/docs/.storybook', 'apps/docs/i18n', 'apps/docs/typedoc', 'apps/docs/tests', 'scripts'].flatMap(filesIn),
  'AGENTS.md',
].filter((file) => /\.(?:[cm]?[jt]sx?|css|mdx|md|html)$/.test(file) && !isFolder(file));

/**
 * How the comments of a kind of file open: code (`/**`, `*`, `//`), a page (its comments `<!--` to `-->`, and those of
 * its scripts and styles, as code), and the prose of a document, every line of which is text.
 */
type CommentKind = 'code' | 'markup' | 'prose';
const kindOf = (file: string): CommentKind =>
  file.endsWith('.md') ? 'prose' : file.endsWith('.html') ? 'markup' : 'code';

/**
 * The comments of a source as a reader reads them: the lines of one comment joined, without the `/**`, `*`, `//` or
 * `<!--` that open them, so that a mark a line break cut in two ("owner" at the end of a line, its date on the next)
 * reads whole; a paragraph of a document likewise. Each comment comes with the line it starts on.
 */
function commentsOf(source: string, kind: CommentKind = 'code'): { line: number; text: string }[] {
  if (kind === 'markup') {
    const markup = [...source.matchAll(/<!--([\s\S]*?)-->/g)].map((match) => ({
      line: source.slice(0, match.index).split('\n').length,
      text: match[1]
        .split('\n')
        .map((part) => part.trim())
        .filter(Boolean)
        .join(' '),
    }));
    return [...markup, ...commentsOf(source)].sort((a, b) => a.line - b.line);
  }
  const comments: { line: number; text: string }[] = [];
  let start = 0;
  let parts: string[] = [];
  const lines = source.split('\n');
  const opening = kind === 'prose' ? /^(?=.*\S)(.*)$/ : /^\s*(?:\/\*+|\*+(?!\/)|\/\/+)(.*)$/;
  for (let index = 0; index <= lines.length; index++) {
    const comment = index < lines.length ? opening.exec(lines[index]) : null;
    if (comment) {
      if (parts.length === 0) start = index + 1;
      parts.push(comment[1].replace(/\*+\/\s*$/, '').trim());
    } else if (parts.length > 0) {
      comments.push({ line: start, text: parts.filter(Boolean).join(' ') });
      parts = [];
    }
  }
  return comments;
}

/** What `find` names in a file: on each of its lines, and in each of its comments read whole. */
const findingsOf = (file: string, find: (text: string, kind: CommentKind) => string[]) => {
  const source = readFileSync(join(ROOT, file), 'utf8');
  const kind = kindOf(file);
  return [
    ...source.split('\n').flatMap((line, index) => find(line, kind).map((what) => `${file}:${index + 1}: ${what}`)),
    ...commentsOf(source, kind).flatMap(({ line, text }) =>
      find(text, kind).map((what) => `${file}:${line}: ${what}, in the comment read whole`),
    ),
  ];
};

const CLAIMS: ReadonlyArray<readonly [string, RegExp]> = [
  [
    'a check by a lawyer',
    /\b(?:checked|confirmed|reviewed|verified|approved|vetted) by (?:the |a |our )?lawyers?\b|\blawyers?(?:'s|’s)? (?:approved|checks?|checked|confirms?|confirmed|confirmation|reviews?|reviewed|verifie[sd]|vetted)\b/i,
  ],
  [
    'an item of a review',
    /\(\w+ rounds?, answers? \d+\)|\banswers? \d+ of (?:both|the \w+) rounds\b|\(answers? \d+:|\(L\d+\)/i,
  ],
  ['a confirmation of the owner on a date', /\bby the owner on \d{4}-\d{2}-\d{2}\b/i],
];

const claimsOf = (line: string) => CLAIMS.filter(([, pattern]) => pattern.test(line)).map(([what]) => what);
/** The files read for claims: the sources, and what lies outside them but its tests. */
const READ_FOR_CLAIMS = [...FILES, ...OUTSIDE.filter((file) => !TESTS.test(file))];

describe('the comments of the sources', () => {
  it('claim no check by a lawyer, no item of a review and no confirmation of the owner on a date', () => {
    const found = READ_FOR_CLAIMS.flatMap((file) => findingsOf(file, claimsOf));
    expect(found).toEqual([]);
    expect(READ_FOR_CLAIMS).toEqual(expect.arrayContaining(['AGENTS.md', 'scripts/generate-openapi.ts']));
    expect(READ_FOR_CLAIMS).not.toContain('apps/docs/tests/fontLicences.test.ts');
  });

  it('reads the sources of every package and of the docs site, but not the pages typedoc writes', () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        'packages/nova-payments/src',
        'packages/payments-sdk/src',
        'packages/quasar-sdk/src',
        'apps/docs/src',
      ]),
    );
    expect(FILES).toContain('packages/nova-payments/src/utils/walletErrors.ts');
    expect(FILES).not.toContain('packages/nova-payments/src/utils/walletErrors.test.ts');
    expect(readdirSync(join(ROOT, GENERATED))).not.toEqual([]);
    expect(CODE.filter((file) => file.startsWith(GENERATED))).toEqual([]);
  });

  it.each([
    ['The table is checked by the lawyer.', 'a check by a lawyer'],
    ['The lawyer reviewed the template; the values come from the answers.', 'a check by a lawyer'],
    ['The lawyer approved the wording of these statements.', 'a check by a lawyer'],
    ["@param on - The date of the lawyer's confirmation, or `null`.", 'a check by a lawyer'],
    ['as follows from its reason (second round, answer 3): it does not', 'an item of a review'],
    ['What the signatory confirms (answers 2 of both rounds): the clauses', 'an item of a review'],
    ['`reassess` (answer 4: an assessment and a suspension)', 'an item of a review'],
    ['until a translation is approved (L4); the page says so', 'an item of a review'],
    ['The facts were confirmed by the owner on 2020-01-01; packages', 'a confirmation of the owner on a date'],
  ])('finds %j', (line, what) => {
    expect(claimsOf(line)).toEqual([what]);
  });

  it.each([
    'They stay English until the lawyer approves a translation; the page says so above them.',
    'and await the lawyer’s approval of their translations',
    "recorded with their language and SHA-256, and await the lawyer's approval of their translations.",
    'The confirmations stay English until the lawyer approves translations.',
    'If you are a US financial institution, ask your lawyer before you send this refund.',
    'Give it only after the lawyer has accepted the texts.',
    'the route answers 404 otherwise, as it does while Payments is off',
    'Chainlink ETH/USD (Base), round 42, updated October 28, 2026',
    'The owner confirms the details of step 1 on the page.',
  ])('leaves alone %j', (line) => {
    expect(claimsOf(line)).toEqual([]);
  });
});

/*
 * A comment or the name of a test says what the code does and why in its own words, never by the mark an item had in a
 * review, an audit or a plan ("(M3)", "(H1, L2)", "Review F2, F5", "Q3: …", "N-perf-backend-7", "(WEB-02)",
 * "CHECKOUT-3", a section of a plan "(14.5)"): the mark means nothing without the list it came from, and it stays when
 * the code it was about changes. Names are not marks: Cloudflare's R2, the X11 of a browser's user agent, the severity
 * of an alert ("P0/P1"), the number of a consent statement ("No. 18"), the terms and rules of EN 16931 and Peppol
 * ("BT-10", "BR-06", "R010"), the codes of standards ("EIP-55", "CAIP-2") and of an error ("ERR-7"), a version
 * ("docs-ui (0.10)", "(3.90.2)"). Nor does it say where the code came from: the pull request, the batch, the commit,
 * the audit or the check that asked for it, the stand, the live test or the test run that showed the fault, the owner
 * who asked or decided ("Review of PR #129:", "Found in a security audit:", "Its review:", "The finding:",
 * "Found on the stand:", "Seen live:", "(e2e finding 111)", "(the owner, live test)", "(the owner's decision)",
 * "in the owner's order"), nor by the date of a review, of a test or a decision of the owner, of a run of a gate or of
 * what staging or the stand showed ("Review 2026-11-10:", "Showcase review, 2026-10-29:", "(owner test 2026-11-05)",
 * "(gate 2026-11-08, …)", "on 2026-10-16 a full staging disk"). A comment is read whole, its lines joined, as a line
 * break may cut a mark in two. The stand is an environment of TUWA's own and the code of the Community Edition is
 * public: a comment gives the reason, and a fact or a measure stays without the place it was seen in. A review, a
 * stand, an owner or a finding the code is about is no such origin: the review of the week, of a country or of a
 * payment held for one, the Community stand, the local test stand, the owner of an organization, a wallet or a token
 * account, an AML finding. The tests are read too: their names say what they hold.
 */
const SELF = relative(ROOT, fileURLToPath(import.meta.url));
/** Every source file and test of the packages and of the docs site, but this file, whose examples carry marks. */
const FILES_AND_TESTS = CODE.filter((file) => file !== SELF);
/** The files read for marks: the sources and their tests, and what lies outside them. */
const READ_FOR_MARKS = [...FILES_AND_TESTS, ...OUTSIDE];

const MARK = String.raw`(?!(?:R2|X11|P[0-4])\b)[A-Z]\d{1,2}[a-z]?\b`;
const SECTION = 'a section of a plan by its number';
const MARKS = String.raw`${MARK}(?:\s*(?:[,/–-]|and)\s*(?:${MARK}|\d{1,2}\b))*`;
const ITEM_MARKS: ReadonlyArray<readonly [string, RegExp]> = [
  ['a mark in parentheses', new RegExp(String.raw`(?<![\w$])\((?:[Rr]eview\s+)?${MARKS}\)`)],
  ['a mark that opens a parenthesis', new RegExp(String.raw`(?<![\w$])\(${MARK}[:;,](?:\s|$)`)],
  ['a mark after a name in parentheses', new RegExp(String.raw`[\x60}],\s*${MARK}[:;)]`)],
  ['a mark that closes a parenthesis of the line above', new RegExp(String.raw`^\s*(?:\*|//)\s*${MARK}\)`)],
  ['a mark called a review', new RegExp(String.raw`\b[Rr]eview\s+${MARK}`)],
  // A review or a run of a gate by its date: "Review 2026-11-10:", "(review 11-10: …)", "(gate 2026-11-08, …)"
  ['a review on a date', /\b[Rr]eview,?\s+(?:\d{4}-)?\d{1,2}-\d{1,2}\b/],
  ['a run of a gate on a date', /\bgate\s+\d{4}-\d\d-\d\d/],
  // A section of a plan by its number: "(14.5)", "organization (17.6), shared". A version has a part more or starts
  // with 0 ("(3.90.2)", "(0.10)"), and a call or a scale has a name before its parenthesis ("daysAgo(1.1)")
  [SECTION, /(?<![\w$.])\([1-9]\d?\.\d{1,2}\)/],
  // What staging or the stand showed on a day, as the origin of the code: "on 2026-10-16 a full staging disk stopped
  // the queues", "the SSH sign-ins on staging from 2026-10-16". The reason holds whatever day it was seen on
  [
    'what staging or the stand showed on a date',
    /\b(?:staging|the stand)\b[^.;]{0,60}\b\d{4}-\d\d-\d\d\b|\b\d{4}-\d\d-\d\d\b[^.;]{0,60}\b(?:staging|the stand)\b/,
  ],
  [
    'a mark that opens the name of a test',
    new RegExp(String.raw`\b(?:it|describe|test)(?:\.\w+)?\(\s*['"\x60]${MARK}:`),
  ],
  // The items of the audits: "N-auth-15", "engine-refunds-12", and the older "WEB-01", whose number has two digits
  [
    'an item of an audit',
    /(?<![\w-])(?:N|engine)-[a-z]+(?:-[a-z]+)*-\d+(?![\w-])|(?<![\w-])(?!B[GRT]-)[A-Z]{2,6}-0\d(?![\w-])/,
  ],
  // The items of a review by the name of its list: "CHECKOUT-3", "DASH-PERF-5", "api-guard-docs-2"
  [
    'an item of a review list',
    /(?<![\w-])(?:TW|CHECKOUT|QRB|DASH-PERF|INFRA-CI|TESTS-API|STREAM|api-guard-docs)-\d+(?![\w-])/,
  ],
  [
    'a pull request, a batch, a commit or an audit as the origin',
    /\bPR #\d+\b|\b[Rr]eview of (?:the batch\b|[0-9a-f]{7,40}\b|the [\w.]+ audit\b)/,
  ],
  [
    'what a review, an audit or a check found, as the origin',
    /\b[Ff]ound in an? (?:(?:security )?(?:review|audit)|production check)\b|\b[Ww]hat (?:a|an|the) (?:review|audit)\b.*\bfound\b|\b(?:a|an|the) (?:security )?audit(?:'s)? (?:found|named|fix)\b|\b[Tt]he review of the same day\b|(?<![\w$])\(audit\b(?! (?:log|trail|record|entr))|\b[Ii]ts review:|\bfinding of the review\b|\bThe finding: /,
  ],
  [
    'the stand, a live test or the owner as the origin',
    /\b[Ff]ound (?:on|in) (?:the stand|staging|a live test)\b|\b[Ss]een live\b|\b[Ss]een on the stand\b|\ba walk of the stand\b|\bLive, on the stand\b|\b[Aa]s on the stand\b|\blive test\b|\([Tt]he owner, |\((?:[Tt]he )?owner's (?:decision|choice)\b|\((?:[Tt]he )?owner,? \d{4}-\d\d-\d\d|\b[Oo]wner\s+(?:test\b|\d{4}-\d\d-\d\d)|(?<![\w-])owner's order\b|\bowner ordered\b/,
  ],
  // A finding of a run of the tests by its number, or by the name of the run that opens it: "(e2e finding 111)"
  ['a finding of a test run by its number', /\bfindings? \d+\b|\(e2e (?:finding\b|[\w-]+,)/],
];

/** The marks a text carries. A document numbers its own sections ("### 12.2"), so its "(12.2)" is no plan's. */
const marksOf = (line: string, kind: CommentKind = 'code') =>
  ITEM_MARKS.filter(([what, pattern]) => !(kind === 'prose' && what === SECTION) && pattern.test(line)).map(
    ([what]) => what,
  );

describe('the comments and the names of the tests', () => {
  it.each([
    [
      '/**\n * which Loki keeps and Grafana alerts on (no hosted error tracker: owner\n * 2026-11-10).\n */',
      'the stand, a live test or the owner as the origin',
    ],
    [
      "  // a closing bracket, a sentence's punctuation (review\n  // 2026-11-10: the token stayed)",
      'a review on a date',
    ],
    ['/*\n * the one cut in two (H1,\n * L2) reads whole\n */', 'a mark in parentheses'],
  ])('reads a comment whole, where a line break cut a mark in two: %j', (source, what) => {
    expect(source.split('\n').flatMap((line) => marksOf(line))).not.toContain(what);
    expect(commentsOf(source).flatMap(({ text }) => marksOf(text))).toContain(what);
  });

  it('reads each comment from the line it starts on to its last, and code as no comment', () => {
    const source = [
      'const a = 1; // not read as a comment',
      '/**',
      ' * The first line',
      ' * and the second.',
      ' */',
      'const b = a * 2;',
      '  // A comment of two',
      '  // lines',
    ].join('\n');
    expect(commentsOf(source)).toEqual([
      { line: 2, text: 'The first line and the second.' },
      { line: 7, text: 'A comment of two lines' },
    ]);
  });

  it('name no item of a review or a plan by its mark', () => {
    const found = READ_FOR_MARKS.flatMap((file) => findingsOf(file, marksOf));
    expect(found).toEqual([]);
  });

  it('reads the comments outside the sources too, AGENTS.md among them', () => {
    expect(OUTSIDE).toEqual(
      expect.arrayContaining([
        'AGENTS.md',
        'apps/docs/.storybook/main.ts',
        'apps/docs/.storybook/manager-head.html',
        'apps/docs/i18n/uk/Introduction.mdx',
        'apps/docs/typedoc/readmeText.mjs',
        'apps/docs/typedoc/packages-overview.md',
        'apps/docs/tests/fontLicences.test.ts',
        'scripts/openapi/payments.ts',
      ]),
    );
    expect(OUTSIDE.filter((file) => file.includes('/src/'))).toEqual([]);
    expect(() => filesIn('apps/docs/a-folder-that-moved')).toThrow(/ENOENT/);
  });

  it('reads the comments of a page whole, and a document by its paragraphs', () => {
    expect(['apps/docs/.storybook/manager-head.html', 'AGENTS.md', 'scripts/generate-openapi.ts'].map(kindOf)).toEqual([
      'markup',
      'prose',
      'code',
    ]);
    const page = [
      '<!-- A comment of a page',
      '     on two lines -->',
      '<link rel="icon" href="icon.svg" />',
      '<script>',
      '  // A comment of its script',
      '</script>',
    ];
    expect(commentsOf(page.join('\n'), 'markup')).toEqual([
      { line: 1, text: 'A comment of a page on two lines' },
      { line: 5, text: 'A comment of its script' },
    ]);
    expect(commentsOf('# Title\n\nA paragraph\nof two lines.\n', 'prose')).toEqual([
      { line: 1, text: '# Title' },
      { line: 3, text: 'A paragraph of two lines.' },
    ]);
    expect(
      commentsOf('<!-- a full staging\n     disk on 2026-10-16 -->', 'markup').flatMap(({ text }) => marksOf(text)),
    ).toEqual(['what staging or the stand showed on a date']);
  });

  it('lets a document number its own sections, and nothing else', () => {
    expect(marksOf('as section (12.2) below says', 'prose')).toEqual([]);
    expect(marksOf('as section (12.2) below says')).toEqual([SECTION]);
    expect(marksOf('one free signature before an EVM payment (F8): the wallet', 'prose')).toEqual([
      'a mark in parentheses',
    ]);
  });

  it('reads the tests too, but not this file', () => {
    expect(FILES_AND_TESTS).toContain('packages/nova-payments/src/utils/walletErrors.test.ts');
    expect(FILES_AND_TESTS).toContain('packages/quasar-sdk/src/__tests__/checkout.test.ts');
    expect(FILES_AND_TESTS).not.toContain(SELF);
    expect(READ_FOR_MARKS).toEqual(
      expect.arrayContaining(['AGENTS.md', 'apps/docs/.storybook/sameVersions.test.ts', 'scripts/generate-openapi.ts']),
    );
  });

  it.each([
    ['// Tracked for another invoice (M3): claimed, never answered as taken', 'a mark in parentheses'],
    [
      "it('says why each payment failed and whether the buyer may pay again (H1, L2)', async () => {",
      'a mark in parentheses',
    ],
    ["describe('why a payment failed (F2–F9)', () => {", 'a mark in parentheses'],
    ['// Only what the engine keeps (review F2, F5): a payment Quasar lost sight of', 'a mark in parentheses'],
    ['// Taken once (N7b): a retry of a hand-over Quasar has already for this invoice', 'a mark in parentheses'],
    ["* `409 tx_already_used` (M3: EVM invoices share the merchant's address", 'a mark that opens a parenthesis'],
    ['* decided too (M3,', 'a mark that opens a parenthesis'],
    [
      '* it is tracked for (`invoiceId`, M3: another invoice may have handed it over first).',
      'a mark after a name in parentheses',
    ],
    ['* a claim ({@link UNRESOLVED_CLAIM}, M3; counted in `pendingPayments` too', 'a mark after a name in parentheses'],
    [
      '* M1) for {@link SETTLEMENT_RETRY_DAYS} days after the engine learned of them',
      'a mark that closes a parenthesis of the line above',
    ],
    ['// Review M1, M3: a payment from another wallet is refunded to its sender', 'a mark called a review'],
    [
      "it('A2: holds a transfer from the buyer’s second wallet as its own record', async () => {",
      'a mark that opens the name of a test',
    ],
    ["describe('Q3: Testnets-only node (PAYMENTS_TESTNETS_ONLY)', () => {", 'a mark that opens the name of a test'],
    ["// N-infra-ci-2 kept the engine's /internal off its public address", 'an item of an audit'],
    ['// key alone was planned against every month, more every month (N-perf-backend-7)', 'an item of an audit'],
    ['// engine-refunds-12: the nonce was read on every recheck', 'an item of an audit'],
    ["describe('WebhookRetryProcessor — Tenant-Safe Retry & Isolation (WEB-02)', () => {", 'an item of an audit'],
    ["describe('SecretRotationService & InternalGuard (AUTH-05)', () => {", 'an item of an audit'],
    [
      '// Review of PR #129: every deploy, reset and rollback logged in to ghcr.io',
      'a pull request, a batch, a commit or an audit as the origin',
    ],
    ['// it carries (review of PR #127)', 'a pull request, a batch, a commit or an audit as the origin'],
    [
      '// Review of the batch: a payment the tracker lost sight of',
      'a pull request, a batch, a commit or an audit as the origin',
    ],
    [
      '// with its line and the back button. Review of f83b92ec: with a 28rem basis',
      'a pull request, a batch, a commit or an audit as the origin',
    ],
    [
      '// Review of the 3.1a audit: a document was rendered and uploaded inside the',
      'a pull request, a batch, a commit or an audit as the origin',
    ],
    [
      '// Found in a review of the invitations: re-inviting a pending address sent an email every time',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      "* The ways around the merchant's money decisions found in a review, after TUWA's system administrators lost",
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// What a review of the redaction found: it could hang on a crafted text',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '* addresses among them, were the ones the audit named, and the test saw none of them.',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// address may send a few a minute, as the Sentry tunnel could (a security audit found that one open), and no more',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '* The review of the same day closed the ways around it: a system admin no longer makes themselves a member',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// A TOTP code is valid for its whole window: once used, it is refused until the window has passed (audit',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '* from one organization and 5 a day to one address from every organization (audit of the invitations, 2026-10-27:',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// Found in a security audit: the account stayed locked after a reset',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      "// Found in a security review: through REST any user claimed someone else's wallet without a signature",
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// Found in a production check: the offer was withdrawn after the package was prepared on the',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// owners rolled the keys it named, and nobody rotated a provider key. Its review: the test held 8 of the things the',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// The page marks what the server would refuse in a draft before it sends anything (finding of the review: a website',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// The finding: the route created the app with no person on the request, and the hook told nobody',
      'what a review, an audit or a check found, as the origin',
    ],
    [
      '// Found on the stand: a receipt opened from its link said the payment came just now',
      'the stand, a live test or the owner as the origin',
    ],
    [
      "// Found on staging: the owner's description is quoted inside the sentence, without its own full stop",
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// An earlier acceptance of the same version by the same person (found in a live test: it kept step 1 done)',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// Seen live: Retry started a second tracker minutes after the first, whose report it then overwrote',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '* sign-in, as seen live, where the wallet was disconnected for it): it is `NovaSiwxServiceError`',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// The value once sat in the options of the receipt wait, where it does not count the lookups (seen live: 30 s)',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// Seen on the stand with Redis stopped: the stores throw so that no nonce goes out unstored',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// Seen in a walk of the stand: the page stayed `en` for a buyer reading it in another language',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// Live, on the stand: blocks of Base Sepolia come every 200 ms, so the 50 blocks after which a cold read',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// As on the stand: the dashboard answers at once, the overview of the organization takes longer',
      'the stand, a live test or the owner as the origin',
    ],
    [
      "it('a refund sped up, on the timing of the live test: the refund names the new hash', async () => {",
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// "All these fields must be filled in and they have no stars" (the owner, live test). A',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// A refund sent from the admin had no toast and no way to speed it up (the owner, live)',
      'the stand, a live test or the owner as the origin',
    ],
    [
      "// exactly what it was paid. It goes back less that gas (the owner's decision), and the window says how much less",
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// (owner, 2026-11-26), so the reads after it come every 20 minutes',
      'the stand, a live test or the owner as the origin',
    ],
    [
      "* The groups of the menu in the owner's order, each with its icon. Keys are `nav:` keys: Compliance;",
      'the stand, a live test or the owner as the origin',
    ],
    [
      "* owner's order, their items, which item is the page shown, and the state of the menu saved for the user. Plain",
      'the stand, a live test or the owner as the origin',
    ],
    ['it("is the owner\'s order", () => {', 'the stand, a live test or the owner as the origin'],
    ['/** The groups of the menu as the owner ordered them. */', 'the stand, a live test or the owner as the origin'],
    [
      '// Named in the language of the page, not with the English default of docs-ui (e2e finding 111)',
      'a finding of a test run by its number',
    ],
    [
      '// showed the tabs of the account in English ("Profile") after the Ukrainian texts were drawn (e2e texts-pending,',
      'a finding of a test run by its number',
    ],
    ['// finding 112)', 'a finding of a test run by its number'],
    [
      '// after the Ukrainian texts were drawn (e2e texts-pending, finding 112)',
      'a finding of a test run by its number',
    ],
    ['// Review 2026-11-10: the link sat on the layer of the filters held at the top', 'a review on a date'],
    ['// Review 2026-11-10 (second pass): BullMQ reports a failed job after every attempt', 'a review on a date'],
    ["// A token transfer runs no code of the recipient (review 11-10: MetaMask's own margin", 'a review on a date'],
    ['* Showcase review, 2026-10-29: the checkout keeps its width', 'a review on a date'],
    [
      '* The monthly partition of a table (gate 2026-11-08, cloud-import-write.test.ts: 40P01)',
      'a run of a gate on a date',
    ],
    [
      '// and the buyer got an error with nothing in the wallet (owner test 2026-11-05, finding 6). So the wallet',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '* Owner test 2026-11-09, finding 2: a line opened with the dot',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '* which Loki keeps and Grafana alerts on (no hosted error tracker: owner 2026-11-10):',
      'the stand, a live test or the owner as the origin',
    ],
    [
      '// Another exporter than the one the clauses in force name closes the intake at once (14.5)',
      'a section of a plan by its number',
    ],
    ['// organization (17.6), shared by the template and the subject line', 'a section of a plan by its number'],
    [
      '/** The wait text of the spec (14.2): a guide, never a promise of opening by itself. */',
      'a section of a plan by its number',
    ],
    [
      '// The address of its own the invoice is paid to (2.17): the keys it comes from',
      'a section of a plan by its number',
    ],
    ['// TW-12: the title of the page wrapped under its actions', 'an item of a review list'],
    ['// The quote is locked before the payer is screened (CHECKOUT-3)', 'an item of a review list'],
    ['* QRB-2: a quota refund held the units of another purchase', 'an item of a review list'],
    ['// DASH-PERF-5: the overview read every open invoice', 'an item of a review list'],
    ["describe('INFRA-CI-4: the deploy keeps its logs on the server', () => {", 'an item of a review list'],
    ['// TESTS-API-7: the route answered 500 to a refusal', 'an item of a review list'],
    ['// The stream of the checkout closes on a final status (STREAM-1)', 'an item of a review list'],
    ['* api-guard-docs-2: the guard names the weight of each route', 'an item of a review list'],
    [
      '// on 2026-10-16 a full staging disk stopped the queues that way without one alert.',
      'what staging or the stand showed on a date',
    ],
    [
      '<!-- reading only /var lost the SSH sign-ins on staging from 2026-10-16 -->',
      'what staging or the stand showed on a date',
    ],
    ['// the refund went out twice on the stand on 2026-11-20', 'what staging or the stand showed on a date'],
    [
      '// No hosted error tracker (owner 2026-11-10): server errors are',
      'the stand, a live test or the owner as the origin',
    ],
    [
      'refused (other 4xx: `error` set, back to the payment) or `destroy` (F8); after the hour',
      'a mark in parentheses',
    ],
    ['Review N1–N9 ("every transfer that reached a merchant is recorded"):', 'a mark called a review'],
  ])('finds %j', (line, what) => {
    expect(marksOf(line)).toContain(what);
  });

  it.each([
    '* made from the settings of a bucket of an S3 endpoint (R2), as an operator',
    "['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox on Linux'],",
    'the statements of consent (No. 1), (No. 2), (No. 3) and (No. 18)',
    'const owner = owned(T1);',
    `expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");`,
    '// JPEG frame headers (SOF0–SOF15) carry the size; C4, C8 and CC are other markers',
    '* OP Stack network, the fee of L1. `undefined` where the receipt names no price.',
    '// UN/ECE Recommendation 20 (e-invoices): C62 one, H87 piece, HUR hour, MON month…',
    '/** Pixels an image may decode to: 50 megapixels, a scan of an A4 page at 600 dpi with room to spare. */',
    'if (!/^(0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(value)) {',
    "%3Cpath d='M3 4.5 6 7.5 9 4.5' stroke='%236b7280'",
    'where an invoice address holds 50 USDC and no coin: L2 gas at 0.01 gwei',
    "import { type DashboardI18n, I18nContext } from '@/i18n/context';",
    "* What an invoice or credit note lacks for an e-invoice, as field paths: the parties' names and countries (BR-06,",
    '* BR-07, BR-09, BR-11), electronic addresses (the email the engine sends as `EM` endpoint: Peppol R010, R020), the',
    "'Refuse invoices without a buyer reference (BT-10), such as a Leitweg-ID.',",
    "const FAILURE = { message: 'Something went wrong (ERR-7).' };",
    "// nothing; a Safe owner's execution (GS013), a sponsored EIP-7702 call or a call through another contract waits for",
    "* @param props.chains - The EVM networks (CAIP-2) of the app's methods.",
    '/** The wallet: an EVM address in its checksum form (EIP-55), or a Solana address. */',
    '...owned(T2),',
    '// The symbols the contracts of USDT give themselves on other networks: USD₮0, USDT0, USDT.e and axlUSDT',
    "'64:ff9b::10.0.0.1', // NAT64 of a private address",
    "export const TRANSFER_POLICIES = ['scc-module-2', 'scc-module-3', 'transfer-assessment'] as const;",
    '<div className="grid min-w-0 grid-cols-2 gap-x-4 space-y-6">',
    "* The weekly review of the operator's access to customer data. A collector fills a draft for each week: the views in",
    '* review of the week, alerts at once (email and Discord) to what it does not expect, marks the review ready to confirm',
    '// The engine nests the reason of a refusal with its code too: the review of a country TUWA reviews first shares its',
    '* A package of standard contractual clauses for an organization, or the review of its answers: the',
    'The access review of 1 to 7 December found something it does not expect. Check each finding and explain it.',
    '* or stealth-address refund and writes an owner-notifying audit entry to `app-payout-changes`.',
    '// A wallet cleared since, or a payment the merchant released after a review, goes back like any other',
    "const REASON = 'The owners asked TUWA to move the app back after the review';",
    '// Each view is a line of the data access log (audit log of the admin panel), kept a year',
    '* transaction and a payment accepted from a review: it runs the paid hooks, which credit the quota once, and takes',
    '// code with the review of a new country, and only its reason words it in the language of the page',
    '*   own. The other UK overseas territories are allowed, the British Virgin Islands after a review',
    '// No wallet paid it, so none was screened, and approving sends nothing: the review said the payer wallet',
    '// passed screening and offered «Approve and refund»; its note named an admin page by a name the menu does not have',
    "* The keys of the first env file of the Community stand. The deploy writes that file once, on the stand's first run,",
    "'production, or as a local test stand, with CLOUD_PROVIDER_SWITCHES_ALLOWED=true in its own environment.',",
    "* @throws When the Cloud edition has a switch of Payments on, takes main networks and lacks the stand's variable: the",
    "// requires it, so the stand's next deploy and every nightly reset stopped at `compose config`. The key of the invoice",
    "// The wallets: the platform app's as on staging, Cosmos Store's from the stand's variables",
    "'when it takes test networks only (PAYMENTS_TESTNETS_ONLY=true), which the deploy allows on staging and never on ' +",
    '// `{outbox}` (RedisAPIMemoryHigh on staging and production)',
    '// A staging node, or production while Payments is locked: the dashboard creates no payments app for an',
    "it('closes a payment never seen on chain a day after the engine learned of it, final for the page', async () => {",
    '// seen on the network is closed after the 24 hours, a confirmed one is retried',
    "describe('the addresses found on the networks', () => {",
    '/** A stand-in for the device, by which its sessions are ended. */',
    '// Measured: a free Alchemy key reads 10 blocks of logs at most and refuses any wider read, and the public RPC',
    '// Only the people of the organization (the owners, the admins and the members) read it',
    "it('lists the live and the test apps of the organization', () => {",
    '"The app erased the data of this wallet at its owner\'s request and refuses its transactions from then on.",',
    '// organization. The dashboard signs each request, after the owner confirmed the export, with a key Redis never holds',
    '* Random rather than chosen by the owner, so it needs no key derivation and cannot be weak.',
    "// Balance change per (owner, mint), over all of the owner's token accounts of that mint",
    '* the sign-up, and every later write of that request passed for a system one: the owner check of a membership lets such',
    '// see (it did not run, or the logs are older than Loki keeps) is a finding of its own',
    '* without an RPC endpoint of the chain, 400 otherwise), an AML finding comes back as a warning. The check runs in the',
    "// A special measure is the graver finding: the refusal is about it, and names the app's own list beside it",
    '// Sources, read on 2026-10-15: the lists of the networks and their feeds',
    '// Rounds stored before 2026-10-28 name no role, and print no rate',
    '* A buyer the checkout saved the name of until 2026-10-28 keeps it',
    '// verified on-chain on 2026-10-14: the feed answers its pair',
    '// A second pass reads what the first one left: a token that ends a sentence',
    '// The owner of the wallet signs the record of its address',
    "it('reviews the request of a country on 2026-11-10', () => {",
    '* Every page mounts a new switch, which docs-ui (0.10) brings in with a soft fade',
    "* Access control is on unless the operation overrides it. Payload's REST handlers (3.90.2) pass",
    'const run = track({}, { ...readBefore, createdAt: daysAgo(1.1) });',
    'transform: scaleX(0.92);',
    '// Target Size (Minimum), success criterion 2.5.8 (2.5.8) of WCAG 2.2',
    '// The gate of the deploy refuses a release whose manifest names no digest',
    '- staging uses 86400 seconds (24 hours / daily) and production uses 21600 seconds (6 hours)',
    '// a full disk stops the queues that way without one alert.',
    '// Sources, read on 2026-10-15: the lists of the networks and their feeds; staging reads them too',
    '- a page to the engineer on call for an outage of the engine (P0/P1), a ticket for the rest',
  ])('leaves alone %j', (line) => {
    expect(marksOf(line)).toEqual([]);
  });
});

/*
 * A mark taken out of the end of a line leaves the punctuation that followed it at the start of the next one ("… every
 * refund issues a credit note" and then " *. Members read"): the sentence reads broken, and the punctuation belongs to
 * the line above. A comment line opens with a word, a code span or a symbol of its own, never with a full stop, a
 * comma, a semicolon or a colon.
 */
const TAIL = /^\s*(?:\*|\/\/)\s*[.,;:]\s+[^\s*]/;
/** The files read for tails: those with the comments of code, in the sources and outside them, a document left out. */
const READ_FOR_TAILS = [...FILES_AND_TESTS, ...OUTSIDE.filter((file) => kindOf(file) !== 'prose')];

describe('the comments a mark was taken out of', () => {
  it('reads the code outside the sources too, and no document', () => {
    expect(READ_FOR_TAILS).toEqual(
      expect.arrayContaining(['apps/docs/.storybook/manager-head.html', 'apps/docs/typedoc/readmeText.mjs']),
    );
    expect(READ_FOR_TAILS).not.toContain('AGENTS.md');
  });

  it('open no line with the punctuation the mark left behind', () => {
    const found = READ_FOR_TAILS.flatMap((file) =>
      readFileSync(join(ROOT, file), 'utf8')
        .split('\n')
        .flatMap((line, index) => (TAIL.test(line) ? [`${file}:${index + 1}`] : [])),
    );
    expect(found).toEqual([]);
  });

  it.each([
    ' *. Members read; owners and admins act, each action in its dialog.',
    '  //; any other goes to the signatory',
    ' *, except for the emergency deactivation, which gives its reason',
    '      //: a person who signed in with it after losing the authenticator',
    ' * , from the admin panel: the only way',
  ])('finds %j', (line) => {
    expect(TAIL.test(line)).toBe(true);
  });

  it.each([
    '  *) echo "unexpected: $*" >&2; exit 9 ;;',
    '*, *::before, *::after {',
    ' * ...and the rest of the list',
    ' * The tail of a sentence ends here.',
    '// .env is read by nobody',
    ' *',
  ])('leaves alone %j', (line) => {
    expect(TAIL.test(line)).toBe(false);
  });
});
