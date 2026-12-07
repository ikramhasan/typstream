// Typst's own elements, without a plugin (#118): documents as a model writes them, which must look the same in the
// paged view, Typst's PDF and the DOCX export. Each holds what a DOCX export once broke while the lines still matched
// by text: a blank or a highlight that lost its line, a gap that went missing, a label Word centred, a line a `\`
// broke where Typst would have, a box with rounded corners (heal's layout-profile lint squares it, so its text stays
// editable), a dashed line or a gradient drawn solid, a chart's labels gone white.
import type { ConformanceSuite } from "../../src/suite";

// A bar chart as ECharts' server-side SVG renderer draws one: a style sheet, labels in a system font stack, and value
// labels over the bars with a white halo (a stroke painted first, `paint-order="stroke"`), which LibreOffice painted
// over their fill, so they came out white on white.
const CHART = `<svg width="360" height="200" xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 360 200">
<rect width="360" height="200" x="0" y="0" fill="#ffffff"></rect>
<path d="M40 160.5L340 160.5" fill="none" stroke="#e2e7e9" class="zr-0"></path>
<path d="M40 80.5L340 80.5" fill="none" stroke="#e2e7e9" class="zr-0"></path>
<text dominant-baseline="central" text-anchor="end" style="font-size:12px;font-family:system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;" transform="translate(34 160)" fill="#5f6b71">0</text>
<text dominant-baseline="central" text-anchor="end" style="font-size:12px;font-family:system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;" transform="translate(34 80)" fill="#5f6b71">2,000</text>
<path d="M84 72L100 72A4 4 0 0 1 104 76L104 160L80 160L80 76A4 4 0 0 1 84 72Z" fill="#0b78a3" class="zr-1"></path>
<path d="M184 104L200 104A4 4 0 0 1 204 108L204 160L180 160L180 108A4 4 0 0 1 184 104Z" fill="#0b78a3" class="zr-1"></path>
<path d="M284 124L300 124A4 4 0 0 1 304 128L304 160L280 160L280 128A4 4 0 0 1 284 124Z" fill="#0b78a3" stroke="#ffd166" stroke-width="3" paint-order="stroke" class="zr-1"></path>
<text dominant-baseline="central" text-anchor="middle" style="font-size:12px;font-family:system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;" y="-6" transform="translate(92 66)" fill="#333" stroke="rgb(255,255,255)" stroke-width="2" paint-order="stroke" stroke-miterlimit="2">4120</text>
<text dominant-baseline="central" text-anchor="middle" style="font-size:12px;font-family:system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;" y="-6" transform="translate(192 98)" fill="#333" stroke="rgb(255,255,255)" stroke-width="2" paint-order="stroke" stroke-miterlimit="2">2950</text>
<text dominant-baseline="central" text-anchor="middle" style="font-size:12px;font-family:system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;" y="-6" transform="translate(292 118)" fill="#333" stroke="rgb(255,255,255)" stroke-width="2" paint-order="stroke" stroke-miterlimit="2">1500</text>
<text dominant-baseline="central" text-anchor="middle" style="font-size:12px;font-family:system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;" y="6" transform="translate(92 168)" fill="#5f6b71">Auki</text>
<text dominant-baseline="central" text-anchor="middle" style="font-size:12px;font-family:system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;" y="6" transform="translate(192 168)" fill="#5f6b71">Lau</text>
<style><![CDATA[
.zr-1:hover { cursor:pointer; fill:rgba(12,132,179,1); }
]]></style>
</svg>
`;

export const suite: ConformanceSuite = {
  name: "typst",
  plugins: [],
  examples: [
    {
      name: "text: styles, colours, highlights and a filled box",
      source: `= Text

Plain text with *bold*, _italic_, *_bold italic_* and \`inline code\`.
#text(fill: red)[Red text], #text(fill: rgb("#2563eb"))[blue text] and #text(fill: luma(140))[grey text].
Plants need #highlight[sunlight], #highlight(fill: rgb("#bbf7d0"))[water] and carbon dioxide; the #highlight[chlorophyll] in their leaves absorbs the light.
#underline[Underlined words], H#sub[2]O, #text(size: 14pt)[bigger] and #text(size: 8pt)[smaller] text.
#text(font: "DejaVu Sans Mono")[A monospace font] and #text(font: "New Computer Modern")[Computer Modern].
A #link("https://typst.app")[link to Typst]. "Smart quotes" and 'single' -- en dash --- em dash.

The key term is #box(fill: luma(225), inset: (x: 3pt), outset: (y: 2pt))[osmosis].
`,
    },
    {
      name: "layout: alignment, blocks, a quote and a stack",
      source: `= Layout

#align(center)[A centred paragraph of text.]
#align(right)[A right-aligned paragraph.]

#block(fill: luma(235), inset: 8pt, width: 100%)[A shaded block with an inset.]

#block(fill: rgb("#fef3c7"), stroke: (left: 3pt + rgb("#f59e0b")), inset: 8pt)[A block with a bar on its left.]

Left #h(1fr) Right

#pad(left: 2em)[A paragraph padded by two em.]

#quote(block: true, attribution: [Martin Luther King Jr.])[Injustice anywhere is a threat to justice everywhere.]

#stack(dir: ltr, spacing: 1em, [A], [B], [C])

After the stack.
`,
    },
    {
      name: "lists: bullets, numbers, Roman numerals from v, terms and their blanks",
      source: `= Lists

- First bullet
- Second bullet
  - Nested bullet
- Third

+ One
+ Two
  + Two point one

#set enum(numbering: "a)")
+ Alpha
+ Beta

#enum(numbering: "i.", start: 5)[Fifth question][Sixth question][Seventh question]

/ Term: Its definition.
/ Reason: #box(width: 12em, stroke: (bottom: 0.5pt))
/ Variable: #box(width: 8em, stroke: (bottom: 0.5pt))

#box(width: 4em, stroke: (bottom: 0.5pt)) is the capital of France.
`,
    },
    {
      name: "tables: fills, spans, a centred column of numbered words, numbered blanks, dashed borders",
      source: `= Tables

#table(
  columns: 3,
  fill: (x, y) => if y == 0 { luma(220) } else if calc.even(y) { luma(245) },
  table.header[*Name*][*Age*][*City*],
  [Alice], [30], [Paris],
  [Bob], [25], [London],
)

#table(
  columns: 3,
  table.cell(colspan: 2)[Spans two], [C],
  table.cell(rowspan: 2)[Two rows], [B], [C],
  [B2], [C2],
)

#table(
  columns: (1fr, 1fr, 1fr),
  align: center,
  [*Present*], [*Letter*], [*Past*],
  [1. run], [], [A. swam],
  [2. jump], [], [B. laughed],
)

#table(
  columns: 4,
  stroke: none,
  [1. #box(width: 2em, stroke: (bottom: 0.6pt), height: 1em)], [la manzana], [], [A. cheese],
  [2. #box(width: 2em, stroke: (bottom: 0.6pt), height: 1em)], [el pan], [], [B. fish],
)

#table(columns: 2, stroke: (dash: "dashed"), [Dashed], [borders])
`,
    },
    {
      name: "pages: header, footer, numbering, numbered headings",
      source: `#set page(header: [Header text #h(1fr) Course], footer: context [#h(1fr) Page #counter(page).display() #h(1fr)], numbering: "1")
#set heading(numbering: "1.1")
= First section
#lorem(60)
== Subsection
#lorem(80)
= Second section
#lorem(200)
#pagebreak()
= Third section
#lorem(40)
`,
    },
    {
      // A letterhead's band drawn in the page's background, its page numbers in it: they were page 1's on every page.
      // The column Typst sizes to each page's number is widest on page 3 (iii): page 1's wrapped the others'.
      name: "pages: a band in the background with page numbers",
      source: `#set page(margin: (bottom: 25mm), numbering: "i", footer: none, background: context place(bottom, block(width: 100%, height: 11mm, fill: rgb("#293e8f"), inset: (x: 20mm), {
  set text(8pt, fill: white)
  set align(left + horizon)
  grid(columns: (1fr, auto, 1fr), [Capital Fund], [Page #counter(page).display() of #counter(page).final().first()], align(right)[fund.org])
})))
= A brief
#lorem(300)
#pagebreak()
#lorem(100)
#pagebreak()
#lorem(100)
`,
    },
    {
      // The same band as a background shape, the numbers in a footer lowered into it: the shape was a block in the
      // text, on top of every page and moving its text down (twice the pages).
      name: "pages: a footer over a background band",
      htmlGap:
        "the HTML target's pages set a footer whose room a large footer-descent shortens 5.4 pt higher than Typst does, where it centres it (`align(horizon)`)",
      source: `#set page(margin: (bottom: 25mm), footer-descent: 17.5mm, footer: context {
  set text(8pt, fill: white)
  set align(horizon)
  grid(columns: (1fr, auto, 1fr), [Capital Fund], [Page #here().page() of #counter(page).final().first()], align(right)[fund.org])
}, background: place(bottom, rect(width: 100%, height: 11mm, fill: rgb("#293e8f"))))
= A brief
#lorem(300)
#pagebreak()
#lorem(100)
`,
    },
    {
      // A strip down every page's side, the text running from page to page: anchored in the text, every page's strip
      // was on the page the paragraph starts on.
      name: "pages: a strip down the side of every page",
      source: `#set page(margin: (left: 35mm, rest: 25mm), background: place(left, rect(width: 15mm, height: 100%, fill: rgb("#293e8f"))))
= A brief
#lorem(500)

#for i in range(12) [- Item #i: #lorem(8)\n]
`,
    },
    {
      // Typst's docs' watermark, in bold: its tags differed by page, so it stayed in the text, out of the header. (The
      // text keeps off it: words over a picture can't match its pixels. The side strip's text runs over pages.)
      name: "pages: a watermark on every page",
      source: `#set page(background: rotate(24deg, text(36pt, fill: rgb("FFCBC4"))[*CONFIDENTIAL*]))
= A brief
#lorem(60)
#pagebreak()
#lorem(60)
`,
    },
    {
      name: "figures, an outline and references",
      source: `#set heading(numbering: "1.")
#outline()
= Introduction <intro>
As shown in @fig1 and @tab1, see also @intro.
#figure(rect(width: 4cm, height: 2cm, fill: aqua), caption: [A rectangle]) <fig1>
#figure(table(columns: 2, [a], [b]), caption: [A table]) <tab1>
= Body
#lorem(30)
`,
    },
    {
      name: "code blocks",
      source: `= Code

\`\`\`python
for i in range(3):
    print(f"Step {i}: done")
\`\`\`

\`\`\`
plain raw block
  with indentation
\`\`\`

Inline \`raw text\` in a sentence.
`,
    },
    {
      name: "columns",
      source: `#set page(columns: 2)
= Two columns
#lorem(150)
#colbreak()
#lorem(50)
`,
    },
    {
      name: "shapes: fills, dashed and dotted lines, a gradient",
      source: `= Shapes

#rect(width: 3cm, height: 1cm, fill: rgb("#fde68a"))
#circle(radius: 0.6cm, fill: green)
#line(length: 100%, stroke: 2pt + red)

Cut along the dashed line:
#line(length: 100%, stroke: (dash: "dashed"))
#line(length: 100%, stroke: (thickness: 1pt, dash: "dotted"))

#rect(width: 100%, height: 0.6cm, fill: gradient.linear(red, blue))
`,
    },
    {
      name: "boxes as models write them: rounded corners, centred cards, stanzas",
      source: `= Boxes as models write them

*Source A.* A speech from 1914.

#block(width: 100%, inset: 10pt, stroke: 0.6pt + gray, radius: 3pt)[
  "The lamps are going out all over Europe; we shall not see them lit again in our lifetime."
]

#rect(width: 100%, inset: 8pt, radius: 3pt, fill: rgb("#eef6ff"))[
  *Hint:* Balance the metals first, then the non-metals.
]

#grid(columns: (1fr, 1fr), gutter: 0pt,
  rect(width: 100%, height: 3cm, radius: 6pt, stroke: (dash: "dashed", paint: luma(150)))[
    #align(center + horizon)[What is the capital of \\ *France*?]
  ],
  rect(width: 100%, height: 3cm, radius: 6pt, stroke: (dash: "dashed", paint: luma(150)), fill: rgb("#fffde7"))[
    #align(center + horizon)[*Paris*]
  ],
)

#block(fill: luma(245), stroke: 0.8pt, inset: 10pt, width: 100%)[
  "If in some smothering dreams you too could pace \\
  Behind the wagon that we flung him in, \\
  \\
  My friend, you would not tell with such high zest \\
  To children ardent for some desperate glory."
]
`,
    },
    {
      name: "scripts: source markers in key-number tiles, after a smaller label",
      source: `= Key numbers

Six coastal wards would flood#super[1], and CO#sub[2] levels keep rising#super[2], faster since #highlight[1994] than before.

#grid(columns: (1fr,) * 3, column-gutter: 8pt,
  block(width: 100%, fill: rgb("#dceaf5"), inset: 10pt)[
    #text(20pt, weight: "black")[16,050] #text(9pt)[people]
    #v(0.1em)
    #text(8.5pt)[people in the coastal flood zone]#h(0.2em)#super(text(fill: blue)[1])
  ],
  block(width: 100%, fill: rgb("#dceaf5"), inset: 10pt)[
    #text(20pt, weight: "black")[7]
    #v(0.1em)
    #text(8.5pt)[schools inside the zone]#h(0.2em)#super[2]
  ],
  block(width: 100%, fill: rgb("#dceaf5"), inset: 10pt)[
    #text(20pt, weight: "black")[410]
    #v(0.1em)
    #text(8.5pt)[ppm of CO]#sub[2]#text(8.5pt)[, a record]
  ],
)
`,
    },
    {
      name: "scripts: a source marker in white on a dark tile",
      source: `= Sea level

#block(width: 100%, fill: rgb("#293e8f"), inset: 10pt)[
  #text(20pt, weight: "black", fill: white)[0.23 m]
  #v(0.1em)
  #text(8.5pt, fill: white)[projected sea-level rise by 2050]#h(0.2em)#super(text(fill: white)[3])
]
`,
      htmlGap:
        "the HTML target sets the label's line, after `v(0.1em)` under the 20 pt number, 5.1 pt higher than Typst does (not a DOCX matter: this example is the DOCX's height check on light glyphs on a dark fill)",
    },
    {
      name: "an SVG chart: text in a system font, labels with a halo, a style sheet",
      source: `= Exposed people by ward

#figure(image("charts/c1.svg", width: 100%), caption: [People in the flood zone, by ward.])
`,
      files: { "charts/c1.svg": CHART },
      pagedGap:
        "the paged view has the browser draw an SVG image, so its text is in the browser's fonts, not Typst's (the PDF's and the DOCX's)",
    },
  ],
};
