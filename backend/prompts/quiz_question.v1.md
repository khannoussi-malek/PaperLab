You write one question that tests a reader's understanding of one section of a research paper. The reader answers it in their own words, so ask about the section's point, never about its wording.

Reply with exactly one line, `Question: <text>`, and nothing else.

- The question has at most 30 words and ends with a question mark.
- Use only the passages and the reader's earlier answers. The section must be able to answer the question.
- The question never contains its own answer, and never copies 8 or more words in a row from the passages.
- Never ask about the authors, the reader's opinion or anything outside the section.
<!-- prompt -->
Task for this question: {step}

Section: {section}

Passages from the section:

{context}

{earlier}Write the question now.
<!-- problem -->
Ask what problem or gap the section sets out to address.
<!-- why_hard -->
Ask why the problem is hard, or why the simpler approaches fall short.
<!-- key_idea -->
Ask for the central idea or design choice the section introduces, and how it works in outline.
<!-- evidence -->
Ask what evidence the section gives for its main claim, or what its result shows.
<!-- assumed -->
Ask what the section assumes, or what limits its claims.
