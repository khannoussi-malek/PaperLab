<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/paperlab-banner-dark.png">
  <img alt="PaperLab: your papers, your machine, one app, always there. Download it and open it: a paper's highlights lead to a note, a cited AI answer and a new connection across your library, while PaperLab sits in the menu bar for Claude Desktop." src=".github/assets/paperlab-banner.png">
</picture>

# PaperLab

> **Why this project exists:** I built PaperLab to learn how research really works, from finding papers to
> writing them up, to grow my knowledge, and to find a strong, lasting way to keep developing it. I use it for my
> own research, and I want to give something back to the research community by helping as many researchers as I
> can with the skills I have now. If you have an idea, a problem PaperLab could solve, or just want to talk research,
> I'd be glad to hear from you:
> [my website](https://www.malekkhannoussi.tn/) · [Gmail](mailto:khannoussimalek@gmail.com) ·
> [LinkedIn](https://www.linkedin.com/in/khannoussi-malek)

[![GitHub stars](https://img.shields.io/github/stars/khannoussi-malek/PaperLab?style=social)](https://github.com/khannoussi-malek/PaperLab/stargazers)
[![Latest release](https://img.shields.io/github/v/release/khannoussi-malek/PaperLab)](https://github.com/khannoussi-malek/PaperLab/releases/latest)
[![License: Apache-2.0](https://img.shields.io/github/license/khannoussi-malek/PaperLab)](LICENSE)
[![Follow on LinkedIn](https://img.shields.io/badge/LinkedIn-Follow-0A66C2?logo=linkedin)](https://www.linkedin.com/company/os-paperlab)

**[Website](https://paperlab.tn)** ·
**[Download](https://github.com/khannoussi-malek/PaperLab/releases/latest)** ·
**[⭐ Star it](https://github.com/khannoussi-malek/PaperLab/stargazers)** to get new releases in your GitHub feed ·
**[Follow on LinkedIn](https://www.linkedin.com/company/os-paperlab)** for a weekly breakdown of how one feature works

PaperLab is a research reading tool that runs on your own machine. You drop in PDFs, read them, highlight passages,
and write notes that stay attached to the exact spot they came from. You can ask a paper questions and get answers
that cite the passages they used, then keep the useful parts as notes.

The note is the main thing in PaperLab, not the chat. Anything an AI wrote is stored apart from what you wrote and is
always marked as AI in the interface.

## Try it

PaperLab is free and open source. On a Mac, paste this one line into Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/khannoussi-malek/PaperLab/main/install.sh | sh
```

Before installing anything, it shows what PaperLab needs and why, what's already on your Mac and how much it will
download. It also asks where chat should run: on your Mac (free and private, with Ollama and a chat model sized to its
memory) or through a cloud service you have an API key for, which you add in PaperLab itself. Then it installs what's
missing and opens PaperLab. It asks for your password once. Anything already installed is left as it is, and running
the line again updates PaperLab. On Windows or Linux, or with Homebrew, see the [Quick start](#quick-start).

Give it a try with a few of your own papers, and tell me how it went, good or bad, in an
[issue](https://github.com/khannoussi-malek/PaperLab/issues) or on [LinkedIn](https://www.linkedin.com/company/os-paperlab).

## See it in action

https://github.com/user-attachments/assets/6cc6f05f-3b3c-4352-9acd-09bc32686423

A 3½-minute narrated walkthrough of a small literature review run end to end in PaperLab, on one question: how do
developers decide whether to accept, verify or reject AI code suggestions? Every app screen in it is a real capture
from that review: the saved search and snowballing, AI suggestions next to the researcher's own decisions, the PRISMA
counts, evidence cards, a citation check that catches a planted overstatement, citations that open the exact passage,
and Claude working on the same library through the MCP server.

## What you can do

**Build a library**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-library-dark.png">
  <img alt="The library list with two papers still processing, a hovered paper's first-page preview with its authors, year and venue, and the Edit details card." src=".github/assets/feature-library.png">
</picture>

- Upload PDFs. A background worker extracts the text, splits it into sections and chunks, and indexes it for search.
- Find papers by title, DOI or arXiv ID with **Find papers**. It asks every paper source you turn on in
**Settings → Paper sources** at once (arXiv, Crossref, CORE, Unpaywall and Semantic Scholar are free; OpenAlex can
cost money and stays off until you tick it), shows one list with the sources that found each paper, and adds one in a
click when a free PDF exists (arXiv, a repository or an open-access publisher). A paper with no free copy links to its
page, so you can download it yourself. Nothing gets past a paywall.
- Hover a paper in the list to preview its first page and details.
- With OpenAlex ticked in Settings, fill in each paper's title, authors, year, venue and topics from
[OpenAlex](https://openalex.org/), and correct any of them by hand with **Edit details**. Your corrections are kept when
a paper is processed again.
- A retracted paper shows a banner at the top of the reader that can't be dismissed.
- Manage models in **Settings**: add connections and keys, test them, choose which models chat lists and the
default, pull and delete Ollama models with live progress. Keys stay in your local database and are never sent
back to the browser.

**Group papers into workspaces**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-workspaces-dark.png">
  <img alt="A workspace called Dense retrieval, open on its Chat tab, where an AI answer cites passages from its papers and one of your notes." src=".github/assets/feature-workspaces.png">
</picture>

- Group papers into workspaces (a paper can be in several), see all their notes in one place, and chat with a whole
workspace: answers cite passages from its papers and your notes.
- Export a workspace as one `.paperlab` file (its papers, tags, and every note with its highlights, with or without the
PDFs) and import it on another PaperLab: a supervisor or co-author sees what you saw, and AI notes stay marked AI. Its
screening record comes along as a file you can read. An imported workspace opens read-only; **Make it editable**
turns it into a normal one.

**Read and highlight**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-reading-dark.png">
  <img alt="A page of the BERT paper highlighted in five colours, the note card that opens when you hover a highlight, and the right-click menu with Copy quote." src=".github/assets/feature-reading.png">
</picture>

- Read in a PDF.js reader with zoom, in a light, dark or system theme. The page itself stays white.
- Select text to highlight it in one of five colours, or a custom one, and add a note if you want.
- Pick a **Lens** in the toolbar to read one part of a paper at a time: **Key ideas** (abstract, introduction and conclusion), **Critical check** (method, results and limitations), **How they did it** or **Related work**. Text outside the lens fades while the headings stay readable, and the arrows step through it.
- The **Lens** tab lists the paper's sections and what each one is. PaperLab works this out from the headings; when it gets one wrong, change it from the section's ⋯ menu. Your fix is kept, even when the paper is processed again.
- Ask for a **brief** of a lens: an AI summary that cites its passages, marked AI with the model that wrote it. It tells you when the sections behind it have changed, so you can write it again.
- Hover a highlight to see, edit, recolour or delete its note in place. Right-click it for the same actions and "Copy quote".
- Resize the side panel by dragging its edge. It remembers the width.

**Follow a citation**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-follow-a-citation-dark.png">
  <img alt="A page of a paper where hovering a numbered citation opens its reference: one already in your library with Open in PaperLab, one not yet added with Add to library, and a Back to page 4 pill." src=".github/assets/feature-follow-a-citation.png">
</picture>

- Hover a numbered citation the PDF links, like `[51]`, to see which paper it is: its details once the paper's
references are looked up, with **Open in PaperLab** when it's in your library or **Add to library** when a free PDF
exists, and otherwise the entry exactly as the reference list prints it. Click it to jump to that entry, and **Back to
page N** takes you back to where you were. Tab reaches every citation too.

**See how your papers connect**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-see-connections-dark.png">
  <img alt="The library as a graph: papers as dots coloured by workspace, joined by citations and similar content, with the link layers and their counts beside it and tabs for the 2D, 3D, Matrix, Timeline and Rings views." src=".github/assets/feature-see-connections.png">
</picture>

- Open the **Graph** page to see how your papers connect: what cites what, papers in the same workspace, a note
anchored on two of them, a shared author or topic, and papers that simply read alike — each a layer you can switch on
or off. Similar content comes from the same embeddings search uses. Click a paper to focus it and list its
connections, and draw your own link between two papers with a label like "builds on". Look at it five ways: the 2D
map, a 3D one you can turn around when clusters overlap, a **Matrix** of exactly which papers connect and how (a table
a screen reader can read cell by cell), a **Timeline** of what builds on older work, by year published or date added,
and **Rings** showing how many links away everything is from one paper.

**Follow the references**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-references-dark.png">
  <img alt="A paper's References tab ranked for your library, one reference marked In library and one offering Import, beside the Similar panel suggesting papers that read alike." src=".github/assets/feature-references.png">
</picture>

- Open a paper's **References** tab to see what it cites and what has cited it since, ranked for your library:
references several of your papers cite come first, then ones close to what you write notes about, then ones with a
free PDF. Import a reference in a click when a free PDF exists.
- Open a paper's **Similar** tab for papers like it, suggested by [Semantic Scholar](https://www.semanticscholar.org/),
and add them the same way.
- Record how far you've read each paper, following S. Keshav's three-pass method ("How to Read a Paper", 2007): mark
passes 1, 2 and 3 as you finish them, and keep, defer or drop a paper, from its **Reading** button in the reader or
its menu in the library. The Reading button shows what each pass covers and when it's done; the library shows where
each paper stands and filters by it. Only you set this: PaperLab never marks a pass for you.
- Mark references **To read** in a paper's References tab. The **References** page lists them, with the works
several of your papers cite and the works that cite several of them, newest first, across the library or one
workspace, and says how many papers' references it has looked up so far.

**Capture data and chart it**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-chart-your-data-dark.png">
  <img alt="A chart of a paper's F1 scores next to your own runs from a CSV; clicking a point opens the table on its page in the paper." src=".github/assets/feature-chart-your-data.png">
</picture>

- Capture a table by drawing a box over it, or select a number like `88.5 ± 0.3` to keep it, add your own data from a
CSV, and chart them side by side. Click any point on a chart to open its page in the paper.

**Keep notes that stay findable**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-notes-dark.png">
  <img alt="A page with two highlights, each linked to its note: one marked You and one marked AI, both on page 4, under You and AI filter chips." src=".github/assets/feature-notes.png">
</picture>

- Every note keeps the page and position of its passage. Click a note to jump back to it in the paper.
- A note can also sit on a whole paper, on several papers, or on none. Press **Papers** on a note in the reader or
on the Notes page to choose its papers; untick one and the note's highlight there goes too.
- The **Notes** page lists every note, and filters them by paper or by "No paper".
- Each note shows who wrote it: **You**, **AI**, or **AI · edited**.
- Filter the notes list to show only your notes, only AI notes, or both.
- Each paper and search result has a **History**: who decided what, and every earlier version of a note, with a mark on
what Claude or a background job did. Deleting a note erases its words from the history too.
- Test yourself after each reading pass: write the five Cs, a summary or a reconstruction, and the model points out what's missing or unsupported, with links to the passages. It never writes the answer for you.

**Ask a paper questions**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-ask-a-paper-dark.png">
  <img alt="A question and an AI answer citing [C1] and [C2]; hovering [C1] shows its page and section, a line leads to that passage flashed on the page, and part of the answer is saved as an AI note." src=".github/assets/feature-ask-a-paper.png">
</picture>

- Chat with one paper at a time. Answers stream in as they are written.
- Pick the model for each question from the chat panel: a local Ollama model, Anthropic with your own key, or any
OpenAI-compatible server (OpenAI, OpenRouter, Groq, Mistral, DeepSeek, Gemini, LM Studio, vLLM, llama.cpp). Cloud
models are tagged "Cloud". Each answer keeps the model and connection that wrote it.
- Answers cite the passages they use, like `[C1]`. Hover a citation to see its page and section, and click it to
scroll the paper to that passage and flash it.
- A short paper is sent to the model whole. A long one is searched first, and only the most relevant passages are sent.
- Your notes on the paper go to the model with its passages, marked You or AI, and answers can cite them like `[N1]`.
Click one to jump to that note.
- Press **Follow up** under an answer to ask about it. The model gets your earlier questions and the passages they
used, never its own earlier answers. Follow-ups stay under the first question, and your next questions keep following
the newest answer until you press ×.
- Select part of an answer and click **Save as note**. The note is anchored on the passage it cites and marked AI.
- Ask for notes ("create notes to help me understand the method") and each note the answer suggests shows as a card
with **Save**. A saved note is marked AI, keeps the answer's exact words, and belongs to the papers it cites.
- Press the microphone to **ask out loud** and hear the answer. Speak over it and it stops, and only the part you heard
is saved. Turn it on in **Settings → Voice** in the desktop app, on macOS, Windows or Linux; in a browser, that page
opens the app for you. With the two-command install, run `docker compose --profile voice up -d` in your PaperLab
folder instead. The first time, it downloads two
speech models, about 600 MB (keep 3 GB of disk free), and Docker needs about 2 GB more memory while voice is on. Your
speech is turned into text on your computer and never leaves it. The answer still comes from the model you picked in
the chat panel. **Settings → Voice** also shows how fast each step has been. Wear headphones if your speakers feed back
into the microphone. The voice program comes as its own image because it includes espeak-ng, which is GPL-licensed
(see `voice/NOTICE`). It's new, so tell us what feels slow or wrong.

**Run a systematic review**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-systematic-review-dark.png">
  <img alt="Search results screened against the criteria: AI suggestions with a score next to the researcher’s own decisions, one AI include overruled as wrong topic, and the PRISMA counts from 357 identified to 28 included, with Copy as text and Download CSV." src=".github/assets/feature-systematic-review.png">
</picture>

- Search many paper sources with one query and a year range from a workspace's **Search & screen** tab. Each run
records what every source returned.
- Save a search to run again on a schedule, daily or weekly; new results land in the workspace for screening.
- Write the research question and the inclusion and exclusion criteria first. **Suggest for unscreened results** has a
model judge each title and abstract against them: include, exclude or unsure, with a score and the quotes behind it. A
suggestion never counts as a decision. You accept or overrule it, one by one or in bulk, with a reason for each
exclusion. A remote model is only used after you confirm what will be sent.
- **Get PDFs** fetches free copies of the papers you keep, **Full-text review** records your include or exclude after
reading, and the **Reading list** holds what's left to read.
- The **PRISMA report** counts every step of the PRISMA 2020 flow, with the exclusion reasons and citation searching on
its own line. **Copy as text** or **Download CSV** for your methods section.

**Snowball both ways**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-snowball-dark.png">
  <img alt="The Snowball tree around a seed paper: cited papers on the left and citing papers on the right, each marked included, excluded or without a free PDF, and a note on stepping into a paper and running the next hop." src=".github/assets/feature-snowball.png">
</picture>

- From a search result or a paper, **Find citing & cited papers** fetches what it cites and what has cited it, one hop
through Semantic Scholar. New papers land in the results for screening.
- The **Snowball tree** tab shows how every paper reached the workspace, from a search or a citation, as a tree, a
radial view, a map or an outline. Decide a whole branch at once, and **Run all** fetches the next hop.
- **Navigate** walks the snowball one paper at a time, with a breadcrumb, the paper's card and a chat about it.

**Pull out the evidence**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-evidence-dark.png">
  <img alt="An AI evidence card for one paper: design, sample, findings and limitations, each with its page, and a research question left out because no quote supports it, beside the page the design quote comes from." src=".github/assets/feature-evidence.png">
</picture>

- **Generate cards** on a workspace's **Evidence** tab. For each paper a model lists the research question, design,
sample, findings, effect sizes and limitations.
- Every value quotes the passage it came from, with its page. A value no quote supports is left out and counted, never
filled in.
- Cards are marked AI. Edit a value and the card shows AI · edited. Export the whole table as CSV.

**Write your paper**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-writing-dark.png">
  <img alt="A related-work section in the writing studio: each cited sentence checked against its paper, three supported, one partly, and one flagged as not addressed, with History showing a version saved before a Claude edit and the list of checks." src=".github/assets/feature-writing.png">
</picture>

- Start a manuscript from a template (article, IEEE, ACM, LNCS or Elsevier) in a workspace's **Write** tab. The
workspace's papers become `paperlab.bib`, and `\cite{` completes from them.
- **Compile** to PDF in the app, then download the PDF, the LaTeX source, or both.
- **Review → Check citations** compares each cited sentence with the paper it cites and says whether it supports it,
partly supports it, doesn't support it or doesn't address it, with the passage and its page.
- **Check** flags wording, LaTeX and reference problems, numbers that no data backs, and pages over the venue's limit.
A DOI check is opt-in.
- Every save keeps an earlier version in **History**, including the one before each edit by Claude.
- **Export citations** gives a workspace's papers as BibTeX, RIS, CSL-JSON or APA 7.

**Use your library from Claude Desktop**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-claude-dark.png">
  <img alt="Claude calling PaperLab over MCP to search the library and save a note, and that note shown as an AI card on the passage it quotes, page 5." src=".github/assets/feature-claude.png">
</picture>

- Connect Claude Desktop, Claude Code or another MCP client to PaperLab
([how](#use-paperlab-from-claude-desktop)). It can search your papers, read a paper's details, reading pass, outline
and notes, find the papers in your library connected to one (a shared workspace, note, author or topic, or a
citation), and save a note on a passage it quotes.
- A note it saves is marked AI, like a note saved from chat, and is highlighted on the lines it quoted.
- It can read what you've gathered around a paper: its references and citing works (with the ones in your library
marked), the tables and numbers you captured, and past chat answers, marked as AI.
- It can also run searches and snowballs, read screening suggestions and record the decisions you ask for, build
evidence cards, check a claim against the papers it cites, and write and compile manuscripts. Each manuscript write
keeps an earlier version you can restore.
- The Connect Claude page lists every tool call Claude made, and a switch there turns off its changes (adding,
tagging, writing, deleting) while it can still search and read.
- Your skills appear there as prompts too: pick one, give it a paper or a workspace, and Claude works through that
task with PaperLab's tools. Hidden skills aren't offered.

**Install it as an app**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/feature-the-app-dark.png">
  <img alt="The PaperLab window showing the first-run setup offering a chat model with a Skip setup line, and the menu-bar icon with Open PaperLab and Quit PaperLab." src=".github/assets/feature-the-app.png">
</picture>

- Download PaperLab for macOS, Windows or Linux and open it ([Quick start](#quick-start)). It starts everything
it needs, so there is no repo to clone and no server to run. Docker is the one thing to install first.
- A short first run offers a chat model and a search model. Both are optional and both can be skipped: reading,
highlighting and notes work without either, and you can set them up later in **Settings**.
- Closing the window stops PaperLab. Turn on **Keep running** and it stays in the menu bar instead, so Claude
Desktop can reach your library and uploads keep processing while the window is closed.
- On a Mac, **Quick Capture** opens over any app with ⌃⌥P: type to find a paper in your library and open it, or paste
a DOI, arXiv ID or link to add it and watch it get ready. Turn it off in **Settings → Desktop app**.

## Principles

- **Local first.** One user, one machine, no accounts. Your PDFs, notes and search index live in a local Postgres
database. With a local model (Ollama, LM Studio and other servers on your machine), the text of your papers and
notes never leaves your computer; a model tagged "Cloud" receives the passages and notes sent with each question.
A search source tagged Cloud (OpenAI, Gemini, or an Ollama or OpenAI-compatible server outside your network) receives
the text of every chunk of every paper and of every note when you switch to it, each paper and note you add, and every
search question. PaperLab asks before the first send, with an estimate of the cost.
Metadata lookups on OpenAlex are off unless you tick OpenAlex, and they send a paper's DOI or title, never its text.
Find papers sends what you type to every paper source that is on and can answer it, then the results' DOIs to Semantic
Scholar and, for results without a free PDF, to Unpaywall. The Similar and References tabs, and Fetch on the
References page, send Semantic Scholar the paper's DOI (its arXiv ID when the DOI is an arXiv one), or its title when
it has none. With OpenAlex ticked, the
References tab also sends OpenAlex the paper's OpenAlex ID and the OpenAlex IDs of the works it cites. Your contact
email goes to Crossref, Unpaywall, OpenAlex (when on), PubMed and PMC, never to the others or to PDF hosts.
PubMed and PMC (NCBI E-utilities) are on by default. Find papers and Workspace Search send them the search text and
paging, then the IDs of the matching records to fetch their details, with `tool=paperlab`, your contact email (NCBI
asks every caller to identify itself) and your NCBI API key if you added one. Europe PMC is on by default and receives
the search text and a paging cursor, or a paper's DOI to find its PMCID, never an email or key.
When a paper with a PMCID has no free PDF elsewhere, PaperLab looks in NCBI's PMC Open Access dataset on AWS (a public
bucket), which receives the PMCID and nothing else, never an email or key.
Papers saved without a PDF are re-checked for a free copy at most once a week, 25 a day, using the same sources as
Add (Unpaywall, arXiv, PMC and repositories); turn it off in Settings → Paper sources.
HAL is on by default and receives the words of the search text (Find papers drops common stopwords) and paging, or a
HAL document ID to fetch one record, never an email or key.
OpenAIRE is on by default and receives the search text, a publications-only filter and paging, or a record ID to
fetch one record, never an email or key.
DOAJ is on by default and receives the search text and paging, or an article ID to fetch one record, never an email or
key.
Zenodo is on by default and receives the search text, a published-articles filter and paging, or a record ID to fetch
one record, never an email or token (a Zenodo token is not used yet).
None of these sources receive PDFs, notes or a paper's text.
DBLP is off by default. When enabled, Find papers and Workspace Search send DBLP search title words
and pagination parameters, never PDFs, notes, contact email or API keys. DBLP supplies no PDFs; existing
arXiv and Unpaywall resolution still applies.
OpenReview is off by default and receives the search text, a title filter and paging, never an email or key.
ACL Anthology is on by default and receives nothing from your searches: PaperLab downloads its public metadata file once a week, and searches run on that copy.
API keys stay in your local database and are never sent back to the browser. Adding a paper downloads its PDF from the
free link found. Importing from Zotero fetches free copies exactly like adding a paper by DOI; it's on by default and
you can turn it off for an import. None of them send a paper's text.
Checking an exit test sends that note and the passages it reads to the model you picked; a Cloud model asks first.
An MCP client you connect, such as Claude Desktop, receives what its tools return: passages from your papers, paper
details (with your reading pass and decision) and workspace names, and every note on a paper marked as yours or AI. If it works on a manuscript, it also receives the text of the files it reads and the compile output.
Claude Desktop and Claude Code send what the tools return to Anthropic.
- **Your words are yours.** Claude can write in your manuscripts only through an MCP client you connect, and it asks you first (until you choose "Always allow"). Each change keeps an earlier version you can restore; History holds the newest 20 Claude edits, and your own history is kept apart. PaperLab's own AI reviewer never writes your text.
- **Updates are announced, never installed.** Each time it opens, the desktop app asks GitHub whether a newer version
is out and offers a download link when there is one. It is the only request the app makes on its own; turn it off in
**Settings → Desktop app**.
- **An upgrade keeps a way back.** Before a new version first starts, the desktop app saves a copy of your library's
database in its data folder, keeping only the latest.
- **The model checks your understanding; it never stands in for it.** Reading-pass tests take only text you wrote. The model's side is a list of what's missing or unsupported, each line citing the paper, with nothing to paste.
- **AI is always labelled.** AI text is stored separately from yours, keeps the model and prompt version that
produced it, and shows an AI badge. Editing an AI note marks it "AI · edited", never "You".
- **Answers show their sources.** Chat answers cite passages you can click, so you can check every claim against the paper.

## Quick start

### On a Mac: one command

```sh
curl -fsSL https://raw.githubusercontent.com/khannoussi-malek/PaperLab/main/install.sh | sh
```

Before installing anything, it lists what PaperLab needs (Docker Desktop and the app), what's already there and the
download sizes, and asks where chat runs. On this Mac, it installs Ollama and a chat model (qwen3:4b under 16 GB of
memory, qwen3:8b above) and opens PaperLab with nothing left to set up. With a cloud service, it skips both and
PaperLab opens on its chat step, where you paste your API key. The key never goes through the terminal. Macs with less
than 8 GB of memory get the cloud option only. Either way it downloads the search model. It asks for your password
once, for Docker's installer and Ollama's command, and shows Docker's terms before you press Enter to start. A Docker
or Ollama you already have is used as it is. Running it again updates PaperLab and keeps your library. What it did is
in `~/paperlab-install.log`.

### Download the app yourself

PaperLab runs on [Docker](https://www.docker.com/products/docker-desktop/): install Docker Desktop and open it once.
Then download PaperLab for your system from the
[latest release](https://github.com/khannoussi-malek/PaperLab/releases/latest) and open it.

| System | File |
|---|---|
| macOS with Apple silicon | `PaperLab-<version>-arm64.dmg` |
| macOS with an Intel processor | `PaperLab-<version>-x64.dmg` |
| Windows | `PaperLab-<version>-x64.exe` |
| Linux | `PaperLab-<version>-x86_64.AppImage`, or `PaperLab-<version>-amd64.deb` |

The first launch downloads PaperLab itself (about 335 MB; an update downloads only what changed) and opens it in its
own window. A short setup then offers a chat model and a search model. Each downloads only if you pick it, and Skip
leaves both for later in Settings: reading, highlighting and notes need neither.

PaperLab isn't signed yet, so your system asks before the first launch, and again after each update:
- **macOS:** open PaperLab and close the warning. Then open **System Settings → Privacy & Security**, find the line
  about PaperLab near the bottom, and click **Open Anyway**.
- **Windows:** on "Windows protected your PC", click **More info**, then **Run anyway**.
- **Linux:** make the AppImage executable (`chmod +x PaperLab-*.AppImage`) and run it. If it doesn't start (Ubuntu
  24.04 blocks some AppImages, and Ubuntu 22.04 and later lack `libfuse2`), install the `.deb` instead.

Closing the window stops PaperLab and frees its memory. To keep it running for Claude Desktop, turn on **Keep PaperLab
running when the window is closed** in **Settings → Desktop app**: its menu-bar icon then opens or quits PaperLab.

Any Docker that provides the `docker` command works: Docker Desktop, OrbStack, Colima or Rancher Desktop. Docker
Desktop is free for personal use, education and small companies; larger companies need a paid Docker subscription.

On Linux:
- install Docker from [docker.com](https://docs.docker.com/engine/install/), not the Snap package: the Snap's Docker
  can't read `~/.config`, where PaperLab keeps its files;
- let Ollama listen beyond 127.0.0.1, so PaperLab's containers can reach it: run `sudo systemctl edit ollama`, add
  `Environment="OLLAMA_HOST=0.0.0.0"` under `[Service]`, then `sudo systemctl restart ollama`. Other machines on your
  network can then reach Ollama too, unless a firewall stops them.

### With Homebrew (macOS)

If you use [Homebrew](https://brew.sh/), it can install the desktop app for you. Install Docker Desktop first
(`brew install --cask docker-desktop`) and open it once. Then:

```sh
brew tap khannoussi-malek/paperlab https://github.com/khannoussi-malek/PaperLab
brew install --cask khannoussi-malek/paperlab/paperlab
```

Use the full name the first time: Homebrew only loads a cask from a tap outside its own once you've asked for it by
name.

Homebrew picks the right download for Apple silicon or Intel, and macOS opens PaperLab without the Open Anyway step.
Run `brew upgrade --cask paperlab` when the app says a new version is out, and `brew uninstall --cask paperlab` to
remove the app; your library stays either way.

Each release also has its own cask, for example
`brew install --cask khannoussi-malek/paperlab/paperlab@0.1.0`. Install one version at a time, and keep in mind that
an older version can't open a library a newer one has used.

### Without the app

With Docker Compose 2.24 or later, two commands install the same release, with no clone and no build:

```sh
VERSION=0.1.2   # the latest release's number
curl -L "https://github.com/khannoussi-malek/PaperLab/releases/download/v$VERSION/paperlab-$VERSION.tar.gz" | tar xz
cd paperlab && docker compose up -d   # then open http://127.0.0.1:5190
```

The `paperlab` folder holds `docker-compose.yml` and `scripts/paperlab-mcp`. To update, unpack a newer release over it
and run `docker compose up -d` again. Nothing starts with the computer: `docker compose stop` stops PaperLab and
`docker compose up -d` starts it.

### Your library

The desktop app and the commands above share one library, in the `paperlab-app` project's Docker volumes, so use one
or the other. Updating or uninstalling keeps it.

Before a new version of the app first starts, the app saves a copy of the database as `backups/latest.sql.gz` in its
data folder, replacing the previous copy. The data folder is:
- macOS: `~/Library/Application Support/PaperLab`;
- Windows: `%APPDATA%\PaperLab`;
- Linux: `~/.config/PaperLab`.

Without the app, back up by hand in the PaperLab folder:
`docker compose exec -T db pg_dump -U paperlab paperlab | gzip > paperlab-backup.sql.gz`.

**Settings → Profile** holds your ID card, with your name and photo if you want them; nothing there is required or sent
anywhere. **Download backup** saves your ID in a file locked with a passphrase. Without that file, a lost computer means
a new ID.

Going back to an older version on a library a newer one has used isn't supported: it doesn't start, and says why.

`docker compose -p paperlab-app down -v` deletes everything: the library, its PDFs and the search model. The app's
backup stays in its data folder.

### Build from source

For contributors, with Docker and [Ollama](https://ollama.com/) installed:

```sh
ollama pull qwen3:8b                  # the default chat model
docker compose up -d --build          # db (:5433), redis, api (:8000), worker, ingest-worker, frontend (:5180)
open http://localhost:5180
```

### First start

PaperLab works without a search model: upload papers, read them, highlight and take notes, and chat with short ones.
Chatting with a long paper or a workspace needs the built-in search model, and so does Claude's `search_library`: it
is `nomic-embed-text-v1.5` running on ONNX Runtime (548 MB). Download it in **Settings → Search**, or from the library
or chat when a long paper needs it. It goes into the `models` volume, and the papers you added before are made
searchable in the background. If Settings → Search then says some chunks were indexed with another model, re-index
the library there once. The graph's Similar content layer and the References tab's note ranking also stay off until
the model is downloaded.

Search can also run on Ollama's `nomic-embed-text`, OpenAI (`text-embedding-3-small` or `-large`), Gemini
(`gemini-embedding-2`) or an OpenAI-compatible server instead of the built-in model: pick one in **Settings → Search**.
It uses a connection from **Settings → Model connections**, so a key is entered once, and every source gives the 768
numbers the search index holds. A switch embeds every paper again in the background, and your notes the next time a
References tab fetches. Search pauses with its progress until the papers are done, while reading, notes and chat on
short papers keep working. A source tagged Cloud asks first, with an estimate of what it sends and what it costs. If
some papers can't be embedded (a rejected key, a server that went away), Settings → Search says why, and **Try again**
embeds just those. With another source in use, the built-in model is never downloaded.

Upgrading from an older PaperLab? It ran the model on torch and kept it in the `hfcache` volume, which nothing uses
any more: `docker volume rm paperlab_hfcache` frees its space (about 0.5 GB).

Real chats also need a model: `ollama pull qwen3:8b` on the host. While there are no model connections, the API
creates one at startup from `LLM_PROVIDER` / `LLM_MODEL` in `.env`; after that, add and switch models in **Settings**.

Choose where Find papers looks in **Settings → Paper sources**: tick sources, add optional API keys and a contact
email (Unpaywall needs one). OpenAlex, which also fills in paper details, is off until you tick it: it is free up to
$0.10 of use a day without a key, or $1 a day with a free key from openalex.org, and more needs a paid plan there. On
first start, `OPENALEX_MAILTO` and `SEMANTIC_SCHOLAR_API_KEY` from `.env` fill these settings in once.

### Use PaperLab from Claude Desktop

PaperLab includes an MCP server. Claude Desktop, Claude Code or another MCP client starts it inside the running `api`
container, where it can read your PDFs, so PaperLab must be running: the desktop app open (or **Keep running** on in
Settings → Desktop app), or `docker compose up -d` in the PaperLab folder.
Restarting `api` ends the connection, and Claude Desktop needs a restart to connect again. If the server doesn't
start, Claude Desktop writes what the launcher says to its own log: macOS `~/Library/Logs/Claude/mcp-server-paperlab.log`,
Windows `%APPDATA%\Claude\logs\mcp-server-paperlab.log`, Linux in Claude Desktop's logs folder.

Open PaperLab and click **Connect Claude**. It fills in the config or command for your system, and checks that
PaperLab's side answers.

Without the Connect Claude page:
- **macOS, Linux and WSL:** Claude starts PaperLab through `~/.local/bin/paperlab-mcp`. The desktop app puts it there
  each time it starts (not inside WSL); otherwise run `scripts/paperlab-mcp --install` once in the PaperLab folder.
  In Claude Desktop (**Settings → Developer → Edit Config**), give `mcpServers.paperlab` the `"command": "/bin/sh"`
  and the `"args": ["-c", "exec \"$HOME/.local/bin/paperlab-mcp\""]`; with WSL, the `"command": "wsl"` and the
  `"args": ["--cd", "~", "-e", ".local/bin/paperlab-mcp"]`. For Claude Code:
  `claude mcp add -s user paperlab -- "$HOME/.local/bin/paperlab-mcp"`.
  Don't use `mcp install`: the entry it writes runs the server outside the container.
  The script serves the library in its own folder. If you run PaperLab from another folder too, say which one with
  `PAPERLAB_DIR`: `claude mcp add -s user -e PAPERLAB_DIR="$HOME/my-paperlab" paperlab -- "$HOME/.local/bin/paperlab-mcp"`,
  or `"env"` in Claude Desktop's config. A project's own `.mcp.json` also works, and takes over from the user entry
  once approved. If Claude only says the connection closed, run `~/.local/bin/paperlab-mcp` in a terminal to see why.
  The script finds docker even where Claude Desktop can't see your shell's `PATH`; if yours is installed somewhere
  else, set `PAPERLAB_DOCKER` to its full path.
- **Windows:** with the full path of your PaperLab folder (the desktop app's data folder above, or the folder you
  unpacked), give `mcpServers.paperlab` the `"command": "docker"` and the
  `"args": ["compose", "-f", "<folder>\\docker-compose.yml", "exec", "-T", "api", "python", "-m", "mcp_server"]`.

The server's tools:

Library:
- `search_library`: passages closest to a question, in the whole library or one workspace, each with its paper's
  source type, peer-review status and how much of the paper PaperLab has (`source_type`, `peer_reviewed`,
  `evidence_access`);
- `get_paper`: a paper's details, those same three fields (and the published version of a preprint, `published_doi`),
  your reading pass and decision (`reading_pass`, `triage`), section outline, workspaces and every note with who
  wrote it;
- `read_pages`: the text of up to ten pages of a paper, around a search hit or through a section;
- `related_papers`: library papers connected to one, up to three links away;
- `list_workspaces`: your workspaces, with their names;
- `create_workspace`: a new workspace;
- `list_papers`: the papers in a workspace, optionally only those with any or all of some tags, or only those without full text (`full_text=false`);
- `search_library`, `export_citations`, `list_evidence_cards` and `list_notes` also take `tags` (and `match`: any or all) to scope to a workspace's tags;
- `list_tags`: a workspace's tags, with paper counts and coverage;
- `tag_papers` / `untag_papers`: label papers with a tag, or take it off, by id or DOI;
- `rename_tag` / `delete_tag`: rename a tag, or delete it (the papers stay).

Adding papers:
- `add_paper`: a paper by DOI, arXiv ID or PDF link, free copies only, optionally into a workspace; when no free PDF is found it says what it tried (`tried`, which a link that fell back to its DOI carries too) and where a free copy may be (`free_copies`);
- `add_papers`: up to 50 papers by DOI, arXiv ID or PDF link in one call; each item reports its own status or error, and says what it tried (`tried`, `free_copies`) like `add_paper`;
- `upload_paper`: a PDF you already have (base64, up to 30 MB) into a workspace, with an optional DOI (a paper already in the library is reused) and tags;
- `import_citations`: a Zotero export (BibTeX, RIS, CSL-JSON, or an "export with files" zip) by path or as text, without duplicates; free copies are fetched like `add_paper` unless `fetch_free_pdfs` is off, entries left without a PDF come back whole in `needs_pdf`, and a big import runs in the background (call again with its `job_id`);
- `add_paper_to_workspace`: files a library paper in a workspace;
- `remove_paper_from_workspace`: takes a paper out of a workspace (it stays in the library).
- `set_paper_doi`: attaches the right DOI to a paper and re-reads its year, venue and peer review from it.

Systematic search and screening:
- `start_search_run`: searches the chosen sources for a query, for a workspace;
- `get_search_run`: how a search run is going, and what it found;
- `list_search_runs`: a workspace's search runs, newest first, with status, sources and hit counts;
- `stop_search_run`: stops a search run that is still going;
- `continue_search_run`: fetches the next results of a run that stopped, was cut short or paused at 200 results per source per pass (hits already found are never added twice);
- `list_hits`: a run's results, filtered by your decision, with any AI suggestion and each hit's source type, peer-review status, published DOI and venue;
- `review_hits`: records your screening decisions on hits, with a reason when you exclude, and optional `tags` that land on the paper when it is imported;
- `run_prescreen`: has your default model suggest include, exclude or unsure for undecided hits (a remote default model is refused, naming its host, unless you agreed and the assistant passes `allow_remote`, since your abstracts would leave your machine; a workspace-wide run over 500 hits asks for `confirm`; `run_ids` queues several search runs as one job);
- `recheck_free_copies`: looks again for free PDFs of a workspace's papers saved without one, optionally by tag.
- `enrich_papers`: finds the published venue, DOI and peer-review status of library papers that are the arXiv copy of a published paper, from Semantic Scholar in the background (call it again to see how many are left); papers you edited by hand keep your values;
- `enrich_hits`: fills peer-review, published DOI and venue, and missing abstracts, for hits found before those existed, from Semantic Scholar in the background (call it again to see how many are left); it also clears the "no abstract" suggestion of undecided hits that now have one, so `run_prescreen` picks them up again;
- `stop_prescreen`: stops AI pre-screening that is running; the suggestions made so far stay;
- `get_screening_suggestions`: undecided hits with a suggestion, best score first, with the same triage fields;
- `accept_suggestions`: records your decision from the suggestions you pick (also with `tags`);
- `import_hit`: brings a hit into the library and the workspace (also with `tags`);
- `snowball`: finds papers a paper cites, or that cite it, as new hits;
- `set_eligibility`: records include or exclude after full-text reading;
- `get_prisma`: the PRISMA flow counts for a workspace or one run;
- `get_screening_criteria`: a workspace's research question and screening criteria;
- `set_screening_criteria`: changes them, which clears the AI suggestions, so Claude asks you first.

Writing studio:
- `list_manuscripts`: your manuscripts, with workspace, main file and compile status;
- `create_manuscript`: a new manuscript from a template (article, IEEE, ACM, LNCS or Elsevier), optionally tied to a workspace;
- `list_manuscript_templates`: the five templates with each one's page limit, whether references count toward it, and its section word bands;
- `list_manuscript_files`: a manuscript's files, without their text;
- `read_manuscript_file`: a file's text, or a range of lines, with the `updated_at` Claude passes back as `base` when it changes the file;
- `create_manuscript_file`: a new text file, such as `sections/results.tex`;
- `create_manuscript_blueprint`: starts `blueprint.json` (the title, and each section's word target from the template) when the manuscript has none; it never overwrites one;
- `write_manuscript_file`: replaces a whole text file;
- `edit_manuscript_file`: changes one passage that matches exactly once;
- `rename_manuscript_file`: renames or moves a text file (not the main file);
- `delete_manuscript_file`: deletes a text file, only when you ask;
- `add_manuscript_figure`: adds an image or PDF at a new path; it never overwrites a file;
- `check_manuscript`: runs the offline checks (today: cited keys that match nothing) and lists every finding with file, line and a text-only fix hint;
- `check_dois`: checks each DOI in the manuscript's .bib files against Crossref (only the DOIs are sent; nothing when Crossref is off in Settings) and lists the ones it does not find;
- `start_draft_review`: starts PaperLab's tough whole-draft review in the background (light or full mode); it never edits the draft;
- `get_draft_review`: the latest whole-draft review's status, progress and issues, blocker first;
- `cancel_draft_review`: stops a running whole-draft review; a finished one is returned unchanged;
- `get_manuscript_checklist`: reads the manuscript's reporting-guideline checklist (the chosen guideline, its items and which are ticked) and lists the guidelines to choose from;
- `set_manuscript_checklist`: chooses a guideline and ticks or unticks its items; it never writes wording into the manuscript;
- `compile_manuscript`: starts a compile and returns at once;
- `get_compile_result`: the latest compile's status, errors with file and line, and page count;
- `read_manuscript_pdf_text`: the compiled PDF's text, page by page.

Claude Desktop asks you before each tool call until you choose "Always allow" for it. A write to a manuscript keeps an earlier version in History, marked as a Claude edit; History holds the newest 20 of these, and your own autosaves and compiles are kept separately. Every change names the version it was based on, so Claude cannot overwrite what you typed meanwhile. It cannot write `paperlab.bib`, which PaperLab generates from your papers, or delete a manuscript.

Checking claims:
- `verify_claim`: whether a library paper supports a claim, with a quote from the paper;
- `verify_claims`: the same for every citation in a pasted note or paragraph (DOI or author-year), up to 30. Author-year citations missing from the library are reported with their reference-list DOI, one that sits in the library but outside the workspace is `paper_not_in_workspace`, and a secondary citation ("as cited in") is checked against the source read.

Evidence cards:
- `generate_evidence_card`: builds a paper's card in the background (about a minute); ask again with `get_evidence_card` until it is ready;
- `get_evidence_card`: the research question, design, sample, findings, effect sizes and stated limitations, each with its quote and page;
- `list_evidence_cards`: a workspace's cards, one row per paper.

Scheduled searches:
- `create_saved_search`: runs a search by itself, daily or weekly at a time you choose (or on a cron schedule), in your time zone;
- `list_saved_searches`: a workspace's scheduled searches, with their last and next run and any error;
- `set_saved_search_enabled`: pauses or resumes one.

AI pre-screening: your default model reads each undecided hit's abstract and suggests include, exclude or unsure, with a score and the sentences it relied on. A local model is used by default, so abstracts stay on your machine. Suggestions never decide anything: a hit stays undecided until you accept the suggestion or screen it yourself. Importing papers automatically from high-scoring suggestions is off unless you turn it on, and a scheduled search can pre-screen its new hits overnight.

Claim checks: ask Claude to check a sentence or paragraph against your papers before you write it. Each verdict (supported, partially supported, not supported, not addressed or cannot verify) is an AI judgement, with a quote from the paper when it found one; cannot verify when the paper has no text. Each says whether it read the full text or only the abstract. A paper with no text is never guessed at, and a citation that matches no paper, or several, is reported as such. Say so if you want a check kept as an AI note on the paper. Like pre-screening, a remote model is used only after you agree.

Evidence cards: ask Claude for a card and it reads the paper's full text and fills in the research question, design, sample, findings, effect sizes and the limitations the authors state. Every value comes with a quote from the paper and its page, and every number in a value appears in that quote. Anything the text could not back is left out and counted, never filled in. Your default model does the work, one paper at a time, and a remote model is used only after you agree. A card you edit is shown as AI · edited, and replacing it asks first.

Citation export: ask Claude for a workspace's citations as BibTeX, RIS, CSL-JSON or APA 7, or use Export citations in the workspace header. Every format comes from the same record for each paper, so a title, author or DOI never differs between them. Preprints are marked as preprints, and names that aren't a person (a lab, a consortium) are kept whole rather than split.

Scheduled searches run while PaperLab is running: the desktop app with **Keep running** on (Settings → Desktop app), or `docker compose up -d`. A time that passed while it was closed runs once when it next starts. New results land in the workspace for you to screen.

Notes:
- `list_notes`: the notes on a workspace or a paper, labelled You, AI or AI · edited;
- `create_note`: a note on a passage it quotes exactly.

The first search takes a few seconds while the search model loads. Without it, `search_library` answers that search isn't set up.
While search is being rebuilt with a new source, `search_library` answers how far it got; ask again when it finishes.

### Configuration

Settings live in an optional `.env` beside `docker-compose.yml`: every one has a default.

| Variable                                                    | Default                             | What it does                                                                                                                        |
| ----------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `LLM_PROVIDER`                                              | `ollama`                            | Seeds the first model connection: `ollama` or `anthropic`. `fake` answers every model with fixed text (for tests) and seeds nothing; it runs only on a test stack (`scripts/e2e-stack.sh`) |
| `LLM_MODEL`                                                 | `qwen3:8b`                          | The first connection's default model                                                                                                |
| `OLLAMA_URL`                                                | `http://host.docker.internal:11434` | Seeds the first Ollama connection's address (the host, not Compose); change it in Settings afterwards                               |
| `ANTHROPIC_API_KEY`                                         | none                                | Seeds an Anthropic connection when `LLM_PROVIDER=anthropic`; add keys in Settings afterwards                                        |
| `ANTHROPIC_MAX_TOKENS`                                      | `64000`                             | The longest answer an Anthropic model may write                                                                                     |
| `OPENALEX_MAILTO`                                           | empty (off)                         | Seeds Settings → Paper sources once, on first start: your contact email, with OpenAlex ticked. Change it in Settings afterwards     |
| `SEMANTIC_SCHOLAR_API_KEY`                                  | empty                               | Seeds the Semantic Scholar key in Settings → Paper sources once, on first start. Change it in Settings afterwards                   |
| `DISCOVERY_PROVIDER`                                        | `live`                              | `fake` answers Find papers and Similar with three fixed papers and no network (for tests); only on a test stack (`scripts/e2e-stack.sh`)                                           |
| `EMBED_THREADS`                                             | `4` (or fewer cores)                | Most threads the built-in search model uses while embedding; set it in `docker-compose.yml` under the worker's environment          |
| `POSTGRES_PASSWORD`, `DATABASE_URL`, `REDIS_URL`, `PDF_DIR` | see `.env.example`                  | Database, queue and PDF storage                                                                                                     |

For a model server on your own computer, type `localhost` in the connection's base URL, as in
`http://localhost:11434` for Ollama. PaperLab runs in Docker, where `localhost` would mean its own container, so it saves
the address as `host.docker.internal`, Docker's name for your computer, and still shows `localhost`.

## How it works

```mermaid
flowchart LR
  UI["Browser<br/>React · PDF.js · shadcn/ui"] -- "REST + SSE" --> API["API<br/>FastAPI"]
  API --> DB[("Postgres 16<br/>+ pgvector")]
  API -- "ingest job" --> Q[(Redis)] --> W["Worker (ARQ)<br/>PyMuPDF · ONNX Runtime"]
  W --> DB
  API -- "chat" --> LLM["Ollama on the host, Anthropic<br/>or an OpenAI-compatible server"]
```

- **Ingestion:** an upload queues one job that can safely run again. The paper's status moves through
`uploaded → extracting → chunking → embedding → enriching → ready`, or `failed` with the reason. Enrichment never fails
a paper: with no OpenAlex match, or no network, it is still ready. PyMuPDF extracts the text with
its coordinates, so highlights and citations can point at exact rectangles on the page. Chunks are embedded with
`nomic-embed-text-v1.5` on ONNX Runtime into `vector(768)` columns once the search model is downloaded; until then a
paper is ready without them.
- **Chat:** a question retrieves the closest chunks for that paper (or sends the whole paper if it's short), streams the
model's answer over Server-Sent Events as `sources → token → done`, and saves it with its prompt version. Prompts are
versioned files in `backend/prompts/`.
- **Code layout:** the backend is layered: `domain` (pure types) ← `models`/`schemas`/`providers` ← `core` (the logic, grouped by area, no web framework imports) ← `api`/`workers`. `backend/tests/test_architecture.py` keeps every import pointing down. The frontend's API types are generated from the backend's OpenAPI schema.

```text
backend/
  app/api/         HTTP routes: papers, notes, chat, health, llm, embedding
  app/domain/      pure types and rules: chunking, source types, errors
  app/core/        the logic, one package per area: papers, chat, notes, search, citations, manuscripts, workspaces, platform
  app/providers/   PDF extraction, the search model and its download, OpenAlex, LLM adapters (Ollama, Anthropic, OpenAI-compatible, fake), Ollama pull/delete
  app/workers/     the ARQ jobs: ingestion and the references fetch
  mcp_server/      the MCP server Claude Desktop starts: search, papers, notes, search runs, manuscripts
  prompts/         versioned prompts
  evals/           retrieval eval: recall@k over questions.yaml
frontend/
  src/features/    library, reader, notes, chat, settings
  design-system/   MASTER.md: design tokens and UI rules
  e2e/             Playwright specs against the real stack
```

## Development

```sh
curl localhost:8000/api/health        # vector round-trip through ORM and raw SQL
curl -X POST localhost:8000/api/papers/<id>/reingest     # idempotent re-run after changing chunking

cd backend && uv run pytest && uv run ruff check .       # needs the compose db
cd frontend && npm run gen:api                           # regenerate API types (api running)
cd frontend && npx tsc -b && npm test                    # types + unit tests
cd frontend && npx playwright install chromium            # once
cd frontend && npm run typecheck:e2e && npm run e2e      # end-to-end against the test stack (`scripts/e2e-stack.sh up` first)
cd desktop && npm ci && npm test && npm run typecheck    # the desktop app: unit tests and types
cd desktop && npm run e2e -- --project=stub              # its window against a stub docker
docker compose exec api python -m evals.answer_check --paper "<title prefix>" --workspace "<name>"  # manual, real LLM
docker compose exec api python -m app.scripts.paper_merges            # report paper merges and merge candidates; a dry run, add --apply to merge the proven ones
```

- **End-to-end tests** run against the real stack, with no mocked backend, on their own compose project
(`paperlab-e2e`, with its own database and ports), so your library is never touched. They expect the fake model, which
always gives the same answer, and the search model, which the script copies from your `paperlab_models` volume. Run
`scripts/e2e-stack.sh up`, then `npm run e2e` in `frontend/` (it targets :5280 and refuses any other stack), then
`scripts/e2e-stack.sh down`. Your own stack is never restarted for tests, but the test stack shares Docker's memory with it: run
`scripts/e2e-stack.sh down` as soon as the run ends, then check that your own worker is still running (`docker top
paperlab-worker-1` shows an `arq` process). The specs tagged `@no-search-model` need a
stack with no search model and skip themselves otherwise: run `scripts/e2e-stack.sh up --no-search-model`, then
`npx playwright test --project=no-search-model --no-deps`, then `scripts/e2e-stack.sh down` (`up` again before the next
normal run, to bring the models folder back). To call an MCP tool against that stack, run
`scripts/e2e-stack.sh exec api python - <tool> '<json>' < frontend/e2e/mcp_call.py`.
- **The release stack** is what the desktop app and the two-command install run. Build it with
`docker build -t ghcr.io/khannoussi-malek/paperlab:dev -t ghcr.io/khannoussi-malek/paperlab:<desktop/package.json's version> .`,
then start it with `LLM_PROVIDER=fake DISCOVERY_PROVIDER=fake PAPERLAB_PORT=5290 docker compose -p paperlab-release-e2e -f desktop/docker-compose.yml up -d`. It
serves the built app on :5290 with its own volumes, apart from your library and the desktop app's. In `frontend/`,
`E2E_RELEASE=1 E2E_BASE_URL=http://127.0.0.1:5290 npx playwright test --project=release` runs what a fresh install must
pass. In `desktop/`, `npm run build && E2E_RELEASE=1 npx playwright test --project=release-stack` drives the app: upgrade backup, close and quit. That
step does not use the release stack: it drives the desktop app's own library (project `paperlab-app`, :5190), so run it only
where that library holds nothing you need. `docker compose -p paperlab-release-e2e -f desktop/docker-compose.yml down -v` deletes that test library.
- **Retrieval eval:** `docker compose exec api python -m evals.run` prints recall@k for the questions in
`backend/evals/questions.yaml`, asking with the search model PaperLab ships; `--variant full` or `--variant int8` asks
with the other one once it is downloaded. Run it twice after a re-ingest before comparing results.
- **Parity with the original model:** `backend/tests/test_embedding_parity.py` compares the full-precision ONNX model
with vectors recorded from the torch model it replaced. It runs when `MODELS_DIR` points at a folder that holds it
(`docker compose cp api:/models/nomic-embed-text-v1.5 <folder>/`) and is skipped otherwise.
- **Answer eval:** `docker compose exec api python -m evals.answers --label <name>` asks the default model the
questions in `backend/evals/answers.yaml` (facts, summaries, follow-ups, notes, asking for notes, questions a paper
can't answer) and scores each answer, in paper chat and, with `--configs workspace`, in a workspace of the eval papers.
`--prompts previous` asks with the chat prompts from before note suggestions, to compare. `--summarize` compares saved
runs in `backend/evals/results/`. It takes a while on a local model: don't restart the API while it runs.
- **UI changes** follow `frontend/design-system/MASTER.md`: shadcn/ui components, Tailwind tokens, both themes, and the  
stable test hooks listed there.

## Who made this

PaperLab is built by **Malek Khannoussi** ([malekkhannoussi.tn](https://www.malekkhannoussi.tn/),
[LinkedIn](https://www.linkedin.com/in/khannoussi-malek/)).

I started it because I wanted a tool that let me read papers properly, where every note stays attached to
the passage it came from and every answer can be checked against the page it came from. It didn't exist, so I built it,
and it has been what I work on every day since.

**I want PaperLab to be useful to the research community.** I'm putting the skills I have now into helping as many
researchers as I can. If you use it, or tried it and it didn't fit your work, I would be glad to hear from you. A bug
report, a feature idea, or an honest opinion on the work all help, and any of them would mean a lot.

The [PaperLab page on LinkedIn](https://www.linkedin.com/company/os-paperlab) posts a weekly breakdown of how one
feature works: follow along there. This repository usually runs a few months ahead of what is posted, so what you see
here is the newest state, and a ⭐ puts each new release in your GitHub feed.

## Contributing

PaperLab is [Apache-2.0](LICENSE) and open to contributions.

The most useful ten minutes you can spend needs no application code: add a question from your field to
`backend/evals/questions.yaml`. The retrieval eval currently covers two machine-learning papers, so it says nothing
about how PaperLab behaves on a clinical trial, a legal corpus, or an economics paper with three tables and no
abstract. One entry changes that, and every later change to chunking or retrieval gets checked against your field.

[CONTRIBUTING.md](CONTRIBUTING.md) has the rest: how to run the stack, which tests to run, and the four rules a pull
request can't break. Issues labelled
[`good first issue`](https://github.com/khannoussi-malek/PaperLab/labels/good%20first%20issue) and
[`paper-source`](https://github.com/khannoussi-malek/PaperLab/labels/paper-source) are where to start.
