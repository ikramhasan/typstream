// A term report whose title carries the school's crest: the level-1 heading's show rule `place`s the crest at the
// top right, out of the flow, and keeps the title clear of it with an inset.
#set page(paper: "a4", margin: (x: 20mm, top: 18mm, bottom: 22mm))
#set text(size: 10.5pt)

#show heading.where(level: 1): it => {
  place(top + right, image("assets/school-crest.svg", width: 22mm))
  block(inset: (right: 30mm), below: 1.2em, {
    text(size: 8.5pt, weight: "bold", fill: rgb("#1f3a7a"), tracking: 0.06em)[TERM REPORT · YEAR 8 SCIENCE · SPRING]
    linebreak()
    text(size: 22pt, weight: "bold", fill: rgb("#1f3a7a"), it.body)
  })
}
#show heading.where(level: 2): set text(size: 13pt, fill: rgb("#1f3a7a"))

= Forces, energy and the water cycle

#text(fill: rgb("#555555"), weight: "bold")[How did the class do this term, which topics need another look, and what should
families practise at home before the summer test?]

#grid(
  columns: (auto, 1fr, auto, 1fr),
  column-gutter: 10pt,
  row-gutter: 6pt,
  [*Teacher*], [Ms Okafor, Science department], [*Date*], [24 March],
  [*Class*], [8B, 28 students], [*Based on*], [3 tests, 2 practicals, homework],
)

== Summary

The class finished the term with an average of 71% across the three unit tests, up from 64% in the autumn. Most
students can now explain balanced and unbalanced forces with a diagram, and two thirds can calculate speed from a
distance and a time without help. Energy transfers remain the weakest topic: many answers still describe energy as
being "used up" rather than transferred to the surroundings.

#block(fill: rgb("#e8eef8"), inset: 10pt, width: 100%)[
  *For families.* Ask your child to explain one energy transfer they see at home: a kettle boiling, a phone charging,
  a bicycle braking. Where does the energy go, and which store does it end up in?
]

== Results by topic

#table(
  columns: (1fr, auto, auto, auto),
  align: (left, center, center, center),
  table.header([*Topic*], [*Average*], [*Highest*], [*Lowest*]),
  [Forces and motion], [78%], [98%], [45%],
  [Energy stores and transfers], [62%], [91%], [30%],
  [The water cycle], [74%], [96%], [41%],
  [Practical skills], [70%], [94%], [38%],
)

== Key findings

+ *Forces are secure.* Twenty-four of the twenty-eight students drew a correct force diagram for a parachutist at
  terminal velocity, and most could say why the forces are balanced.
+ *Energy needs another look.* Only eleven students named the thermal store of the surroundings as where wasted
  energy ends up. We will revisit Sankey diagrams in the first week of the summer term.
+ *Practical write-ups are improving.* Results tables now have units in the headings, but conclusions often repeat
  the results instead of explaining them.
+ *Homework completion is high.* Twenty-six students handed in every homework task, and the quizzes show that
  spaced practice is helping with key words.

== Next steps

- Revisit energy transfers with a circus of short demonstrations.
- Practise six-mark answers with a writing frame: claim, evidence, reasoning.
- Mock test on all three units in the second week of May.

#text(size: 9pt, fill: rgb("#555555"))[Figures are illustrative: this report is a sample for the corpus.]
