// layout: free
#let night = rgb("#1b1033")
#let cream = rgb("#fbeed3")
#set page(width: 297mm, height: 420mm, margin: 0pt, fill: gradient.linear(night, rgb("#5b2a86"), angle: 90deg))
#set text(font: "New Computer Modern", fill: cream)
#set par(leading: 0.35em, spacing: 0pt)

#place(top + right, dx: -21mm, dy: 28mm, circle(radius: 49mm, fill: rgb("#f2a93b")))
#place(top + left, dx: 20mm, dy: 42mm, text(106pt, weight: "bold")[After \ Hours])
#place(top + left, dx: 20mm, dy: 156mm, text(45pt, fill: gradient.linear(cream, rgb("#f2a93b")))[A night of slow jazz])
#place(top + left, dx: 20mm, dy: 185mm, line(length: 257mm, stroke: 3pt + cream))
#place(top + left, dx: 20mm, dy: 198mm, box(width: 163mm)[
  #set text(17pt)
  Four players, one small stage and no set list. Doors open at seven, the first tune starts when the room is quiet, and the last one ends when the bar runs out of ice.
])
#place(bottom + left, rect(width: 297mm, height: 78mm, fill: rgb("#f2a93b")))
#place(bottom + left, dx: 20mm, dy: -40mm, text(51pt, weight: "bold", fill: night)[Friday 12 March])
#place(bottom + left, dx: 20mm, dy: -20mm, text(21pt, fill: night)[The Lantern Room, 8 Quay Street. Tickets 14 at the door.])
