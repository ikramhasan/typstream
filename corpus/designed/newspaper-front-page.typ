// layout: free
#set page(width: 280mm, height: 300mm, margin: 14mm, fill: rgb("#fbf8f1"))
#set text(font: "Libertinus Serif", size: 14pt, lang: "en", hyphenate: false)
#set par(justify: true, leading: 0.5em, spacing: 0.5em, first-line-indent: 1em)

#let rule(weight: 0.5pt) = line(length: 100%, stroke: weight + black)
#let headline(size, body) = {
  set par(justify: false, leading: 0.3em, first-line-indent: 0pt)
  text(size, weight: "bold", hyphenate: false, body)
}

#align(center, text(58pt, weight: "bold")[The Harbour Post])
#rule(weight: 2pt)
#grid(
  columns: (1fr, 1fr, 1fr),
  align: (left, center, right),
  [No. 4,112], [Tuesday 14 April], [Price: two shillings],
)
#rule()

#v(4mm)
#headline(40pt)[Ferries return as the fog lifts after nine days]

#v(4mm)
#block(height: 90mm, columns(3, gutter: 6mm)[
  The first ferry left the north quay at ten past six this morning, nine days after the harbour closed. About forty passengers were on board, most of them nurses going to the early shift on the other side of the bay, and the crew sounded the horn twice as she passed the breakwater.

  The harbour office had said on Monday that it would wait for #highlight(fill: rgb("#ffe48a"))[two clear hours at the outer buoy before letting anyone through], and the lamp there was seen from the quay a little after four. By five the ropes were off.

  "We have #underline[never] been shut for so long," said the harbour master, who has kept the log since the old pier was taken down. "The #strike[third] fourth of April was the last clear day, and I wrote that down without thinking about it."

  #headline(17pt)[Fish prices double in a week]

  Boats that could not leave could not land a catch either. At the covered market a kilogram of cod was twice what it had been before the fog, and several stalls sold nothing but salted herring from the winter barrels.

  Prices should fall by the weekend, the stallholders say, if the boats that went out this morning come back with full nets. Two of them were already on their way in when this page was set.

  #block(fill: rgb("#1d3557"), inset: 4mm, width: 100%, breakable: false)[
    #set text(fill: white)
    #set par(first-line-indent: 0pt, justify: false)
    #text(13pt, weight: "bold")[Today's crossings]

    North quay 6.10, 8.40, 11.20 \
    South quay 7.25, 9.55, 12.35
  ]

  The timetable goes back to normal on Thursday. Until then the last boat leaves at half past four, so that it is in before dark, and bicycles travel free.
])

#place(bottom, rect(width: 100%, height: 34mm, fill: rgb("#e63946"), inset: 6mm)[
  #set text(fill: white)
  #set par(first-line-indent: 0pt, justify: false)
  #text(26pt, weight: "bold")[Spring fair on the old pier]
  #v(1mm)
  #text(14pt)[Saturday from ten. Music, smoked fish and a boat race for anyone who can row.]
])
