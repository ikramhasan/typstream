---
"@typstream/engine-wasm": patch
"@typstream/docx": patch
---

A letterhead's band with page numbers exports to DOCX with numbers Word and LibreOffice update. Page numbers in a
header's or footer's table (a grid of "organisation, Page 2 of 5, site") were not found, so every page showed the
first page's footer; they are PAGE and NUMPAGES fields now. A page's `background` drawn wholly in a margin goes in the
header or footer: a band `place`d at the page's bottom was a block in the text, first on every page, which pushed the
text down (twice the pages in LibreOffice); it is now a picture anchored to the page behind the footer's text. Page
numbers are complex fields, whose runs keep their colour and size in LibreOffice (a `w:fldSimple` came out black in
the paragraph's default size), the page count in digits; a footer whose numbers' column Typst sized to each page's
number (digits of different widths) is the widest page's, with a little room more, so no page's number wraps; a
letterhead band that skips the cover page is still the footer; a background every page draws alike elsewhere (a
strip down the side, a watermark) is drawn from the header behind the text, on every page; and a DOCX holds only the pictures' media its
parts show.
