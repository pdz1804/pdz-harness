import "./git-env.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { PageError, buildPage, checkPage, convert, findChrome, inline, main, safeUrl, slug, withTheme } from "../scripts/page.mjs";

const tmp = mkdtempSync(join(tmpdir(), "pdz-page-test-"));
process.env.PDZ_HOME = join(tmp, "home");
mkdirSync(process.env.PDZ_HOME);
after(() => rmSync(tmp, { recursive: true, force: true }));

async function quiet(fn) {
  const write = process.stdout.write;
  let text = "";
  process.stdout.write = (s) => ((text += s), true);
  try {
    return { code: await fn(), text };
  } finally {
    process.stdout.write = write;
  }
}

describe("converter", () => {
  test("headings get ascii ids, deeper levels clamp to h4", () => {
    const c = convert("# Title\n\n## Số liệu & Đồ thị\n\n### Same\n\n### Same\n\n##### Deep\n");
    assert.match(c.body, /<h2 id="so-lieu-do-thi">/);
    assert.match(c.body, /<h3 id="same">/);
    assert.match(c.body, /<h3 id="same-2">/);
    assert.match(c.body, /<h4 id="deep">/);
    assert.equal(slug("***"), "section");
  });

  test("text is escaped", () => {
    const c = convert("Hello <script>alert(1)</script> & **bold** *it* `<b>`\n");
    assert.ok(!c.body.includes("<script>"));
    assert.match(c.body, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; <strong>bold<\/strong> <em>it<\/em> <code>&lt;b&gt;<\/code>/);
  });

  test("links keep http, https and relative targets and drop everything else", () => {
    assert.match(inline("[a](https://example.com/x?a=1&b=2)"), /<a href="https:\/\/example.com\/x\?a=1&amp;b=2" rel="noopener noreferrer">a<\/a>/);
    assert.match(inline("[r](docs/a.md#top)"), /<a href="docs\/a.md#top">r<\/a>/);
    assert.equal(inline("[x](javascript:alert(1))"), "x");
    assert.equal(inline("[x](JaVaScRiPt:alert(1))"), "x");
    assert.equal(inline("[x](data:text/html;base64,AAAA)"), "x");
    assert.equal(inline("[x](//evil.example.com)"), "x");
    assert.equal(safeUrl("java\tscript:alert(1)"), null);
    assert.ok(!convert("[x](javascript:alert(1))").body.includes("href"));
  });

  test("lists nest one level and keep their kind", () => {
    const c = convert("- one\n- two\n  - inner a\n  - inner b\n- three\n\n3. third\n4. fourth\n");
    assert.match(c.body, /<ul><li>one<\/li><li>two<ul><li>inner a<\/li><li>inner b<\/li><\/ul><\/li><li>three<\/li><\/ul>/);
    assert.match(c.body, /<ol start="3"><li>third<\/li><li>fourth<\/li><\/ol>/);
  });

  test("quotes, rules and joined lines", () => {
    const c = convert("> quoted\n> more\n\n---\n\nline one\nline two  \nline three\n");
    assert.match(c.body, /<blockquote><p>quoted\nmore<\/p><\/blockquote>/);
    assert.match(c.body, /<hr>/);
    assert.match(c.body, /<p>line one\nline two<br>\nline three<\/p>/);
  });

  test("a table with five columns stacks, one with four does not, and both scroll", () => {
    const five = convert("| a | b | c | d | e |\n|:--|--:|:-:|---|---|\n| 1 | 2 | 3 | 4 | 5 |\n");
    assert.match(five.body, /<div class="scroll"><table class="stack">/);
    assert.match(five.body, /<th scope="col" class="r">b<\/th>/);
    assert.match(five.body, /<td class="c">3<\/td>/);
    const four = convert("| a | b | c | d |\n|---|---|---|---|\n| 1 | 2 | 3 | 4 |\n");
    assert.match(four.body, /<div class="scroll"><table><thead>/);
  });

  test("a code block is escaped and gets a Copy button", () => {
    const c = convert("```js\nif (a < b && c) { x(\"<i>\"); }\n```\n");
    assert.match(c.body, /<button class="copy" type="button">Copy<\/button>/);
    assert.match(c.body, /<code class="language-js">if \(a &lt; b &amp;&amp; c\) \{ x\(&quot;&lt;i&gt;&quot;\); \}<\/code>/);
  });

  test("an svg fence becomes a figure with the dg class", () => {
    const c = convert('```svg\n<svg viewBox="0 0 10 10"><text x="1" y="5">hi</text></svg>\n```\n');
    assert.match(c.body, /<figure class="fig"><div class="dg-wrap"><svg viewBox="0 0 10 10" class="dg" role="img">/);
    const own = convert('```svg\n<svg class="a" viewBox="0 0 1 1"></svg>\n```\n');
    assert.match(own.body, /class="a dg"/);
  });

  test("an unsafe svg is refused", () => {
    for (const bad of [
      '<svg onload="alert(1)"></svg>',
      "<svg><script>alert(1)</script></svg>",
      "<svg><foreignObject><p>x</p></foreignObject></svg>",
      '<svg><a href="javascript:alert(1)"><text>x</text></a></svg>',
      "<svg/onload=alert(1)></svg>",
      "just text",
    ]) {
      assert.throws(() => convert(`intro\n\n\`\`\`svg\n${bad}\n\`\`\`\n`), PageError, bad);
    }
    assert.throws(() => convert('```svg\n<svg onclick="x()"></svg>\n```'), /line 1: the svg block uses the onclick= attribute/);
    assert.doesNotThrow(() => convert('```svg\n<svg><text>turn online = yes</text></svg>\n```'));
  });

  test("front matter becomes the header line and the title", () => {
    const c = convert("---\ntitle: Plan <one>\nstatus: draft\nversion: 0.1.0\ncreated: 2026-12-12\nupdated: 2026-12-13\n---\n\nBody text.\n\n## A\n\n## B\n");
    assert.equal(c.title, "Plan <one>");
    assert.match(c.header, /<p class="meta"><span>Status: draft<\/span><span>Version 0.1.0<\/span><span>Created 2026-12-12<\/span><span>Updated 2026-12-13<\/span><\/p>/);
    assert.match(c.header, /<h1>Plan &lt;one&gt;<\/h1>/);
    assert.match(c.header, /<nav class="sections"[^>]*><a href="#a">A<\/a><a href="#b">B<\/a><\/nav>/);
  });

  test("the leading h1 moves into the header, and there is no meta line without front matter", () => {
    const c = convert("# Heading\n\nFirst para.\n\n## One\n\n## Two\n");
    assert.match(c.header, /<header><h1 id="heading">Heading<\/h1><nav/);
    assert.ok(!c.header.includes("meta"));
    assert.ok(!c.body.includes("<h1"));
    assert.equal(c.title, "Heading");
    assert.equal(c.firstPara, "First para.");
  });
});

describe("page", () => {
  test("title order, footer, source line and a short search tag", () => {
    const md = "---\ntitle: From front matter\n---\n\n# From heading\n\n" + "word ".repeat(300) + "\n";
    const html = buildPage(md, { source: "plan.md", commit: "abc1234", footer: "Written for <readers>" });
    assert.match(html, /<title>From front matter<\/title>/);
    assert.match(buildPage(md, { title: "Flag wins" }), /<title>Flag wins<\/title>/);
    assert.match(buildPage("# Only heading\n"), /<title>Only heading<\/title>/);
    assert.match(html, /<p>Written for &lt;readers&gt;<\/p>/);
    assert.match(html, /Source: <code>plan.md<\/code> at <code>abc1234<\/code>/);
    const search = html.match(/<meta name="claude:search" content="([^"]*)">/)[1];
    assert.ok(search.length < 600 && search.startsWith("From front matter. word word"));
    assert.ok(!buildPage("# T\n", { source: "t.md" }).includes("<p>undefined"));
    assert.ok(!html.includes("{{"));
  });

  test("the template follows the design", () => {
    const t = readFileSync(new URL("../scripts/page/template.html", import.meta.url), "utf8");
    for (const must of ["Spectral", "Inter", "#1d2bd8", "#14110f", "#0d0e18", "light-dark(", ':root[data-theme=light]', ':root[data-theme=dark]', "overflow-x: clip", "max-width: 600px", "data-l"]) {
      assert.ok(t.includes(must), must);
    }
    assert.ok(!/gradient/i.test(t));
    assert.ok(!/\p{Extended_Pictographic}/u.test(t));
  });
});

describe("build command", () => {
  test("writes one self-contained page", async () => {
    const dir = mkdtempSync(join(tmp, "build-"));
    const src = join(dir, "spec.md");
    const out = join(dir, "nested", "spec.html");
    writeFileSync(src, "---\ntitle: Spec\n---\n\n# Spec\n\nHello.\n\n## Part\n\n| a | b |\n|---|---|\n| 1 | 2 |\n");
    const r = await quiet(() => main(["build", src, "--out", out, "--json"]));
    assert.equal(r.code, 0);
    assert.equal(JSON.parse(r.text).status, "ok");
    assert.ok(existsSync(out));
    const html = readFileSync(out, "utf8");
    assert.match(html, /<h2 id="part">Part<\/h2>/);
    assert.match(html, /Source: <code>spec.md<\/code>/);
    assert.ok(!html.includes("{{"));
  });

  test("refuses an unsafe svg, a missing file and a missing argument", async () => {
    const dir = mkdtempSync(join(tmp, "refuse-"));
    const src = join(dir, "bad.md");
    const out = join(dir, "bad.html");
    writeFileSync(src, '```svg\n<svg onload="x()"></svg>\n```\n');
    const bad = await quiet(() => main(["build", src, "--out", out, "--json"]));
    assert.equal(bad.code, 1);
    assert.match(JSON.parse(bad.text).reasons[0], /onload=/);
    assert.ok(!existsSync(out));
    assert.equal((await quiet(() => main(["build", join(dir, "none.md")]))).code, 1);
    const err = process.stderr.write;
    process.stderr.write = () => true;
    try {
      assert.equal(await main(["build"]), 64);
      assert.equal(await main(["bogus"]), 64);
    } finally {
      process.stderr.write = err;
    }
  });
});

describe("chrome lookup", () => {
  test("PDZ_CHROME wins, and an empty search finds nothing", () => {
    const fake = join(tmp, "fake-chrome");
    writeFileSync(fake, "");
    const onlyTmp = (p) => p.startsWith(tmp) && existsSync(p);
    assert.equal(findChrome({ PDZ_CHROME: fake, PATH: "" }, "linux", onlyTmp), fake);
    assert.equal(findChrome({ PATH: join(tmp, "nowhere") }, "linux", onlyTmp), null);
    assert.equal(findChrome({ PATH: tmp }, "linux", onlyTmp), null);
    const browser = join(tmp, "chromium");
    writeFileSync(browser, "");
    assert.equal(findChrome({ PATH: tmp }, "linux", onlyTmp), browser);
  });

  test("the theme and checker are injected into a copy", () => {
    const out = withTheme('<html lang="en" data-theme="light"><body><p>x</p></body></html>', "dark", "var a = '$&';");
    assert.match(out, /<html lang="en" data-theme="dark">/);
    assert.match(out, /<script>var a = '\$&';<\/script><\/body>/);
  });
});

const chrome = findChrome();

describe("check command", { skip: chrome ? false : "no Chrome or Edge found" }, () => {
  const page = (svg) =>
    buildPage(`# Checks\n\nA short paragraph with a [link](#fig).\n\n## Figure\n\n\`\`\`svg\n${svg}\n\`\`\`\n`, { source: "checks.md" });

  test("a clean page passes at every width and theme", () => {
    const svg =
      '<svg viewBox="0 0 360 120"><rect x="10" y="20" width="150" height="50" rx="4" fill="none" stroke="currentColor"/>' +
      '<text x="20" y="50" font-size="16">Input</text>' +
      '<rect x="200" y="20" width="150" height="50" rx="4" fill="none" stroke="currentColor"/>' +
      '<text x="210" y="50" font-size="16">Output</text>' +
      '<line x1="160" y1="45" x2="200" y2="45" stroke="currentColor"/></svg>';
    const html = join(tmp, "clean.html");
    writeFileSync(html, page(svg).replace('href="#fig"', 'href="#figure"'));
    const results = checkPage(html, { out: join(tmp, "clean-shots"), chrome });
    const problems = results.flatMap((r) => r.problems.map((p) => `${r.width} ${r.theme}: ${p}`));
    assert.deepEqual(problems, []);
    assert.equal(results.length, 6);
    for (const r of results) assert.ok(existsSync(r.screenshot), r.screenshot);
  });

  test("overlapping text, a text crossing a box and a line through text are reported", () => {
    const svg =
      '<svg viewBox="0 0 360 120"><rect x="10" y="20" width="100" height="50" fill="none" stroke="currentColor"/>' +
      '<text x="60" y="50" font-size="16">Crosses the border</text>' +
      '<text x="200" y="50" font-size="16">Overlap A</text><text x="210" y="52" font-size="16">Overlap B</text>' +
      '<line x1="150" y1="60" x2="350" y2="30" stroke="currentColor"/>' +
      '<text x="340" y="115" font-size="16">Past the edge</text></svg>';
    const html = join(tmp, "dirty.html");
    writeFileSync(html, page(svg));
    const results = checkPage(html, { out: join(tmp, "dirty-shots"), widths: [390], themes: ["light"], chrome });
    const text = results.flatMap((r) => r.problems).join("\n");
    assert.match(text, /overlaps text/);
    assert.match(text, /crosses the border of a box/);
    assert.match(text, /passes through text/);
    assert.match(text, /outside the drawing/);
    assert.match(text, /broken|points to #fig, which does not exist/);
  });
});
