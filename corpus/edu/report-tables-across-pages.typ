#let accent = rgb("#0B5E7E")
#let muted = rgb("#5B6770")
#set page(
  paper: "a4",
  margin: (x: 2.2cm, top: 2.4cm, bottom: 2.2cm),
  header: context if counter(page).get().first() > 1 [
    #text(8pt, fill: muted)[Year 9 science #h(1fr) End-of-term report]
  ],
  footer: context [
    #text(8pt, fill: muted)[Ms. Okafor's class #h(1fr) Page #counter(page).display("1 of 1", both: true)]
  ],
)
#set text(size: 10.5pt)

#let students = (
  ("Adeyemi, T.", 18, 2, "Field notes complete"),
  ("Bianchi, L.", 16, 4, "Missed the river trip"),
  ("Chen, W.", 20, 0, "Led the soil survey"),
  ("Dubois, M.", 15, 5, "Two lab reports late"),
  ("Eriksson, A.", 19, 1, "Strong data tables"),
  ("Fernández, J.", 17, 3, "Improving steadily"),
  ("Gupta, R.", 20, 0, "Excellent graphs"),
  ("Hassan, N.", 14, 6, "Needs a catch-up plan"),
  ("Ivanova, K.", 20, 0, "Mentors her group"),
  ("Johnson, P.", 13, 7, "Absent in week 6"),
  ("Kim, S.", 18, 2, "Careful measurements"),
  ("López, D.", 17, 3, "Good questions in class"),
  ("Mensah, E.", 19, 1, "Neat lab book"),
  ("Nakamura, H.", 16, 4, "Rushes conclusions"),
  ("O'Brien, C.", 20, 0, "Ready for extension work"),
  ("Patel, A.", 18, 2, "Reliable partner"),
)

= End-of-term report: ecology unit

#block(fill: rgb("#EAF3F7"), inset: 12pt, width: 100%, stroke: (left: 3pt + accent))[
  #text(weight: "bold", fill: accent)[Summary] \
  Sixteen students finished the ecology unit. Most handed in every field sheet; four need a catch-up plan before the
  next unit starts. The tables below go on to the next page, as long class lists do.
]

== Field sheets handed in

The first table has a header row that is not repeated: on the next page its rows go on without one.

#v(13.2cm)

#table(
  columns: 4,
  stroke: (x, y) => if y == 0 { (bottom: 0.8pt + accent) } else { (bottom: 0.4pt + rgb("#D5DDE1")) },
  align: (x, y) => if x in (1, 2) { right } else { left },
  inset: 6pt,
  [*Student*], [*Handed in*], [*Missing*], [*Comment*],
  ..students.slice(0, 8).map(((name, done, missing, note)) => ([#name], [#done], [#missing], [#note])).flatten(),
)

== Marks by strand

The second table repeats its header on every page it goes on to.

#v(17.2cm)

#table(
  columns: (1fr, auto, auto, auto),
  align: (x, y) => if x == 0 { left } else { right },
  table.header([*Student*], [*Practical*], [*Written*], [*Total*]),
  ..students
    .enumerate()
    .map(((i, (name, done, missing, note))) => {
      let practical = 20 + done
      let written = 30 + calc.rem(i * 7, 19)
      ([#name], [#practical], [#written], [#(practical + written)])
    })
    .flatten(),
)

== Next steps

+ Share the catch-up plan with the four students who missed field sheets.
+ Move the river trip to the first week of next term.
