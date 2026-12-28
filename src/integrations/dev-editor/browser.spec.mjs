import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { EditorPage, startBrowser, startSite } from './test-site.mjs';

/**
 * Edits posts in a real browser and compares the files. Each case is a post, what is done to it,
 * and what must be in the file afterwards. Without the last one, the file must not change.
 */

const IMPORT = "import SocialLinks from '../../components/SocialLinks.astro';\n";
const COMPONENT = `${IMPORT}\n<SocialLinks />\n\nBelow it\n`;
const BOX = '<div class="x">\n\nInside text\n\n</div>\n\nBelow it\n';
const LINK = 'See <a href="#a" id="c">Appendix A</a>. End.\n\nLast words\n';
const link = (label) => LINK.replace('Appendix A', label);
const FENCE = 'Top\n\n```js title="sample.js" {1}\nconst n = 1;\n```\n\nLast\n';
const EXCERPT = `Above.

<aside class="prompt-excerpt" aria-label="Opening prompt">
  <div class="prompt-excerpt-header">
    <span>Opening prompt</span>
    <button type="button" class="prompt-excerpt-copy" aria-label="Copy Opening prompt">Copy</button>
  </div>
  <div class="prompt-excerpt-body" tabindex="0">

Do the task.

- one
- two

  </div>
</aside>

Below.
`;

const EMBED = 'Top\n\n<iframe width="560" height="315" src="about:blank" allowfullscreen=""></iframe>\n\nBelow it\n';
const FIGURE = `Mid

<figure>

![alt](/a.png)

<!-- note -->

<hr>

Inside

<figcaption>Cap</figcaption>

</figure>

End
`;

const selectComponent = async (e) => {
  await e.before('Below it');
  await e.press('Backspace');
};
const editCode = async (e) => {
  await e.page.locator('.milkdown .cm-line').click();
  await e.press('End');
  await e.type(' // Note');
};

const cases = {
  'text typed after a word': ['md', 'Start here\n', (e) => e.after('Start here').then(() => e.type(' word ')), 'Start here word \n'],
  'a digit after a formula': [
    'md',
    'Cost here\n',
    async (e) => {
      await e.after('Cost here');
      await e.type(' $x$');
      await e.type('2 end');
    },
    'Cost here $x$&#x32; end\n',
  ],
  'a footnote typed before a text': [
    'md',
    'See **bold** and `code`.\n\nLast\n',
    async (e) => {
      await e.before('See ');
      await e.type('[^1]: ');
    },
    '[^1]: See **bold** and `code`.\n\nLast\n',
  ],
  'a footnote typed in a heading': [
    'md',
    '## Title\n\nLast\n',
    (e) => e.before('Title').then(() => e.type('[^1]: ')),
    '## [^1]: Title\n\nLast\n',
  ],
  'a footnote typed in a tag': [
    'mdx',
    '<p class="lead">Hello</p>\n\nLast\n',
    (e) => e.before('Hello').then(() => e.type('[^1]: ')),
    '<p class="lead">[^1]: Hello</p>\n\nLast\n',
  ],
  'a rule typed in a heading': [
    'md',
    '## Title\n\nLast\n',
    (e) => e.before('Title').then(() => e.type('---')),
    '## ---Title\n\nLast\n',
  ],
  'a rule typed in a tag': [
    'mdx',
    '<p class="lead">Hello</p>\n\nLast\n',
    (e) => e.before('Hello').then(() => e.type('---')),
    '<p class="lead">---Hello</p>\n\nLast\n',
  ],

  'Markdown typed between backticks': [
    'mdx',
    'Start here\n',
    async (e) => {
      await e.after('Start here');
      await e.type(' Call `__init__`. See `[^1]` and `$x$` or `*a*` and `[a](b)` **bold**.');
    },
    'Start here Call `__init__`. See `[^1]` and `$x$` or `*a*` and `[a](b)` **bold**.\n',
  ],
  'an underscore typed over a selection in code': [
    'md',
    'Say `foo bar` now\n',
    (e) => e.select('o b').then(() => e.type('_b')),
    'Say `fo_bar` now\n',
  ],
  'an underscore typed before a word in code': [
    'md',
    'Say `init_` now\n',
    async (e) => {
      await e.before('init_');
      await e.press('ArrowLeft');
      await e.type('_');
    },
    'Say `_init_` now\n',
  ],
  'an underscore typed before code that ends in one': [
    'md',
    'Say `init_` now\n',
    async (e) => {
      await e.before('init_');
      await e.press('ArrowLeft', 'ArrowLeft');
      await e.type('_');
    },
    'Say \\_`init_` now\n',
  ],
  'a code fence typed below a text': [
    'md',
    'Start here\n\nEnd\n',
    async (e) => {
      await e.after('Start here');
      await e.press('Enter');
      await e.type('```js ');
      await e.type('let a');
    },
    'Start here\n\n```js\nlet a\n```\n\nEnd\n',
  ],
  'code below a fence with a title': ['md', FENCE, editCode, FENCE.replace('1;', '1; // Note')],
  'code below a fence with a title, in MDX': ['mdx', FENCE, editCode, FENCE.replace('1;', '1; // Note')],

  'a new label for a tag': ['mdx', LINK, (e) => e.select('Appendix A').then(() => e.type('First chart')), link('First chart')],
  'a new last word in a tag': ['mdx', LINK, (e) => e.select(' A').then(() => e.type(' Zed')), link('Appendix Zed')],
  'Backspace at the end of a tag': [
    'mdx',
    LINK,
    async (e) => {
      await e.after('Appendix A');
      await e.press('Backspace');
      await e.type('Zed');
    },
    link('Appendix Zed'),
  ],
  'a label that is deleted and typed again': [
    'mdx',
    LINK,
    async (e) => {
      await e.select('Appendix A');
      await e.press('Backspace');
      await e.type('New');
    },
    link('New'),
  ],
  'a label that is pasted': ['mdx', LINK, (e) => e.select('Appendix A').then(() => e.paste('Pasted one')), link('Pasted one')],
  'text typed after a tag': [
    'mdx',
    LINK,
    (e) => e.after('Appendix A').then(() => e.type('Zed')),
    LINK.replace('</a>', '</a>Zed'),
  ],

  'a paste while a component is selected': [
    'mdx',
    COMPONENT,
    (e) => selectComponent(e).then(() => e.paste('Extra text.')),
    COMPONENT.replace('Below', 'Extra text.\n\nBelow'),
  ],
  'a rich paste while a component is selected': [
    'mdx',
    COMPONENT,
    (e) => selectComponent(e).then(() => e.paste('Extra text.', '<p>Extra <b>text</b>.</p>')),
    COMPONENT.replace('Below', 'Extra **text**.\n\nBelow'),
  ],
  'a star typed while a component is selected': [
    'mdx',
    COMPONENT,
    (e) => selectComponent(e).then(() => e.type('*hi* there')),
    COMPONENT.replace('Below', '*hi* there\n\nBelow'),
  ],
  'an underscore typed while a component is selected': [
    'mdx',
    COMPONENT,
    (e) => selectComponent(e).then(() => e.type('_hi_ there')),
    COMPONENT.replace('Below', '_hi_ there\n\nBelow'),
  ],
  'a heading marker typed in a heading tag': [
    'mdx',
    '<h3 id="appendix-a">A. Reading</h3>\n\nLast words\n',
    (e) => e.before('A. Reading').then(() => e.type('## ')),
    '<h3 id="appendix-a">## A. Reading</h3>\n\nLast words\n',
  ],
  'Backspace below a component': ['mdx', BOX, (e) => e.before('Below it').then(() => e.press('Backspace', 'Backspace', 'Backspace'))],
  'typing over everything': ['mdx', BOX, (e) => e.after('Below it').then(() => e.press('ControlOrMeta+a', 'q'))],

  'a plain text paste': [
    'md',
    'One example.\n',
    async (e) => {
      await e.before('example.');
      await e.press('Backspace');
      await e.paste(' more ');
    },
    'One more example.\n',
  ],
  'a paste with braces': [
    'mdx',
    'Start. End.\n',
    (e) => e.before('End.').then(() => e.paste('Use {count} items. ')),
    'Start. Use \\{count} items. End.\n',
  ],
  'a paste with JSX in a line': [
    'mdx',
    'Start. End.\n',
    (e) => e.before('End.').then(() => e.paste('Array<T> and <Foo /> **b** `{c}` ')),
    'Start. Array\\<T> and \\<Foo /> **b** `{c}` End.\n',
  ],
  'a paste of several blocks': [
    'mdx',
    'Start.\n',
    async (e) => {
      await e.after('Start.');
      await e.press('Enter');
      await e.paste("import a from 'b'\n\n<div>x</div>\n\n- one {1}\n- two\n\n```js\nlet {a} = <b>\n```\n");
    },
    "Start.\n\n&#105;mport a from 'b'\n\n\\<div>x\\</div>\n\n- one \\{1}\n- two\n\n```js\nlet {a} = <b>\n```\n",
  ],

  'a paragraph next to tags with a hard space': [
    'mdx',
    '<span>One</span>&nbsp;<span>Two</span>\n\nAfter.\n',
    (e) => e.after('After.').then(() => e.type(' Z')),
    '<span>One</span>&nbsp;<span>Two</span>\n\nAfter. Z\n',
  ],
  'one of two tags that share a line': [
    'mdx',
    '<kbd>Cmd</kbd> <kbd>Save</kbd>\n\nAfter.\n',
    (e) => e.select('Save').then(() => e.type('Keep')),
    '<kbd>Cmd</kbd> <kbd>Keep</kbd>\n\nAfter.\n',
  ],
  'the first paragraph below the imports': [
    'mdx',
    IMPORT,
    (e) => e.text.click().then(() => e.type('First paragraph.')),
    `${IMPORT}\nFirst paragraph.\n`,
  ],

  'text before formatting in a tag': [
    'mdx',
    'See <a href="#here">**this link**</a> here.\n',
    (e) => e.before('See ').then(() => e.type('Now ')),
    'Now See <a href="#here">**this link**</a> here.\n',
  ],
  'text before a tag in formatting': [
    'mdx',
    'See **<a href="#here">this link</a>** here.\n',
    (e) => e.before('See ').then(() => e.type('Now ')),
    'Now See **<a href="#here">this link</a>** here.\n',
  ],
  'text after nested tags and formatting': [
    'mdx',
    'See **<a href="#x"><i>*one*</i></a>** and <b>[docs](/docs)</b> here.\n',
    (e) => e.after('here').then(() => e.type(' now')),
    'See **<a href="#x"><i>*one*</i></a>** and <b>[docs](/docs)</b> here now.\n',
  ],
  'bold added to all of a tag': [
    'mdx',
    LINK,
    (e) => e.select('Appendix A').then(() => e.press('ControlOrMeta+b')),
    link('**Appendix A**'),
  ],
  'text after tags with spaces in them': [
    'mdx',
    'foo <span class="sep"> </span> and <span class="badge"> new </span> bar\n',
    (e) => e.after('bar').then(() => e.type(' z')),
    'foo <span class="sep"> </span> and <span class="badge"> new </span> bar z\n',
  ],

  'Enter before the text of a heading tag': [
    'mdx',
    '<h3 id="x">Title words</h3>\n\nLast\n',
    async (e) => {
      await e.before('Title words');
      await e.press('Enter');
      await e.text.locator('> p').first().click();
      await e.type('Above');
    },
    'Above\n\n<h3 id="x">Title words</h3>\n\nLast\n',
  ],
  'Enter after the text of a heading tag': [
    'mdx',
    '<h3 id="x">Title words</h3>\n\nLast\n',
    async (e) => {
      await e.after('Title words');
      await e.press('Enter');
      await e.type('Under');
    },
    '<h3 id="x">Title words</h3>\n\nUnder\n\nLast\n',
  ],

  'a tag at the start of a list item': [
    'mdx',
    '- <b>One</b>\n- <SocialLinks />\n- three\n'.replace(/^/, `${IMPORT}\n`),
    (e) => e.select('One').then(() => e.type('Uno')),
    `${IMPORT}\n- <b>Uno</b>\n- <SocialLinks />\n- three\n`,
  ],
  'a quote at the start of a list item': [
    'md',
    '- > quote\n- two\n',
    (e) => e.after('quote').then(() => e.type(' more')),
    '- > quote more\n- two\n',
  ],
  'a code block at the start of a list item': [
    'md',
    '- ```js\n  let a\n  ```\n- two\n',
    (e) => e.after('two').then(() => e.type(' more')),
    '- ```js\n  let a\n  ```\n- two more\n',
  ],
  'a nested list below an empty item': [
    'md',
    '- one\n- - inner\n- [ ] task\n',
    (e) => e.after('one').then(() => e.type(' more')),
    '- one more\n- - inner\n- [ ] task\n',
  ],

  'text in a prompt excerpt': [
    'md',
    EXCERPT,
    async (e) => {
      assert.equal(await e.text.locator('aside.prompt-excerpt .prompt-excerpt-header button').count(), 1);
      assert.equal(await e.text.locator('.prompt-excerpt-body > p, .prompt-excerpt-body > ul').count(), 2);
      assert.doesNotMatch(await e.text.textContent(), /<\/?(?:aside|div)/);
      await e.after('Do the task.');
      await e.type(' Now.');
    },
    EXCERPT.replace('task.', 'task. Now.'),
  ],
  'text in a prompt excerpt that ends in a paragraph': [
    'md',
    EXCERPT.replace('- one\n- two', '#### Rules\n\nBe brief.'),
    (e) => e.after('Be brief.').then(() => e.type(' Always.')),
    EXCERPT.replace('- one\n- two', '#### Rules\n\nBe brief. Always.'),
  ],
  'the last list item of a prompt excerpt': [
    'md',
    EXCERPT,
    (e) => e.after('two').then(() => e.type(' or three')),
    EXCERPT.replace('two', 'two or three'),
  ],
  'text next to a prompt excerpt': [
    'md',
    EXCERPT,
    (e) => e.after('Below.').then(() => e.type(' End')),
    EXCERPT.replace('Below.', 'Below. End'),
  ],
  'Backspace below a prompt excerpt': [
    'md',
    EXCERPT,
    (e) => e.before('Below.').then(() => e.press('Backspace', 'Backspace', 'Backspace')),
  ],
  'an embed next to an edit': [
    'md',
    EMBED,
    async (e) => {
      await e.before('Below it');
      await e.press('Backspace', 'Backspace');
      await e.after('Top');
      await e.press('Delete', 'Delete');
      await e.type('!');
    },
    EMBED.replace('Top', 'Top!'),
  ],
  'typing while an embed is selected': [
    'md',
    EMBED,
    async (e) => {
      await e.text.locator('iframe').evaluate((frame) => (frame.style.pointerEvents = 'none'));
      await e.text.locator('iframe').click({ force: true });
      await e.type('Under');
    },
    EMBED.replace('Below', 'Under\n\nBelow'),
  ],
  'typing at the closing tag of HTML in a line': [
    'md',
    'Press <kbd>Cmd</kbd> now\n\nLast\n',
    (e) => e.after('Cmd').then(() => e.type('+S')),
    (body) => assert.match(body, /^Press <kbd>Cmd(?:\+S<\/kbd>|<\/kbd>\+S) now\n\nLast\n$/),
  ],
  'Backspace after a component in a line': [
    'mdx',
    `${IMPORT}\nSee this <SocialLinks />, end {1 + 1}.\n\nLast\n`,
    async (e) => {
      await e.before(', end');
      await e.press('Backspace');
      await e.notice.waitFor();
    },
  ],
  'HTML blocks in an HTML element': [
    'md',
    FIGURE,
    async (e) => {
      await e.after('Mid');
      await e.type('!');
      await e.after('Inside');
      await e.type('?');
    },
    FIGURE.replace('Mid', 'Mid!').replace('Inside', 'Inside?'),
  ],

  'a footnote whose note is written later': [
    'md',
    'Start claim[^1] and \\[^2] more\n\n- a[^3]\n- b\n',
    async (e) => {
      await e.after('more');
      await e.type(' words');
      await e.after('b');
      await e.press('Enter', 'Enter');
      await e.type('[^1]: The note');
    },
    'Start claim[^1] and \\[^2] more words\n\n- a[^3]\n- b\n\n[^1]: The note\n',
  ],
  'a footnote whose note is written later, in MDX': [
    'mdx',
    'Start <b>claim[^1]</b> more\n\nLast\n',
    (e) => e.after('more').then(() => e.type(' words')),
    'Start <b>claim[^1]</b> more words\n\nLast\n',
  ],

  'an image typed on its own line': [
    'mdx',
    'Start\n\nLast\n',
    async (e) => {
      await e.after('Start');
      await e.press('Enter');
      await e.type('![A chart](/images/a_b.png)');
      await e.text.locator('img').waitFor({ state: 'attached' });
      await e.type('Next');
    },
    'Start\n\n![A chart](/images/a_b.png)\n\nNext\n\nLast\n',
  ],
  'an image typed in a line': [
    'md',
    'Start\n\nLast\n',
    (e) => e.after('Start').then(() => e.type(' ![](/a.png "T") end')),
    'Start ![](/a.png "T") end\n\nLast\n',
  ],
  'URLs that are typed': [
    'md',
    'Start\n\nLast\n',
    async (e) => {
      await e.after('Start');
      await e.type(' see https://a.com/b_c_d?x=1&y=2, or (https://a.com/Foo_(bar)) now');
      assert.equal(await e.text.locator('a').count(), 2);
      await e.press('Enter');
      await e.type('https://a.com/last');
      await e.press('Enter');
      await e.type('and https://a.com/open_one');
    },
    'Start see <https://a.com/b_c_d?x=1&y=2>, or (<https://a.com/Foo_(bar)>) now\n\n<https://a.com/last>\n\nand https://a.com/open_one\n\nLast\n',
  ],
  'URLs that are typed, in MDX': [
    'mdx',
    'Start\n\nLast\n',
    (e) => e.after('Start').then(() => e.type(' see https://a.com/b_c_d?x=1&y=2 now')),
    // MDX has no `<https://…>`.
    'Start see [https://a.com/b_c_d?x=1&y=2](https://a.com/b_c_d?x=1\\&y=2) now\n\nLast\n',
  ],
  'links with code and parentheses': [
    'md',
    'Start\n\nLast\n',
    (e) => e.after('Start').then(() => e.type(' [`run()`](https://a.com) and [Foo](https://a.com/Foo_(bar)) x')),
    'Start [`run()`](https://a.com) and [Foo](https://a.com/Foo_\\(bar\\)) x\n\nLast\n',
  ],
  'a pasted image': [
    'md',
    'Start\n\nLast\n',
    async (e) => {
      await e.after('Start');
      await e.press('Enter');
      await e.pasteFile('My shot.png', 'image/png');
      await e.text.locator('img[src^="/images/"]').waitFor({ state: 'attached' });
    },
    (body) => assert.match(body, /^Start\n\n!\[\]\(\/images\/my-shot-\w+\.png\)\n\nLast\n$/),
  ],
  'text next to an image with a size in its alt text': [
    'md',
    'Start\n\n![0.75](/a.png)\n\n![Alt|0.50](/b.png)\n',
    (e) => e.after('Start').then(() => e.type('!')),
    'Start!\n\n![0.75](/a.png)\n\n![Alt|0.50](/b.png)\n',
  ],
  'two task items that are joined': [
    'md',
    '- [ ] one\n- [x] two\n\nTail\n',
    async (e) => {
      await e.after('one');
      await e.press('Enter');
      await e.before('two');
      await e.press('Backspace');
    },
    (body) => assert.match(body, /^- \[ \] one\n- \[[ x]\] two\n\nTail\n$/),
  ],
  'a table with short rows': [
    'md',
    '| a | b | c |\n| --- | --- | --- |\n| r1 | x |\n| r2 | y |\n| r3 | z | w |\n',
    (e) => e.after('w').then(() => e.type('!')),
    '| a | b | c |\n| --- | --- | --- |\n| r1 | x | |\n| r2 | y | |\n| r3 | z | w! |\n',
  ],
  'a formula with a bar in a table': [
    'md',
    '| a | b |\n| --- | --- |\n| one | three |\n',
    (e) => e.after('one').then(() => e.type(' $P(A|B)$')),
    '| a | b |\n| --- | --- |\n| one $P(A\\vert B)$ | three |\n',
  ],
  'a table that is typed': [
    'mdx',
    'Start\n\nLast\n',
    async (e) => {
      await e.after('Start');
      await e.press('Enter');
      await e.type('| Name | Size |');
      await e.press('Enter');
      await e.type('| --- | ---: |');
      await e.press('Enter');
      await e.type('one');
      await e.press('Tab');
      await e.type('two');
    },
    'Start\n\n| Name | Size |\n| --- | ---: |\n| one | two |\n\nLast\n',
  ],
  'text next to an embed': [
    'md',
    EMBED,
    async (e) => {
      const frame = await e.text.locator('iframe').boundingBox();
      await e.page.mouse.click(frame.x + frame.width + 20, frame.y + frame.height - 5);
      await e.type('Some **b** x');
    },
    EMBED.replace('Below', 'Some **b** x\n\nBelow'),
  ],
  'HTML that is not closed': [
    'md',
    '<div class="a">\n\nText here\n\n</section>\n\nEnd\n',
    (e) => e.after('End').then(() => e.type(' z')),
    '<div class="a">\n\nText here\n\n</section>\n\nEnd z\n',
  ],
};

/** Every kind of block next to the others. Each `wordN` gets an edit, one after the other. */
const everything = (html) => `Plain word1 with **bold**, *em*, ~~gone~~, \`code\`, [a link](/x "T"), $x_1$ and a note[^n].

## Heading word2

${html}

- item word4

  still word5
- [x] task word6
  - nested word7

3. third word8
4. fourth

> quote word9
>
> - in a quote word10

| Head word11 | B |
| :--- | ---: |
| cell word12 | \`x\` |

\`\`\`js title="a.js"
const word13 = {};
\`\`\`

$$
x^2
$$

![alt](/a.png)

---

Last word14 with an open note[^later] and 5 \\* 3 < 20.

[^n]: The note word15
`;
const HTML = `<!-- comment -->

<div class="a">

Inside word3 and <kbd>K</kbd>

<p>raw</p>

> in HTML

<details>
<summary>More</summary>

- hidden

</details>

</div>`;
const JSX = `<div class="a">

Inside word3 and <kbd>K</kbd>

<SocialLinks />

{/* comment */}

> in JSX

<p>raw <b>text</b></p>

</div>`;

const fileOf = (index, ext) => `case-${index}.${ext}`;
const posts = Object.fromEntries(Object.values(cases).map(([ext, body], i) => [fileOf(i, ext), body]));
const EVERYTHING = {
  'everything.md': everything(HTML),
  'everything-x.mdx': `${IMPORT}\n${everything(JSX).replace('3 < 20', '3 \\< 20')}`,
};
Object.assign(posts, EVERYTHING);
const flows = ['switch-a', 'switch-b', 'late-a', 'late-b', 'stale-a', 'stale-b', 'undo', 'refuse'];
for (const name of flows) posts[`${name}.${name === 'refuse' ? 'mdx' : 'md'}`] = name === 'refuse' ? BOX : `Text of ${name}\n`;

let site;
let browser;

before(async () => {
  // One after the other: a site that starts while the browser fails is never stopped, and the tests hang.
  browser = await startBrowser();
  site = await startSite(posts);
  // The first page takes longer, as Vite prepares the packages of the editor.
  await (await EditorPage.open(browser, site, 'undo.md')).close();
});

after(async () => {
  await browser?.close();
  await site?.stop();
});

test('Tailscale previews open and switch drafts on a tablet without exposing editor writes', async (t) => {
  const origin = 'https://studio.example.ts.net:8443';
  const preview = await startSite({ 'first.md': 'First draft', 'second.mdx': COMPONENT }, { previewOrigin: origin });
  t.after(preview.stop);
  const page = await browser.newPage({ viewport: { width: 810, height: 1080 }, hasTouch: true, isMobile: true });
  t.after(() => page.close());
  // Stand in for Serve. Only the test browser sees HTTPS. Astro receives HTTP on loopback with the original Host.
  const host = new URL(origin).host;
  await page.routeWebSocket('**/*', () => {});
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const response = await route.fetch({ url: preview.url + url.pathname + url.search, headers: { host } });
    await route.fulfill({ response });
  });
  await page.goto(`${origin}/editor?slug=second`);
  await page.getByText('Read-only').waitFor();
  assert.equal(await page.locator('#save-btn, #new-post-btn, [contenteditable]').count(), 0);
  const frame = page.frameLocator('iframe');
  await frame.getByText('Below it').waitFor();
  assert.equal(await frame.getByText('Edit draft →').count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 810);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.getByLabel('Choose a post').selectOption('first');
  await frame.getByText('First draft').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('slug'), 'first');
  await page.locator('#open').tap();
  await page.waitForURL(`${origin}/posts/first/`);
  assert.equal(await page.getByRole('link', { name: 'Previews' }).getAttribute('href'), '/editor?slug=first');
  await page.getByRole('link', { name: 'Previews' }).tap();
  await page.waitForURL(`${origin}/editor?slug=first`);
  await frame.getByRole('link', { name: 'Posts', exact: true }).tap();
  await page.waitForURL(`${origin}/posts`);
  await page.getByRole('link', { name: 'second', exact: true }).tap();
  await page.waitForURL(`${origin}/posts/second/`);
  await page.getByText('Below it').waitFor();

  const api = `${preview.url}/__editor/api`;
  assert.equal((await page.request.get(`${api}/posts`, { headers: { host } })).status(), 404);
  for (const [method, route] of [['POST', 'posts'], ['POST', 'upload'], ['PUT', 'posts/first'], ['DELETE', 'posts/first']]) {
    const res = await page.request.fetch(`${api}/${route}`, { method, headers: { host, origin } });
    assert.equal(res.status(), 403, `${method} ${route}`);
  }
  assert.equal((await page.request.get(`${preview.url}/__open-in-editor`, { headers: { host } })).status(), 403);
  assert.equal((await page.request.get(preview.url, { headers: { host, origin: 'https://other.example' } })).status(), 403);
  assert.equal((await page.request.get(preview.url, { headers: { host: 'other.example.ts.net:8443' } })).status(), 403);
  assert.equal(preview.read('first.md'), 'First draft');
});

const withEditor = (file, options, run) => async () => {
  const editor = await EditorPage.open(browser, site, file, options);
  try {
    await run(editor);
  } finally {
    await editor.close();
  }
};

describe('an edit changes only its own text:', { concurrency: 4 }, () => {
  Object.entries(cases).forEach(([name, [ext, body, act, wanted = body]], index) => {
    const file = fileOf(index, ext);
    test(name, withEditor(file, {}, async (editor) => {
      await act(editor);
      assert.equal(await editor.save(), 200);
      if (typeof wanted === 'function') wanted(site.read(file));
      else assert.equal(site.read(file), wanted);
      const page = await fetch(`${site.url}/posts/${file.replace(/\.mdx?$/, '')}/`);
      assert.equal(page.status, 200, 'the post builds');
    }));
  });
});

describe('a post with every kind of block', { concurrency: 2 }, () => {
  for (const [file, body] of Object.entries(EVERYTHING)) {
    test(`keeps the rest when each block is edited: ${file}`, withEditor(file, {}, async (editor) => {
      let wanted = body;
      for (let i = 1; i <= 15; i += 1) {
        const word = new RegExp(`word${i}\\b`);
        await editor.after(`word${i}`);
        await editor.type('Z');
        wanted = wanted.replace(word, `word${i}Z`);
        assert.equal(await editor.save(), 200);
        assert.equal(site.read(file), wanted, `after an edit at word${i}`);
      }
    }));
  }
});

/** Holds requests that match until `release` is called. */
async function hold(editor, method, slug) {
  let release;
  const released = new Promise((resolve) => (release = resolve));
  let arrived;
  const waiting = new Promise((resolve) => (arrived = resolve));
  await editor.page.route(`**/__editor/api/posts/${slug}`, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    arrived();
    await released;
    return route.fallback();
  });
  return { release, waiting };
}

describe('saving', { concurrency: 4 }, () => {
  test('typing while another post opens is kept in the post it was typed in', withEditor('switch-a.md', {}, async (editor) => {
    await editor.after('Text of switch-a');
    await editor.type(' ONE');
    const put = await hold(editor, 'PUT', 'switch-a');
    await editor.switchTo(/^switch-b$/);
    await put.waiting;
    await editor.after('ONE');
    await editor.type(' TWO');
    const shown = await editor.text.textContent();
    put.release();
    await editor.page.waitForFunction(() => document.querySelector('.milkdown .ProseMirror')?.textContent.includes('switch-b'));
    await editor.waitForStatus('Saved');
    assert.equal(site.read('switch-a.md'), `${shown}\n`);
    assert.equal(site.read('switch-b.md'), 'Text of switch-b\n');
  }));

  test('Cmd+S while another post loads cannot mix the two', withEditor('late-a.md', { autosave: true }, async (editor) => {
    const get = await hold(editor, 'GET', 'late-b');
    const put = await hold(editor, 'PUT', 'late-a');
    await editor.switchTo(/^late-b$/);
    await get.waiting;
    await editor.press('ControlOrMeta+s');
    get.release();
    await editor.page.waitForFunction(() => document.querySelector('.milkdown .ProseMirror')?.textContent.includes('late-b'));
    await editor.waitForStatus('Saved');
    put.release();
    const saved = editor.page.waitForResponse((res) => res.request().method() === 'PUT');
    await editor.after('Text of late-b');
    await editor.type(' edited');
    assert.match((await saved).url(), /late-b$/);
    assert.equal(site.read('late-a.md'), 'Text of late-a\n');
    assert.equal(site.read('late-b.md'), 'Text of late-b edited\n');
  }));

  test('a save that is refused keeps the edit', withEditor('stale-a.md', {}, async (editor) => {
    site.write('stale-a.md', 'Changed on disk\n');
    await editor.after('Text of stale-a');
    await editor.type('X');
    assert.equal(await editor.save(), 409);
    const dialog = editor.page.locator('#stale-dialog');
    await dialog.waitFor();
    await editor.press('Escape');
    await editor.switchTo(/^stale-b$/);
    await dialog.waitFor();
    assert.match(await editor.text.textContent(), /stale-aX/);
    assert.equal(site.read('stale-a.md'), 'Changed on disk\n');
  }));

  test('an undo right after a save is saved too', withEditor('undo.md', { autosave: true }, async (editor) => {
    await editor.after('Text of undo');
    await editor.keyboard.type('Q');
    const first = editor.page.waitForResponse((res) => res.request().method() === 'PUT');
    await editor.press('ControlOrMeta+s', 'ControlOrMeta+z');
    await first;
    assert.equal(await editor.text.textContent(), 'Text of undo');
    await editor.page.waitForResponse((res) => res.request().method() === 'PUT', { timeout: 5000 });
    assert.equal(site.read('undo.md'), 'Text of undo\n');
  }));

  test('an edit that would remove a component says so', withEditor('refuse.mdx', {}, async (editor) => {
    await editor.after('Below it');
    await editor.press('ControlOrMeta+a', 'Backspace');
    await editor.notice.waitFor();
    assert.match(await editor.notice.textContent(), /Source/);
    await editor.after('Below it');
    await editor.type(' z');
    await editor.notice.waitFor({ state: 'hidden' });
  }));
});
