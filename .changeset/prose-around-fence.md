---
"@typstream/heal": patch
---

A model's reply with prose before or after its ```` ```typst ```` fence ("Here is your worksheet:") renders as the document,
not as pages showing its source. `unwrapFences: "never"` keeps the text as it is.
